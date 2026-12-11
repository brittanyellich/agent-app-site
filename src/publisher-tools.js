import { listRecords, readApprovedDids, resolveIdentity } from "./directory.js";

const listingCollection = "at.agentapps.listing";
const handlePattern = /^(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const didPattern = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]+)$/;
const imageTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];

async function handleDid(handle, fetchJson) {
  const timeout = () => AbortSignal.timeout(2500);
  try {
    const response = await fetchJson(new URL(`https://${handle}/.well-known/atproto-did`), { redirect: "manual", signal: timeout() });
    const did = response.ok && (await response.text()).trim();
    if (did && didPattern.test(did)) return did;
  } catch {
    // Fall back to DNS.
  }
  const url = new URL("https://cloudflare-dns.com/dns-query");
  url.search = new URLSearchParams({ name: `_atproto.${handle}`, type: "TXT" });
  const response = await fetchJson(url, { headers: { Accept: "application/dns-json" }, redirect: "manual", signal: timeout() });
  const answers = response.ok ? (await response.json()).Answer ?? [] : [];
  const did = answers.map(({ data }) => String(data).replace(/^"|"$/g, ""))
    .find((data) => data.startsWith("did="))?.slice(4);
  if (did && didPattern.test(did)) return did;
  throw new Error(`Could not resolve the handle ${handle}.`);
}

// Resolves a handle or DID. A handle only counts if its DID document claims it back.
export async function resolvePublisher(actor, fetchJson = fetch) {
  const value = actor.trim().replace(/^@/, "").toLowerCase();
  if (didPattern.test(actor.trim())) return actor.trim();
  if (!handlePattern.test(value)) throw new Error("Use an Atmosphere handle, such as you.example.com, or a DID.");
  const did = await handleDid(value, fetchJson);
  const { handle } = await resolveIdentity(did, fetchJson);
  if (handle?.toLowerCase() !== value) throw new Error(`The handle ${value} is not confirmed by its account.`);
  return did;
}

function imageStatus(value, purpose, urlField) {
  const blob = Array.isArray(value.images) && value.images.find((item) =>
    item?.purpose === purpose && imageTypes.includes(item.image?.mimeType) && typeof item.image.ref?.$link === "string");
  if (blob) return "uploaded";
  return typeof value[urlField] === "string" && value[urlField].startsWith("https://") ? "link" : "missing";
}

export async function listPublisherListings(actor, fetchJson = fetch) {
  const did = await resolvePublisher(actor, fetchJson);
  const [{ handle, records }, approved] = await Promise.all([
    listRecords(did, listingCollection, fetchJson),
    readApprovedDids(fetchJson).catch(() => undefined),
  ]);
  const listings = records.filter(({ value }) => value?.$type === listingCollection).map(({ uri, value }) => ({
    uri,
    name: typeof value.name === "string" ? value.name.slice(0, 320) : "",
    summary: typeof value.description === "string" ? value.description.slice(0, 2000) : "",
    setupUrl: typeof value.setupUrl === "string" ? value.setupUrl : "",
    mcpUrl: typeof value.mcpUrl === "string" ? value.mcpUrl : "",
    ...(typeof value.sourceUrl === "string" && { sourceUrl: value.sourceUrl }),
    ...(typeof value.profileUri === "string" && { profileUri: value.profileUri }),
    icon: imageStatus(value, "icon", "iconUrl"),
    cover: imageStatus(value, "cover", "heroUrl"),
    ...(value.coverFocus && Number.isInteger(value.coverFocus.x) && Number.isInteger(value.coverFocus.y) &&
      { coverFocus: { x: value.coverFocus.x, y: value.coverFocus.y } }),
    screenshots: Array.isArray(value.images) ? value.images.filter((item) => item?.purpose === "screenshot").length : 0,
  }));
  return {
    did,
    ...(handle && { handle }),
    libraryApproval: approved === undefined ? "unknown" : approved.includes(did) ? "approved" : "not approved",
    listings,
  };
}

function privateHost(hostname) {
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith("[");
}

// Checks whether an MCP endpoint answers like one. Never blocks a proposal; it only reports.
export async function checkMcpUrl(value, fetchJson = fetch) {
  const url = new URL(value);
  if (privateHost(url.hostname)) return { status: "warning", detail: "Use a public hostname for the MCP endpoint." };
  let response;
  try {
    response = await fetchJson(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
      headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agentapps.at listing check", version: "1" } },
      }),
    });
  } catch {
    return { status: "warning", detail: "The MCP endpoint did not respond within 5 seconds." };
  }
  void response.body?.cancel().catch(() => {});
  if (response.ok) return { status: "ok", detail: "The MCP endpoint answered an initialize request." };
  if (response.status === 401) {
    const challenge = response.headers.get("WWW-Authenticate") ?? "";
    return /resource_metadata=/i.test(challenge)
      ? { status: "ok", detail: "The MCP endpoint requires sign-in and advertises its OAuth metadata." }
      : { status: "warning", detail: "The MCP endpoint returned 401 without OAuth resource metadata, so agents may not know how to sign in." };
  }
  if (response.status >= 300 && response.status < 400) {
    return { status: "warning", detail: `The MCP endpoint redirects (${response.status}). List the final URL instead.` };
  }
  return { status: "warning", detail: `The MCP endpoint returned ${response.status}. Check the URL before publishing.` };
}
