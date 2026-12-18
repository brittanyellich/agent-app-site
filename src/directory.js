import { readListingRecord } from "./catalog.js";

// Only approvals written by this account decide which publishers appear in the library.
export const adminDid = "did:plc:4hodhjl2kposuchzvpiviwps";
export const approvalCollection = "at.agentapps.approval";
const listingCollection = "at.agentapps.listing";
const relay = "https://relay1.us-east.bsky.network";
const didPattern = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]+)$/;
const cacheMs = 60 * 1000;
const maxPages = 4;
const retryMs = 15_000;
export const maxQueuePublishers = 100;
let cache;
let refreshing;
let queueCache;
let queueRefreshing;
let generation = 0;

async function getJson(fetchJson, url) {
  const response = await fetchJson(url, { redirect: "manual", signal: AbortSignal.timeout(2500) });
  if (!response.ok) throw new Error(`${url.origin} returned ${response.status}`);
  return response.json();
}

export async function resolveIdentity(did, fetchJson = fetch) {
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
  const handle = doc.alsoKnownAs?.find((aka) => typeof aka === "string" && aka.startsWith("at://"))?.slice(5);
  return { pds: pds.origin, ...(handle && /^[a-zA-Z0-9.-]{1,253}$/.test(handle) && { handle }) };
}

export async function resolvePds(did, fetchJson = fetch) {
  return (await resolveIdentity(did, fetchJson)).pds;
}

export async function listRecords(did, collection, fetchJson = fetch) {
  const { pds, handle } = await resolveIdentity(did, fetchJson);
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
  return { pds, handle, records };
}

export async function readApprovedDids(fetchJson = fetch) {
  const { records } = await listRecords(adminDid, approvalCollection, fetchJson);
  return [...new Set(records
    .map(({ value }) => value?.$type === approvalCollection && value.subject)
    .filter((did) => typeof did === "string" && didPattern.test(did)))];
}

const text = (value, max) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

// Longer description, tags and extra links from the publisher's linked AT Store listing.
async function readStoreDetails(app, pds, fetchJson) {
  const rkey = app.storeUri?.split("/").pop();
  if (!rkey) return app;
  try {
    const url = new URL("/xrpc/com.atproto.repo.getRecord", pds);
    url.search = new URLSearchParams({ repo: app.storeUri.slice(5).split("/")[0], collection: "fyi.atstore.listing.detail", rkey });
    const { uri, value } = await getJson(fetchJson, url);
    if (uri !== app.storeUri) return app;
    const links = (Array.isArray(value?.links) ? value.links : []).flatMap(({ url, label, type }) => {
      try {
        const href = new URL(url);
        return href.protocol === "https:" && href.href !== app.mcpUrl
          ? [{ url: href.href, label: text(label, 80) ?? text(type, 40) ?? href.host }] : [];
      } catch {
        return [];
      }
    }).slice(0, 10);
    return {
      ...app,
      ...(text(value?.description, 4000) && { details: text(value.description, 4000) }),
      tags: (Array.isArray(value?.appTags) ? value.appTags : []).map((tag) => text(tag, 40)).filter(Boolean).slice(0, 10),
      links,
    };
  } catch {
    return app;
  }
}

export async function readPublisherApps(did, fetchJson = fetch) {
  const { pds, handle, records } = await listRecords(did, listingCollection, fetchJson);
  const apps = records.map((record) => readListingRecord(record, pds, did)).filter(Boolean);
  return Promise.all(apps.map(async (app) => ({
    ...(await readStoreDetails(app, pds, fetchJson)),
    publisher: { did, ...(handle && { handle }) },
  })));
}

export async function discoverPublishers(fetchJson = fetch, limit = Infinity) {
  const dids = [];
  let cursor;
  for (let page = 0; page < maxPages && new Set(dids).size < limit; page++) {
    const url = new URL("/xrpc/com.atproto.sync.listReposByCollection", relay);
    url.search = new URLSearchParams({ collection: listingCollection, limit: "500", ...(cursor && { cursor }) });
    const result = await getJson(fetchJson, url);
    dids.push(...(result.repos ?? []).map(({ did }) => did).filter((did) => didPattern.test(did)));
    cursor = result.cursor;
    if (!cursor) break;
  }
  return [...new Set(dids)].slice(0, limit);
}

async function settle(items, read) {
  const results = await Promise.allSettled(items.map(read));
  return results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
}

// Approved publishers' records, cached per isolate. Concurrent requests share one refresh,
// and a failed refresh keeps the last good result.
export function readPublishedApps(fetchJson = fetch, now = Date.now()) {
  if (cache && now - cache.at < cacheMs) return Promise.resolve(cache.apps);
  if (refreshing) return refreshing;
  const started = generation;
  const current = (async () => {
    try {
      const dids = await readApprovedDids(fetchJson);
      const apps = (await settle(dids, (did) => readPublisherApps(did, fetchJson))).flat();
      if (started === generation) cache = { at: now, apps };
      return apps;
    } catch {
      if (started !== generation) return [];
      cache = { at: now - cacheMs + retryMs, apps: cache?.apps ?? [] };
      return cache.apps;
    }
  })().finally(() => { if (refreshing === current) refreshing = undefined; });
  refreshing = current;
  return current;
}

export function resetDirectoryCache() {
  generation++;
  cache = refreshing = queueCache = queueRefreshing = undefined;
}

// Publishers seen on the network, with their listings and approval state, for the admin page.
// Anyone can call this, so it's cached and shared like the library, and capped at maxQueuePublishers
// (approved publishers first). A failed refresh serves the last good queue, or fails if there is none.
export function readPublisherQueue(fetchJson = fetch, now = Date.now()) {
  if (queueCache && now - queueCache.at < cacheMs) return Promise.resolve(queueCache.publishers);
  if (queueRefreshing) return queueRefreshing;
  const started = generation;
  const current = buildPublisherQueue(fetchJson)
    .then((publishers) => {
      if (started === generation) queueCache = { at: now, publishers };
      return publishers;
    })
    .catch((error) => {
      if (started !== generation || !queueCache) throw error;
      queueCache = { at: now - cacheMs + retryMs, publishers: queueCache.publishers };
      return queueCache.publishers;
    })
    .finally(() => { if (queueRefreshing === current) queueRefreshing = undefined; });
  queueRefreshing = current;
  return current;
}

async function buildPublisherQueue(fetchJson) {
  const [approved, discovered] = await Promise.all([
    readApprovedDids(fetchJson), discoverPublishers(fetchJson, maxQueuePublishers)]);
  const dids = [...new Set([...approved, ...discovered])].slice(0, maxQueuePublishers);
  return settle(dids, async (did) => {
    const { pds, handle, records } = await listRecords(did, listingCollection, fetchJson)
      .catch(() => ({ records: [] }));
    const apps = records.map((record) => readListingRecord(record, pds, did)).filter(Boolean);
    return {
      did,
      ...(handle && { handle }),
      approved: approved.includes(did),
      apps: apps.map(({ name, description, setupUrl, mcpUrl, uri, imageUrl, imageAlt }) =>
        ({ name, description, setupUrl, mcpUrl, uri, imageUrl, imageAlt })),
    };
  });
}
