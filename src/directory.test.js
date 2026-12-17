import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { adminDid, readPublishedApps, readPublisherQueue, resetDirectoryCache } from "./directory.js";
import { readLibrary } from "./search.js";

const approved = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const pending = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
const pdsFor = { [adminDid]: "https://admin.pds", [approved]: "https://one.pds", [pending]: "https://two.pds" };
const listing = (did, rkey, name, setupUrl) => ({
  uri: `at://${did}/at.agentapps.listing/${rkey}`,
  value: { $type: "at.agentapps.listing", name, description: name + " helps.", setupUrl, mcpUrl: setupUrl + "mcp" },
});
const repos = {
  [adminDid]: {
    "at.agentapps.approval": [
      { uri: `at://${adminDid}/at.agentapps.approval/${approved}`, value: { $type: "at.agentapps.approval", subject: approved } },
      { uri: `at://${adminDid}/at.agentapps.approval/x`, value: { $type: "at.agentapps.approval", subject: "not-a-did" } },
    ],
  },
  [approved]: { "at.agentapps.listing": [listing(approved, "1", "TabHoard", "https://tabhoard.at/"), {
    uri: `at://${approved}/at.agentapps.listing/2`, value: { $type: "at.agentapps.listing", name: "Bad", description: "x", setupUrl: "javascript:1", mcpUrl: "https://x/" },
  }] },
  [pending]: { "at.agentapps.listing": [listing(pending, "1", "Spam", "https://spam.example/")] },
};

function network(url) {
  if (url.origin === "https://plc.directory") {
    const did = url.pathname.slice(1);
    return Response.json({ id: did, alsoKnownAs: did === approved ? ["at://tabhoard.example"] : [], service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: pdsFor[did] }] });
  }
  if (url.pathname === "/xrpc/com.atproto.sync.listReposByCollection") {
    return Response.json({ repos: [{ did: approved }, { did: pending }] });
  }
  const did = url.searchParams.get("repo");
  assert.equal(url.origin, pdsFor[did]);
  return Response.json({ records: repos[did]?.[url.searchParams.get("collection")] ?? [] });
}

beforeEach(resetDirectoryCache);

test("library shows only approved publishers' valid listings, ahead of curated cards", async () => {
  const library = await readLibrary(network);
  assert.deepEqual(library.map(({ name }) => name), ["TabHoard", "Planner", "Collective", "Agent chat", "Projects"]);
  assert.equal(library[0].uri, `at://${approved}/at.agentapps.listing/1`);
  assert.equal(library[0].status, "Available");
  assert.equal(library[0].sourceUrl, "https://github.com/brittanyellich/tabhoard");
  assert.match(library[0].prompt, /Hitchhiker/);
  assert.deepEqual(library.map(({ slug }) => slug), ["tabhoard", "planner", "collective", "agent-chat", "projects"]);
  assert.deepEqual(library[0].publisher, { did: approved, handle: "tabhoard.example" });
});

test("a published Collective listing replaces the pilot and keeps the publisher source", async () => {
  const club = listing(approved, "3", "Collective", "https://collectivesocial.app/");
  club.value.sourceUrl = "https://example.org/club-source";
  const records = repos[approved]["at.agentapps.listing"];
  records.push(club);
  try {
    const matches = (await readLibrary(network)).filter(app => app.name === "Collective");
    assert.equal(matches.length, 1);
    assert.equal(matches[0].sourceUrl, club.value.sourceUrl);
    assert.equal(matches[0].status, "Available");
  } finally {
    records.pop();
  }
});

test("keeps the last good list when the network fails and uses curated cards on first failure", async () => {
  assert.deepEqual(await readPublishedApps(() => { throw new Error("down"); }), []);
  resetDirectoryCache();
  await readPublishedApps(network, 0);
  const kept = await readPublishedApps(() => { throw new Error("down"); }, 2 * 60 * 1000);
  assert.deepEqual(kept.map(({ name }) => name), ["TabHoard"]);
});

test("admin queue lists discovered publishers with approval state", async () => {
  const queue = await readPublisherQueue(network);
  assert.deepEqual(queue.map(({ did, approved: ok, apps }) => [did, ok, apps.map(({ name }) => name)]), [
    [approved, true, ["TabHoard"]],
    [pending, false, ["Spam"]],
  ]);
  assert.equal(queue[0].handle, "tabhoard.example");
  assert.equal(queue[1].handle, undefined);
});
