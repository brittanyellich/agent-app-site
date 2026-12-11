import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const [, , credentialsPath, endpoint = "http://127.0.0.1:18768/connector/mcp"] = process.argv;
if (!credentialsPath) throw new Error("Pass the disposable Agent App Kit lease credentials path.");
const resource = new URL(endpoint);
assert.equal(resource.hostname, "127.0.0.1");
assert.equal(resource.protocol, "http:");
assert.equal(resource.pathname, "/connector/mcp");
const origin = resource.origin;
const { owner } = JSON.parse(await readFile(credentialsPath, "utf8"));
assert.match(owner.handle, /\.vlpds\.test$/);

async function send(path, init) {
  const url = new URL(path, origin);
  assert.equal(url.origin, origin);
  return fetch(url, { redirect: "manual", ...init });
}

async function json(response, status) {
  if (response.status !== status) {
    const body = await response.json().catch(() => ({}));
    throw new Error(`Expected HTTP ${status}, got ${response.status} ${body.error ?? ""}`);
  }
  return response.json();
}

function tokenRequest(data) {
  return send("/connector/token", { method: "POST", body: new URLSearchParams(data) });
}

async function grant(name, existingClient) {
  const redirect = "http://127.0.0.1:18772/callback";
  const clientId = existingClient ?? (await json(await send("/connector/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: "none" }),
  }), 201)).client_id;
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("hex");
  const query = new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: "code",
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    resource: resource.href, scope: "publisher:connection", state,
  });
  const consent = await send("/connector/authorize?" + query);
  assert.equal(consent.status, 200);
  const cookie = consent.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
  const html = await consent.text();
  const handle = html.match(/name="handle" value="([^"]+)"/)?.[1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  assert.ok(handle);
  const approved = await send("/connector/authorize", {
    method: "POST",
    headers: { Origin: origin, Cookie: cookie },
    body: new URLSearchParams({ handle, identifier: owner.handle, password: owner.password, decision: "approve" }),
  });
  assert.equal(approved.status, 302);
  const callback = new URL(approved.headers.get("Location"));
  assert.equal(callback.origin + callback.pathname, redirect);
  assert.equal(callback.searchParams.get("state"), state);
  const tokens = await json(await tokenRequest({
    grant_type: "authorization_code", client_id: clientId, code: callback.searchParams.get("code"),
    code_verifier: verifier, redirect_uri: redirect, resource: resource.href,
  }), 200);
  return { clientId, ...tokens };
}

async function checkMcp(accessToken) {
  const client = new Client({ name: "connector-acceptance", version: "1.0.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(resource, {
      requestInit: { headers: { Authorization: "Bearer " + accessToken } },
    }));
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(({ name }) => name), ["publisher_connection"]);
    const { structuredContent } = await client.callTool({ name: "publisher_connection", arguments: {} });
    assert.equal(structuredContent.did, owner.did);
  } finally {
    await client.close();
  }
}

const challenge = await send(resource.pathname);
assert.equal(challenge.status, 401);
assert.match(challenge.headers.get("WWW-Authenticate"), /resource_metadata/);
const first = await grant("Disposable agent one");
const second = await grant("Disposable agent two");
await checkMcp(first.access_token);
await checkMcp(second.access_token);

const rotated = await json(await tokenRequest({
  grant_type: "refresh_token", client_id: first.clientId, refresh_token: first.refresh_token, resource: resource.href,
}), 200);
assert.notEqual(rotated.refresh_token, first.refresh_token);
await checkMcp(rotated.access_token);

const revoked = await tokenRequest({ token: rotated.refresh_token, client_id: first.clientId });
assert.equal(revoked.status, 200);
const refused = await tokenRequest({
  grant_type: "refresh_token", client_id: first.clientId, refresh_token: rotated.refresh_token, resource: resource.href,
});
assert.equal(refused.status, 400);
assert.equal((await send(resource.pathname, { headers: { Authorization: "Bearer " + rotated.access_token } })).status, 401);
await checkMcp(second.access_token);
const reconnected = await grant("Disposable agent one", first.clientId);
await checkMcp(reconnected.access_token);
console.log("Two agents consented. The first refreshed, was independently revoked, then reconnected. The second kept working.");
