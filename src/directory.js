import { readListingRecord } from "./catalog.js";

// Only approvals written by this account decide which publishers appear in the library.
export const adminDid = "did:plc:4hodhjl2kposuchzvpiviwps";
export const approvalCollection = "at.agentapps.approval";
const listingCollection = "at.agentapps.listing";
const relay = "https://relay1.us-east.bsky.network";
const didPattern = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]+)$/;
const cacheMs = 5 * 60 * 1000;
const maxPages = 4;
let cache;

async function getJson(fetchJson, url) {
  const response = await fetchJson(url, { redirect: "manual", signal: AbortSignal.timeout(2500) });
  if (!response.ok) throw new Error(`${url.origin} returned ${response.status}`);
  return response.json();
}

export async function resolvePds(did, fetchJson = fetch) {
  if (!didPattern.test(did)) throw new Error("Unsupported DID");
  const url = did.startsWith("did:plc:")
    ? new URL("https://plc.directory/" + did)
    : new URL(`https://${did.slice(8)}/.well-known/did.json`);
  const doc = await getJson(fetchJson, url);
  if (doc.id !== did) throw new Error("DID document mismatch");
  const service = doc.service?.find(({ id, type }) =>
    (id === "#atproto_pds" || id === did + "#atproto_pds") && type === "AtprotoPersonalDataServer");
  const pds = new URL(service?.serviceEndpoint);
  if (pds.protocol !== "https:" || pds.username || pds.password) throw new Error("Unsupported PDS");
  return pds.origin;
}

export async function listRecords(did, collection, fetchJson = fetch) {
  const pds = await resolvePds(did, fetchJson);
  const records = [];
  let cursor;
  for (let page = 0; page < maxPages; page++) {
    const url = new URL("/xrpc/com.atproto.repo.listRecords", pds);
    url.search = new URLSearchParams({ repo: did, collection, limit: "100", ...(cursor && { cursor }) });
    const result = await getJson(fetchJson, url);
    records.push(...(result.records ?? []).filter(({ uri }) => typeof uri === "string" && uri.startsWith(`at://${did}/${collection}/`)));
    cursor = result.cursor;
    if (!cursor) break;
  }
  return { pds, records };
}

export async function readApprovedDids(fetchJson = fetch) {
  const { records } = await listRecords(adminDid, approvalCollection, fetchJson);
  return [...new Set(records
    .map(({ value }) => value?.$type === approvalCollection && value.subject)
    .filter((did) => typeof did === "string" && didPattern.test(did)))];
}

export async function readPublisherApps(did, fetchJson = fetch) {
  const { pds, records } = await listRecords(did, listingCollection, fetchJson);
  return records.map((record) => readListingRecord(record, pds, did)).filter(Boolean);
}

export async function discoverPublishers(fetchJson = fetch) {
  const dids = [];
  let cursor;
  for (let page = 0; page < maxPages; page++) {
    const url = new URL("/xrpc/com.atproto.sync.listReposByCollection", relay);
    url.search = new URLSearchParams({ collection: listingCollection, limit: "500", ...(cursor && { cursor }) });
    const result = await getJson(fetchJson, url);
    dids.push(...(result.repos ?? []).map(({ did }) => did).filter((did) => didPattern.test(did)));
    cursor = result.cursor;
    if (!cursor) break;
  }
  return [...new Set(dids)];
}

async function settle(items, read) {
  const results = await Promise.allSettled(items.map(read));
  return results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
}

// Approved publishers' records, cached per isolate. A failed refresh keeps the last good result.
export async function readPublishedApps(fetchJson = fetch, now = Date.now()) {
  if (cache && now - cache.at < cacheMs) return cache.apps;
  try {
    const dids = await readApprovedDids(fetchJson);
    const apps = (await settle(dids, (did) => readPublisherApps(did, fetchJson))).flat();
    cache = { at: now, apps };
  } catch {
    cache = { at: now - cacheMs + 30_000, apps: cache?.apps ?? [] };
  }
  return cache.apps;
}

export function resetDirectoryCache() {
  cache = undefined;
}

// Every publisher seen on the network, with their listings and approval state, for the admin page.
export async function readPublisherQueue(fetchJson = fetch) {
  const [discovered, approved] = await Promise.all([discoverPublishers(fetchJson), readApprovedDids(fetchJson)]);
  const dids = [...new Set([...approved, ...discovered])];
  return settle(dids, async (did) => {
    const apps = await readPublisherApps(did, fetchJson).catch(() => []);
    return {
      did,
      approved: approved.includes(did),
      apps: apps.map(({ name, description, setupUrl, mcpUrl, uri }) => ({ name, description, setupUrl, mcpUrl, uri })),
    };
  });
}
