import assert from "node:assert/strict";
import { test } from "node:test";
import { findTargets, listing, prepareWrites, profile, store } from "./listing-writes.js";

const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const now = "2026-12-10T00:00:00.000Z";
const draft = {
  name: "New title", summary: "Save books.", setupUrl: "https://tabhoard.at/",
  mcpUrl: "https://tabhoard.at/mcp", community: true, store: true, slug: "tabhoard",
  category: "bookmarks",
};
const icon = { purpose: "icon", alt: "App icon", image: { size: 100 } };
const screenshot = { purpose: "screenshot", alt: "The reading list", image: { size: 500 } };
const empty = { [listing]: [], [profile]: [], [store]: [] };
const record = (collection, rkey, value) => ({ uri: `at://${did}/${collection}/${rkey}`, value });

test("creates only selected records and shares artwork across all three destinations", () => {
  let key = 0;
  const writes = prepareWrites({
    draft, targets: findTargets(empty, draft), uploads: [icon, screenshot], did, now,
    nextKey: () => String(++key),
  });
  assert.deepEqual(writes.map(({ collection }) => collection), [listing, profile, store]);
  assert.ok(writes.every(({ value }) => value.name === draft.name));
  assert.equal(writes[1].rkey, "self");
  assert.equal(writes[1].value.images[1].alt, screenshot.alt);
  assert.equal(writes[2].value.icon, icon.image);
  assert.deepEqual(writes[2].value.screenshots, [screenshot.image]);
  assert.equal(writes[0].value.storeUri, `at://${did}/${store}/2`);

  const primaryOnly = prepareWrites({ draft: { ...draft, community: false, store: false },
    targets: findTargets(empty, draft), uploads: [], did, now });
  assert.deepEqual(primaryOnly.map(({ collection }) => collection), [listing]);
});

test("updates record keys in place and preserves existing artwork, timestamps and unmanaged fields", () => {
  const storeRecord = record(store, "original-store", { slug: "tabhoard", icon: icon.image, team: [{ did }], createdAt: "2025-01-01T00:00:00.000Z" });
  const profileRecord = record(profile, "self", { tags: ["books"], links: [{ uri: draft.setupUrl }] });
  const primary = record(listing, "original-listing", { storeUri: storeRecord.uri, profileUri: profileRecord.uri });
  const targets = findTargets({ [listing]: [primary], [profile]: [profileRecord], [store]: [storeRecord] }, draft, primary.uri);
  const writes = prepareWrites({ draft, targets, uploads: [], did, now });
  assert.deepEqual(writes.map(({ rkey }) => rkey), ["original-listing", "self", "original-store"]);
  assert.ok(writes.every(({ $type, value }) => $type.endsWith("#update") && value.name === draft.name));
  assert.deepEqual(writes[2].value.team, [{ did }]);
  assert.equal(writes[2].value.createdAt, storeRecord.value.createdAt);
  assert.equal(writes[2].value.icon, icon.image);
});

test("prevents replacing another app's community profile or reusing another store listing's slug", () => {
  assert.throws(() => findTargets({ ...empty, [profile]: [record(profile, "self", { links: [{ uri: "https://other.test/" }] })] }, draft), /different app/);
  assert.throws(() => findTargets({ ...empty, [store]: [record(store, "key", { slug: "tabhoard", externalUrl: "https://other.test/" })] }, draft), /slug belongs/);
});

test("explicitly imported AT Store listings keep their keys after a website change", () => {
  const existing = record(store, "3n42bnfkypsfx", {
    slug: "tabhoard", externalUrl: "https://tabhoard.at", icon: icon.image, categorySlug: ["books", "productivity"],
  });
  const changed = { ...draft, setupUrl: "https://new.example/", category: "books" };
  const targets = findTargets({ ...empty, [store]: [existing] }, changed, undefined, existing.uri);
  const write = prepareWrites({ draft: changed, targets, uploads: [], did, now }).find(({ collection }) => collection === store);
  assert.equal(write.rkey, "3n42bnfkypsfx");
  assert.equal(write.$type, "com.atproto.repo.applyWrites#update");
  assert.equal(write.value.externalUrl, changed.setupUrl);
  assert.deepEqual(write.value.categorySlug, ["books", "productivity"]);
});

test("an imported store listing reuses its linked Agent Apps record after a URL change", () => {
  const existing = record(store, "original-store", { slug: draft.slug, externalUrl: draft.setupUrl });
  const primary = record(listing, "original-app", { storeUri: existing.uri, setupUrl: "https://old.example/" });
  const targets = findTargets({ ...empty, [listing]: [primary], [store]: [existing] }, draft, undefined, existing.uri);
  assert.equal(targets[listing], primary);
  assert.equal(targets[store], existing);
});

test("points the listing at a separate app account's profile without writing one here", async () => {
  const { appProfileUriFor } = await import("./listing-writes.js");
  const appProfileUri = appProfileUriFor("did:plc:appaccountappaccountapp");
  const writes = prepareWrites({ draft: { ...draft, community: false, store: false }, targets: {}, uploads: [],
    did: "did:plc:creator", now: "2026-12-10T00:00:00.000Z", nextKey: () => "3mq2z3a2bzb2n", appProfileUri });
  assert.deepEqual(writes.map(({ collection }) => collection), ["at.agentapps.listing"]);
  assert.equal(writes[0].value.profileUri, appProfileUri);
});

test("publishes only the app profile from the app account", () => {
  const writes = prepareWrites({ draft: { ...draft, community: true, store: true }, targets: {}, uploads: [],
    did: "did:plc:appaccountappaccountapp", now: "2026-12-10T00:00:00.000Z", only: ["community.lexicon.app.profile"] });
  assert.deepEqual(writes.map(({ collection, rkey }) => [collection, rkey]), [["community.lexicon.app.profile", "self"]]);
});

test("saves the cover focus point and the library uses it to crop", async () => {
  const { readListingRecord } = await import("./catalog.js");
  const [write] = prepareWrites({ draft: { ...draft, community: false, store: false, heroUrl: "https://example.com/c.png", heroAlt: "Cover", coverFocus: "30 80" },
    targets: {}, uploads: [], did: "did:plc:creator", now: "2026-12-10T00:00:00.000Z", nextKey: () => "3mq2z3a2bzb2n" });
  assert.deepEqual(write.value.coverFocus, { x: 30, y: 80 });
  const app = readListingRecord({ uri: "at://did:plc:creator/at.agentapps.listing/3mq2z3a2bzb2n", value: write.value }, "https://pds.example", "did:plc:creator");
  assert.equal(app.imagePosition, "30% 80%");
  const bad = readListingRecord({ uri: "at://did:plc:creator/at.agentapps.listing/3mq2z3a2bzb2n", value: { ...write.value, coverFocus: { x: "1;color:red", y: 2 } } }, "https://pds.example", "did:plc:creator");
  assert.equal(bad.imagePosition, undefined);
});
