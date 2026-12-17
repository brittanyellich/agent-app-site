import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { adminDid, resetDirectoryCache } from "./directory.js";
import { findApp, readLibrary } from "./search.js";
import worker from "./worker.js";
import showcase from "../showcase.json" with { type: "json" };

const card = showcase.find(({ slug }) => slug === "projects");
const { uri, pds } = card.listing;
const did = uri.split("/")[2];
const other = "did:plc:cccccccccccccccccccccccc";
const record = (recordUri, name, setupUrl) => ({
  uri: recordUri,
  value: { $type: "at.agentapps.listing", name, description: name + " board.", setupUrl, mcpUrl: setupUrl + "/mcp" },
});
const projects = record(uri, "Crate Projects", "https://project.crate.social");

function network({ listings = { [did]: [projects] }, directoryDown = false } = {}) {
  const pdsFor = { [adminDid]: pds, [did]: pds, [other]: "https://other.pds" };
  return async (input) => {
    const url = new URL(input);
    if (url.origin === "https://plc.directory") {
      if (directoryDown) return new Response(null, { status: 503 });
      const id = url.pathname.slice(1);
      return Response.json({ id, alsoKnownAs: [], service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: pdsFor[id] }] });
    }
    const repo = url.searchParams.get("repo");
    const collection = url.searchParams.get("collection");
    if (url.pathname === "/xrpc/com.atproto.repo.getRecord") {
      const found = listings[repo]?.find((item) => item.uri.endsWith("/" + url.searchParams.get("rkey")));
      return found && url.origin === pdsFor[repo] ? Response.json(found) : new Response(null, { status: 404 });
    }
    if (collection === "at.agentapps.approval") {
      return Response.json({ records: Object.keys(listings).map((subject) =>
        ({ uri: `at://${adminDid}/at.agentapps.approval/${subject}`, value: { $type: "at.agentapps.approval", subject } })) });
    }
    return Response.json({ records: listings[repo] ?? [] });
  };
}

const forSite = (library) => library.filter(({ setupUrl }) => setupUrl && new URL(setupUrl).host === "project.crate.social");

beforeEach(resetDirectoryCache);

test("the Projects card pins the stable slug to the published listing", () => {
  assert.equal(card.name, "Projects");
  assert.equal(new URL(card.setupUrl).host, "project.crate.social");
  assert.match(uri, /^at:\/\/did:plc:[a-z2-7]{24}\/at\.agentapps\.listing\/[a-z2-7]{13}$/);
  assert.equal(pds, "https://pds.crate.social");
});

test("a published listing linked from a card keeps the card's slug and answers at its name slug", async () => {
  const library = await readLibrary(network());
  const [app] = forSite(library);
  assert.equal(forSite(library).length, 1);
  assert.equal(app.name, "Crate Projects");
  assert.equal(app.uri, uri);
  assert.equal(app.slug, "projects");
  assert.deepEqual(app.aliases, ["crate-projects"]);
  assert.equal(app.prompt, card.prompt);
  assert.equal(new Set(library.map(({ slug }) => slug)).size, library.length);
  assert.equal((await findApp("crate-projects", network())).slug, "projects");
});

test("the card still reads the linked listing when the directory is down", async () => {
  const [app] = forSite(await readLibrary(network({ directoryDown: true })));
  assert.equal(app.name, "Crate Projects");
  assert.equal(app.slug, "projects");
  assert.deepEqual(app.aliases, ["crate-projects"]);
});

test("falls back to the curated card when the linked record is missing", async () => {
  const [app] = forSite(await readLibrary(network({ listings: { [did]: [] } })));
  assert.equal(app.name, "Projects");
  assert.equal(app.slug, "projects");
  assert.equal(app.aliases, undefined);
});

test("a pinned slug wins collisions, and the alias yields to an app that owns that name", async () => {
  const listings = { [did]: [projects], [other]: [
    record(`at://${other}/at.agentapps.listing/3aaaaaaaaaaaa`, "Projects", "https://elsewhere.example"),
    record(`at://${other}/at.agentapps.listing/3bbbbbbbbbbbb`, "Crate Projects", "https://another.example"),
  ] };
  const library = await readLibrary(network({ listings }));
  const bySlug = Object.fromEntries(library.map((app) => [app.slug, app]));
  assert.equal(bySlug.projects.uri, uri);
  assert.equal(bySlug["projects-2"].setupUrl, "https://elsewhere.example/");
  assert.equal(bySlug["crate-projects"].setupUrl, "https://another.example/");
  assert.equal(bySlug.projects.aliases, undefined);
  assert.equal(new Set(library.map(({ slug }) => slug)).size, library.length);
});

test("an unlinked record on the curated host is left out and the curated card keeps its slug", async () => {
  const unlinked = record(`at://${did}/at.agentapps.listing/3zzzzzzzzzzzz`, "Crate Projects", "https://project.crate.social");
  const library = await readLibrary(network({ listings: { [did]: [unlinked] } }));
  assert.deepEqual(forSite(library).map(({ slug, uri }) => [slug, uri]), [["projects", undefined]]);
});

test("alias URLs redirect to the stable page and Markdown", async () => {
  globalThis.fetch = network();
  const env = { ASSETS: { fetch: (request) => new Response(new URL(request.url).pathname) } };
  const origin = "https://agentapps.at";
  const page = await worker.fetch(new Request(origin + "/apps/crate-projects/?ref=x"), env);
  assert.equal(page.status, 301);
  assert.equal(page.headers.get("Location"), origin + "/apps/projects/?ref=x");
  const bare = await worker.fetch(new Request(origin + "/apps/crate-projects"), env);
  assert.equal(bare.status, 301);
  assert.equal(bare.headers.get("Location"), origin + "/apps/projects/");
  const markdown = await worker.fetch(new Request(origin + "/apps/crate-projects.md?ref=x"), env);
  assert.equal(markdown.status, 301);
  assert.equal(markdown.headers.get("Location"), origin + "/apps/projects.md?ref=x");
  assert.equal((await worker.fetch(new Request(origin + "/apps/projects/"), env)).status, 200);
  assert.match(await (await worker.fetch(new Request(origin + "/apps/projects.md"), env)).text(), /^# Crate Projects\n/);
  const { app } = await (await worker.fetch(new Request(origin + "/api/apps/crate-projects"), env)).json();
  assert.equal(app.slug, "projects");
});
