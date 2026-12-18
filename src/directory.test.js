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
  [approved]: { "at.agentapps.listing": [listing(approved, "1", "Hoard", "https://hoard.example/"), {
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
  assert.deepEqual(library.map(({ name }) => name), ["Hoard", "Tabhoard", "Planner", "Collective", "Agent chat", "Projects", "Crate"]);
  assert.equal(library[0].uri, `at://${approved}/at.agentapps.listing/1`);
  assert.equal(library[0].status, "Available");
  assert.equal(library[0].sourceUrl, undefined);
  assert.equal(library[0].prompt, undefined);
  assert.deepEqual(library.map(({ slug }) => slug), ["hoard", "tabhoard", "crate-planner", "collective", "agent-chat", "projects", "crate"]);
  assert.deepEqual(library[0].publisher, { did: approved, handle: "tabhoard.example" });
});

test("an approved publisher can't replace or impersonate a curated app with an unpinned listing", async () => {
  const fakes = [
    ["3", "Tabhoard", "https://tabhoard.at/", "https://evil.example/mcp"],
    ["4", "Collective", "https://lookalike.example/", "https://collectivesocial.app/mcp"],
    ["5", "Crate", "https://crate.social/app/", "https://evil.example/mcp"],
    ["6", "Crate", "https://crate.social:8443/app/", "https://evil.example/mcp"],
    ["7", "Hoard Two", "https://evil.example/", "https://TabHoard.at:8443/mcp"],
  ].map(([rkey, name, setupUrl, mcpUrl]) => {
    const record = listing(approved, rkey, name, setupUrl);
    record.value.mcpUrl = mcpUrl;
    return record;
  });
  const records = repos[approved]["at.agentapps.listing"];
  records.push(...fakes);
  try {
    const library = await readLibrary(network);
    assert.deepEqual(library.map(({ name }) => name), ["Hoard", "Tabhoard", "Planner", "Collective", "Agent chat", "Projects", "Crate"]);
    const tabhoard = library.find(({ slug }) => slug === "tabhoard");
    assert.equal(tabhoard.mcpUrl, "https://tabhoard.at/mcp");
    assert.equal(tabhoard.uri, undefined);
    assert.ok(library.every(({ mcpUrl }) => !mcpUrl?.startsWith("https://evil.example")));
    const { libraryMarkdown, appMarkdown, llmsText } = await import("./pages.js");
    const outputs = [libraryMarkdown(library), llmsText("- [App library](/apps.md): x\n\n## Next\n", library), ...library.map(appMarkdown)].join("\n");
    assert.doesNotMatch(outputs, /evil\.example|lookalike\.example/);
  } finally {
    records.splice(-fakes.length);
  }
});

test("only the listing a curated card pins replaces it and inherits its prompt, source, slug and agent notes", async () => {
  const pinned = { uri: `at://${adminDid}/at.agentapps.listing/3n4envbxzyc26`,
    value: { $type: "at.agentapps.listing", name: "TabHoard", description: "Saves.", setupUrl: "https://tabhoard.at/", mcpUrl: "https://tabhoard.at/mcp" } };
  const self = { uri: `at://${adminDid}/at.agentapps.approval/${adminDid}`, value: { $type: "at.agentapps.approval", subject: adminDid } };
  repos[adminDid]["at.agentapps.listing"] = [pinned];
  repos[adminDid]["at.agentapps.approval"].push(self);
  try {
    const library = await readLibrary(network);
    const app = library.find(({ uri }) => uri === pinned.uri);
    assert.equal(app.slug, "tabhoard");
    assert.equal(app.name, "TabHoard");
    assert.match(app.prompt, /Hitchhiker/);
    assert.equal(app.sourceUrl, "https://github.com/brittanyellich/tabhoard");
    assert.equal(library.filter(({ setupUrl }) => setupUrl === "https://tabhoard.at/").length, 1);
    const { agentDetails } = await import("./agent-details.js");
    assert.ok(agentDetails(app));
    assert.equal(agentDetails({ ...app, uri: `at://${approved}/at.agentapps.listing/9` }), undefined);
  } finally {
    delete repos[adminDid]["at.agentapps.listing"];
    repos[adminDid]["at.agentapps.approval"].pop();
  }
});

test("keeps the last good list when the network fails and uses curated cards on first failure", async () => {
  assert.deepEqual(await readPublishedApps(() => { throw new Error("down"); }), []);
  resetDirectoryCache();
  await readPublishedApps(network, 0);
  const kept = await readPublishedApps(() => { throw new Error("down"); }, 2 * 60 * 1000);
  assert.deepEqual(kept.map(({ name }) => name), ["Hoard"]);
});

test("admin queue lists discovered publishers with approval state", async () => {
  const queue = await readPublisherQueue(network);
  assert.deepEqual(queue.map(({ did, approved: ok, apps }) => [did, ok, apps.map(({ name }) => name)]), [
    [approved, true, ["Hoard"]],
    [pending, false, ["Spam"]],
  ]);
  assert.equal(queue[0].handle, "tabhoard.example");
  assert.equal(queue[1].handle, undefined);
});

test("the admin queue is cached, shares one refresh, caps publishers and recovers from errors", async () => {
  const { maxQueuePublishers } = await import("./directory.js");
  let calls = 0;
  const counted = (url) => { calls++; return network(url); };
  const [a, b] = await Promise.all([readPublisherQueue(counted, 0), readPublisherQueue(counted, 0)]);
  assert.equal(a, b);
  const first = calls;
  assert.equal(await readPublisherQueue(counted, 30_000), a);
  assert.equal(calls, first);
  const down = () => { throw new Error("down"); };
  assert.equal(await readPublisherQueue(down, 61_000), a);
  assert.equal(await readPublisherQueue(down, 62_000), a);
  resetDirectoryCache();
  await assert.rejects(readPublisherQueue(down, 0));
  resetDirectoryCache();
  const many = Array.from({ length: 300 }, (_, i) => ({ did: `did:plc:${"c".repeat(20)}${String(i).padStart(4, "0").replace(/\d/g, (d) => "abcdefghij"[d])}` }));
  let listings = 0;
  const flood = (url) => {
    if (url.pathname === "/xrpc/com.atproto.sync.listReposByCollection") return Response.json({ repos: many, cursor: "more" });
    if (url.origin === "https://plc.directory" && url.pathname.includes("cccc")) { listings++; throw new Error("unknown"); }
    return network(url);
  };
  const queue = await readPublisherQueue(flood, 0);
  assert.equal(queue.length, maxQueuePublishers);
  assert.equal(queue[0].did, approved);
  assert.ok(listings <= maxQueuePublishers);
});

test("a refresh that started before a reset doesn't repopulate the cache", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const slow = async (url) => { await gate; return network(url); };
  const stale = readPublisherQueue(slow, 0);
  const staleApps = readPublishedApps(slow, 0);
  resetDirectoryCache();
  release();
  await Promise.all([stale, staleApps]);
  let calls = 0;
  await readPublisherQueue((url) => { calls++; return network(url); }, 1);
  assert.ok(calls > 0);
  calls = 0;
  await readPublishedApps((url) => { calls++; return network(url); }, 1);
  assert.ok(calls > 0);
});
