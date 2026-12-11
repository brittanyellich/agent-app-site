import assert from "node:assert/strict";
import { test } from "node:test";
import { readReviewDraft } from "../dist/apps/manage/handoff.js";
import worker from "./worker.js";

const input = {
  name: "Tabhoard",
  summary: "Save books to your Atmosphere account.",
  setupUrl: "https://tabhoard.at/",
  mcpUrl: "https://tabhoard.at/mcp",
  store: true,
};

async function call(origin, method, params, enabled) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 200 });
  try {
    return await callLive(origin, method, params, enabled);
  } finally {
    globalThis.fetch = realFetch;
  }
}

async function callLive(origin, method, params, enabled) {
  const response = await worker.fetch(new Request(origin + "/mcp", {
    method: "POST",
    headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }), { PUBLISHER_PREVIEW: enabled });
  assert.equal(response.status, 200);
  const body = await response.text();
  const event = body.split("\n").find((line) => line.startsWith("data:"));
  return JSON.parse(event ? event.slice(5) : body);
}

test("publishing preparation stays out of the public MCP", async () => {
  for (const [origin, enabled] of [["https://agentapps.at", "true"], ["http://127.0.0.1:18768", "false"]]) {
    const { result } = await call(origin, "tools/list", {}, enabled);
    assert.deepEqual(result.tools.map(({ name }) => name), ["search_apps"]);
  }
});

test("local MCP produces a browser review link without saving or publishing", async () => {
  const origin = "http://127.0.0.1:18768";
  const { result } = await call(origin, "tools/call", { name: "prepare_app_listing", arguments: input }, "true");
  const url = new URL(result.structuredContent.reviewUrl);
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, "/apps/manage/");
  assert.equal(url.search, "");
  assert.deepEqual(readReviewDraft(url.hash), { ...input, community: false });
});

test("the editor rejects untrusted URLs and oversized proposals", () => {
  const hash = (draft) => "#draft=" + encodeURIComponent(JSON.stringify(draft));
  assert.throws(() => readReviewDraft(hash({ ...input, mcpUrl: "javascript:alert(1)" })), /HTTPS/);
  assert.throws(() => readReviewDraft(hash({ ...input, setupUrl: "https://name:secret@example.com" })), /credentials/);
  assert.throws(() => readReviewDraft("#draft=" + "x".repeat(21000)), /too large/);
});

test("local MCP proposes a title edit for an exact existing record", async () => {
  const uri = "at://did:plc:4hodhjl2kposuchzvpiviwps/fyi.atstore.listing.detail/3n42bnfkypsfx";
  const { result } = await call("http://127.0.0.1:18768", "tools/call", {
    name: "prepare_listing_title_edit", arguments: { uri, title: "Tabhoard" },
  }, "true");
  const url = new URL(result.structuredContent.reviewUrl);
  const { readReviewEdit, resolveOwnedEdit } = await import("../dist/apps/manage/handoff.js");
  const edit = readReviewEdit(url.hash);
  assert.equal(edit.uri, uri);
  assert.equal(edit.title, "Tabhoard");
  assert.deepEqual(result.structuredContent.changed, ["title"]);
  assert.throws(() => resolveOwnedEdit(edit, "did:plc:someoneelse", {}), /account that published/);
  assert.throws(() => resolveOwnedEdit(edit, edit.did, { [edit.collection]: [] }), /no longer available/);
  const existing = { uri, value: { name: "TabHoard", screenshots: [{ ref: "original" }] } };
  assert.equal(resolveOwnedEdit(edit, edit.did, { [edit.collection]: [existing] }).record, existing);
  assert.throws(() => readReviewEdit("#edit=" + encodeURIComponent(JSON.stringify({
    uri: uri.replace("fyi.atstore.listing.detail", "app.bsky.feed.post"), title: "New title",
  }))), /record URI/);
});

