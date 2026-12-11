import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./worker.js";

// Keep worker tests offline: record lookups fail and the curated library is served.
globalThis.fetch = async () => new Response(null, { status: 503 });

const origin = "https://agentapps.at";

test("serves the curated library and searches by task", async () => {
  for (const [query, names] of [
    ["", ["Tabhoard", "Planner", "Collective", "Agent chat"]],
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
