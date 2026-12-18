import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./worker.js";

// Keep worker tests offline: record lookups fail and the curated library is served.
globalThis.fetch = async () => new Response(null, { status: 503 });

const origin = "https://agentapps.at";

test("serves the curated library and searches by task", async () => {
  for (const [query, names] of [
    ["", ["Tabhoard", "Planner", "Collective", "Agent chat", "Projects", "Crate"]],
    ["save books", ["Tabhoard"]],
    ["plan my week", ["Planner"]],
    ["nonexistent", []],
  ]) {
    const response = await worker.fetch(new Request(origin + "/api/apps?q=" + encodeURIComponent(query)));
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).apps.map(({ name }) => name), names);
  }
});

test("rejects writes and unknown API routes", async () => {
  const response = await worker.fetch(new Request(origin + "/api/apps", { method: "POST" }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET");
  assert.equal((await worker.fetch(new Request(origin + "/api/unknown"))).status, 404);
});

test("serves site routes through the static assets binding", async () => {
  for (const route of ["/", "/about/", "/apps/", "/llms.txt", "/favicon.png"]) {
    const response = await worker.fetch(new Request(origin + route), {
      ASSETS: { fetch: (request) => new Response(new URL(request.url).pathname) },
    });
    assert.equal(await response.text(), route);
  }
});

test("serves app detail pages and the app API by slug", async () => {
  const env = { ASSETS: { fetch: (request) => new Response(new URL(request.url).pathname) } };
  assert.equal(await (await worker.fetch(new Request(origin + "/apps/tabhoard/"), env)).text(), "/apps/app/");
  const redirect = await worker.fetch(new Request(origin + "/apps/tabhoard"), env);
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get("Location"), origin + "/apps/tabhoard/");
  assert.equal(await (await worker.fetch(new Request(origin + "/apps/manage/"), env)).text(), "/apps/manage/");
  assert.equal(await (await worker.fetch(new Request(origin + "/apps/"), env)).text(), "/apps/");
  const { app } = await (await worker.fetch(new Request(origin + "/api/apps/agent-chat"))).json();
  assert.equal(app.name, "Agent chat");
  assert.equal((await worker.fetch(new Request(origin + "/api/apps/nope"))).status, 404);
});

test("serves the live library as Markdown for agents", async () => {
  const env = { ASSETS: { fetch: () => new Response("# Agent Apps\n\n- [App library](/apps.md): old\n- [Old](https://old.example/)\n\n## Publish an app\n\nUse prepare_app_listing.\n\n## Build an app\n") } };
  const library = await (await worker.fetch(new Request(origin + "/apps.md"), env)).text();
  assert.match(library, /\[Planner\]\(\/apps\/crate-planner\.md\)/);
  const llms = await (await worker.fetch(new Request(origin + "/llms.txt"), env)).text();
  assert.doesNotMatch(llms, /old\.example/);
  assert.match(llms, /\[Collective\]\(\/apps\/collective\.md\)[\s\S]*\(Pilot\)\. The app's own llms\.txt: https:\/\/project\.crate\.social\/llms\.txt\n- \[Crate\]\(\/apps\/crate\.md\)[^\n]*\n\n## Publish an app\n\nUse prepare_app_listing\.[\s\S]*## Build an app/);
  const app = await worker.fetch(new Request(origin + "/apps/crate-planner.md"), env);
  assert.equal(app.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.match(await app.text(), /^# Planner\n[\s\S]*Visit app: https:\/\/planner\.crate\.social\//);
  assert.equal((await worker.fetch(new Request(origin + "/apps/nope.md"), env)).status, 404);
  assert.equal((await worker.fetch(new Request(origin + "/apps/nope/"), env)).status, 404);
});

test("security headers match dist/_headers and are added to worker responses", async () => {
  const { readFile } = await import("node:fs/promises");
  const { SECURITY_HEADERS } = await import("./security-headers.js");
  const file = await readFile(new URL("../dist/_headers", import.meta.url), "utf8");
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.ok(file.includes(`  ${name}: ${value}\n`), name);
  assert.doesNotMatch(SECURITY_HEADERS["Content-Security-Policy"], /unsafe-/);
  const { default: worker } = await import("./worker.js");
  const response = await worker.fetch(new Request("https://agentapps.at/api/nope"), {});
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(response.headers.get(name), value);
});

test("the retired Atmosphere MCP page and client metadata are gone from every output", async () => {
  const { readdir, readFile, stat } = await import("node:fs/promises");
  const retired = ["/atmosphere-mcp", "/atmosphere-mcp/", "/atmosphere-mcp/client-metadata.json", "/atmosphere-mcp/hosted/client-metadata.json", "/atmosphere-mcp/hosted/"];
  await assert.rejects(stat(new URL("../dist/atmosphere-mcp", import.meta.url)));
  const pattern = /atmosphere-mcp|Atmosphere MCP|mcp\.agentapps\.at/i;
  async function* files(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) yield* files(url);
      else if (/\.(html|js|json|md|txt|css|xml|webmanifest)$|^_headers$|^_redirects$/.test(entry.name)) yield url;
    }
  }
  for await (const url of files(new URL("../dist/", import.meta.url))) assert.doesNotMatch(await readFile(url, "utf8"), pattern, url.pathname);
  for (const file of ["../showcase.json", "../wrangler.jsonc"]) assert.doesNotMatch(await readFile(new URL(file, import.meta.url), "utf8"), pattern, file);
  const env = { ASSETS: { fetch: (request) => new URL(request.url).pathname.startsWith("/atmosphere-mcp") ? new Response("Not found", { status: 404 }) : new Response("# Agent Apps\n\n- [App library](/apps.md): x\n\n## Next\n") } };
  for (const path of retired) assert.equal((await worker.fetch(new Request(origin + path), env)).status, 404, path);
  for (const path of ["/llms.txt", "/apps.md", "/api/apps"]) assert.doesNotMatch(await (await worker.fetch(new Request(origin + path), env)).text(), pattern, path);
});

test("security.txt is the same approved file at both paths and ships in every build", async () => {
  const { readFile } = await import("node:fs/promises");
  const expected = "Contact: https://github.com/brittanyellich/agent-app-site/security/advisories/new\nExpires: 2027-12-18T00:00:00.000Z\nPreferred-Languages: en\nCanonical: https://agentapps.at/.well-known/security.txt\n";
  const files = ["/.well-known/security.txt", "/security.txt"];
  const ignored = (await readFile(new URL("../dist/.assetsignore", import.meta.url), "utf8")).split("\n").map((rule) => rule.trim());
  const headers = await readFile(new URL("../dist/_headers", import.meta.url), "utf8");
  const wrangler = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  for (const path of files) {
    assert.equal(await readFile(new URL(`../dist${path}`, import.meta.url), "utf8"), expected);
    assert.ok(!ignored.some((rule) => rule && !rule.startsWith("#") && path.startsWith(rule.replace(/\*$/, ""))), path);
    assert.match(headers, new RegExp(`^${path.replace(/[.]/g, "\\.")}\\n  Content-Type: text/plain; charset=utf-8\\n`, "m"));
    assert.ok(!wrangler.includes(`"${path}"`), "served as a static asset, not by the Worker");
  }
  assert.ok(new Date("2027-12-18T00:00:00.000Z") > new Date(), "Expires is in the future");
});