test("accepts an app account handle or DID in proposals and rejects anything else", async () => {
  const { listingDraft } = await import("../dist/apps/manage/handoff.js");
  const base = { name: "Planner", summary: "Plan.", setupUrl: "https://planner.crate.social/", mcpUrl: "https://planner.crate.social/mcp" };
  assert.equal(listingDraft({ ...base, appAccount: "@planner.crate.social" }).appAccount, "@planner.crate.social");
  assert.equal(listingDraft({ ...base, appAccount: "did:plc:abc" }).appAccount, "did:plc:abc");
  assert.throws(() => listingDraft({ ...base, appAccount: "<script>" }));
});

test("full edit proposals carry every editable field into the editor", async () => {
  const uri = "at://did:plc:4hodhjl2kposuchzvpiviwps/at.agentapps.listing/3n4gdojegxc2m";
  const { result } = await call("http://127.0.0.1:18768", "tools/call", {
    name: "prepare_listing_edit", arguments: {
      uri, summary: "Plan your year, your week and your day.", mcpUrl: "https://planner.crate.social/mcp",
      sourceUrl: "https://github.com/brittanyellich/crate-planner", appAccount: "planner.crate.social",
      iconUrl: "https://planner.crate.social/weekly/assets/icon-512.png", coverFocus: { x: 52, y: 20 },
    },
  }, "true");
  const { readReviewEdit, editFormFields } = await import("../dist/apps/manage/handoff.js");
  const edit = readReviewEdit(new URL(result.structuredContent.reviewUrl).hash);
  assert.deepEqual(editFormFields(edit), {
    summary: "Plan your year, your week and your day.", mcpUrl: "https://planner.crate.social/mcp",
    sourceUrl: "https://github.com/brittanyellich/crate-planner", appAccount: "planner.crate.social",
    iconUrl: "https://planner.crate.social/weekly/assets/icon-512.png", coverFocus: "52 20", community: true,
  });
  assert.match(result.content[0].text, /App profile \(Lexicon Community\): yes, published from planner\.crate\.social/);
});

test("edit proposals reject empty changes, non-title AT Store changes and bad focus points", async () => {
  const { listingEdit } = await import("../dist/apps/manage/handoff.js");
  const listing = "at://did:plc:4hodhjl2kposuchzvpiviwps/at.agentapps.listing/3n4gdojegxc2m";
  const store = "at://did:plc:4hodhjl2kposuchzvpiviwps/fyi.atstore.listing.detail/3n42bnfkypsfx";
  assert.throws(() => listingEdit({ uri: listing }), /at least one change/);
  assert.throws(() => listingEdit({ uri: store, mcpUrl: "https://example.com/mcp" }), /title changes only/);
  assert.throws(() => listingEdit({ uri: listing, coverFocus: { x: 101, y: 0 } }), /0 to 100/);
  assert.throws(() => listingEdit({ uri: listing, mcpUrl: "http://example.com/mcp" }), /HTTPS/);
  assert.equal(listingEdit({ uri: listing, appAccount: "planner.crate.social", community: false }).community, false);
});

test("drafts turn on the app profile when an app account is given, unless declined", async () => {
  const { listingDraft } = await import("../dist/apps/manage/handoff.js");
  const base = { name: "Planner", summary: "Plan.", setupUrl: "https://planner.crate.social/", mcpUrl: "https://planner.crate.social/mcp" };
  assert.equal(listingDraft(base).community, false);
  assert.equal(listingDraft({ ...base, appAccount: "planner.crate.social" }).community, true);
  assert.equal(listingDraft({ ...base, appAccount: "planner.crate.social", community: false }).community, false);
  const images = listingDraft({ ...base, iconUrl: "https://planner.crate.social/i.png", heroUrl: "https://planner.crate.social/og.png", heroAlt: "Cover", coverFocus: { x: 10, y: 90 } });
  assert.deepEqual([images.iconUrl, images.heroUrl, images.heroAlt, images.coverFocus], ["https://planner.crate.social/i.png", "https://planner.crate.social/og.png", "Cover", "10 90"]);
  assert.throws(() => listingDraft({ ...base, iconUrl: "http://planner.crate.social/i.png" }), /HTTPS/);
});
