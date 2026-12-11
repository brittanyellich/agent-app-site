import assert from "node:assert/strict";
import { test } from "node:test";
import { readCatalog } from "./catalog.js";

const did = "did:plc:example";
const collection = "at.agentapps.listing";
const uri = `at://${did}/${collection}/3mq2z3a2bzb2n`;
const pds = "https://pds.example";
const card = { name: "Tabhoard", status: "Available", imageUrl: "/fallback.webp" };
const linkedCard = { ...card, listing: { uri, pds } };
const value = {
  $type: collection,
  name: "Tabhoard Books",
  description: "Save books with your agent.",
  setupUrl: "https://tabhoard.at/",
  mcpUrl: "https://tabhoard.at/mcp",
};

test("updates the existing card by exact record URI and renders uploaded cover artwork", async () => {
  const cid = "bafkreibaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const [result] = await readCatalog([linkedCard], (url) => {
    assert.equal(url.origin, pds);
    assert.equal(url.searchParams.get("repo"), did);
    assert.equal(url.searchParams.get("rkey"), "3mq2z3a2bzb2n");
    return Response.json({ uri, value: {
      ...value,
      images: [{ purpose: "cover", alt: "Tabhoard dragon", image: { mimeType: "image/webp", ref: { $link: cid } } }],
    } });
  });
  assert.equal(result.name, "Tabhoard Books");
  assert.equal(result.status, card.status);
  assert.equal(result.imageUrl, `${pds}/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did, cid })}`);
  assert.equal(result.imageAlt, "Tabhoard dragon");
  assert.equal(result.listing, undefined);
});

test("retains curated results when a record is missing, mismatched, or unsafe", async () => {
  for (const response of [
    new Response(null, { status: 404 }),
    Response.json({ uri: uri + "x", value }),
    Response.json({ uri, value: { ...value, setupUrl: "javascript:alert(1)" } }),
  ]) {
    assert.deepEqual(await readCatalog([linkedCard, card], () => response), [card, card]);
  }
});
