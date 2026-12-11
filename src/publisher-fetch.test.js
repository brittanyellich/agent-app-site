import assert from "node:assert/strict";
import { test } from "node:test";
import { publisherFetch, publisherResponseLimit } from "./publisher-fetch.js";

test("publisher fetch preserves normal responses and bounds streamed bytes", async (t) => {
  const response = Response.json({ ok: true });
  const fetch = t.mock.method(globalThis, "fetch", async () => response);

  assert.equal(await publisherFetch("https://example.test"), response);
  assert.deepEqual(await response.json(), { ok: true });

  const streaming = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(publisherResponseLimit / 2));
      controller.enqueue(new Uint8Array(publisherResponseLimit / 2));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  }));
  fetch.mock.mockImplementation(async () => streaming);
  await assert.rejects(publisherFetch("https://example.test"), /response larger than 1 MB/);
  assert.equal(streaming.bodyUsed, true);
});
