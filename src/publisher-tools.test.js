import assert from "node:assert/strict";
import { test } from "node:test";
import { resetDirectoryCache } from "./directory.js";
import { checkMcpUrl, listPublisherListings, resolvePublisher } from "./publisher-tools.js";

const did = "did:plc:abcdefghijklmnopqrstuvwx";
const pds = "https://pds.example.com";
const blob = (purpose) => ({ purpose, image: { mimeType: "image/png", ref: { $link: "bafkreiabcdefghijklmnopqrstuvwxyz" } } });

function network(routes) {
  return async (input) => {
    const url = new URL(input);
    for (const [match, respond] of routes) if (match(url)) return respond(url);
    return new Response("not found", { status: 404 });
  };
}

const identity = [
  [(url) => url.href === "https://planner.example.com/.well-known/atproto-did", () => new Response(did)],
  [(url) => url.href === "https://plc.directory/" + did, () => Response.json({
    id: did, alsoKnownAs: ["at://planner.example.com"],
    service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: pds }],
  })],
];

test("resolves handles only when the account claims them back", async () => {
  assert.equal(await resolvePublisher("@Planner.example.com", network(identity)), did);
  assert.equal(await resolvePublisher(did, network([])), did);
  const impostor = network([[identity[0][0], () => new Response(did)], [identity[1][0], () => Response.json({
    id: did, alsoKnownAs: ["at://someone.else"], service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: pds }],
  })]]);
  await assert.rejects(resolvePublisher("planner.example.com", impostor), /not confirmed/);
  await assert.rejects(resolvePublisher("not a handle", network([])), /handle/);
});

test("lists a publisher's listings with artwork and approval status", async () => {
  resetDirectoryCache();
  const fetchJson = network([
    ...identity,
    [(url) => url.pathname === "/xrpc/com.atproto.repo.listRecords" && url.searchParams.get("repo") === did, () => Response.json({ records: [
      { uri: `at://${did}/at.agentapps.listing/aaa`, value: {
        $type: "at.agentapps.listing", name: "Planner", description: "Plan.", setupUrl: "https://planner.example.com/",
        mcpUrl: "https://planner.example.com/mcp", profileUri: "at://did:plc:x/community.lexicon.app.profile/self",
        images: [blob("icon"), blob("screenshot"), blob("screenshot")], heroUrl: "https://planner.example.com/og.png", coverFocus: { x: 5, y: 6 },
      } },
      { uri: `at://${did}/at.agentapps.listing/bbb`, value: { $type: "at.agentapps.listing", name: "Bare", description: "x", setupUrl: "https://b.example.com/", mcpUrl: "https://b.example.com/mcp" } },
    ] })],
    [(url) => url.href.startsWith("https://plc.directory/did:plc:4hodhjl2kposuchzvpiviwps"), () => Response.json({
      id: "did:plc:4hodhjl2kposuchzvpiviwps", service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: "https://admin.example.com" }],
    })],
    [(url) => url.origin === "https://admin.example.com", () => Response.json({ records: [
      { uri: `at://did:plc:4hodhjl2kposuchzvpiviwps/at.agentapps.approval/${did}`, value: { $type: "at.agentapps.approval", subject: did } },
    ] })],
  ]);
  const result = await listPublisherListings("planner.example.com", fetchJson);
  assert.equal(result.handle, "planner.example.com");
  assert.equal(result.libraryApproval, "approved");
  assert.deepEqual(result.listings.map(({ name, icon, cover, screenshots }) => [name, icon, cover, screenshots]), [
    ["Planner", "uploaded", "link", 2], ["Bare", "missing", "missing", 0],
  ]);
  assert.deepEqual(result.listings[0].coverFocus, { x: 5, y: 6 });
  assert.equal(result.listings[0].profileUri, "at://did:plc:x/community.lexicon.app.profile/self");
});

test("MCP URL checks accept OAuth-protected endpoints and warn otherwise", async () => {
  const respond = (response) => async () => response;
  assert.equal((await checkMcpUrl("https://a.example/mcp", respond(new Response("{}")))).status, "ok");
  assert.equal((await checkMcpUrl("https://a.example/mcp", respond(new Response(null, {
    status: 401, headers: { "WWW-Authenticate": 'Bearer resource_metadata="https://a.example/.well-known/oauth-protected-resource/mcp"' },
  })))).status, "ok");
  assert.match((await checkMcpUrl("https://a.example/mcp", respond(new Response(null, { status: 401 })))).detail, /without OAuth/);
  assert.match((await checkMcpUrl("https://a.example/mcp", respond(new Response(null, { status: 522 })))).detail, /522/);
  assert.match((await checkMcpUrl("https://a.example/mcp", respond(new Response(null, { status: 301 })))).detail, /redirects/);
  assert.match((await checkMcpUrl("https://a.example/mcp", async () => { throw new Error("offline"); })).detail, /did not respond/);
  assert.match((await checkMcpUrl("https://127.0.0.1/mcp", respond(new Response("{}")))).detail, /public hostname/);
});
