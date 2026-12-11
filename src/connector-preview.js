import { OAuthError, OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ACCESS_SECONDS, IDLE_SECONDS, MAX_SECONDS, connectorTokenLifetimes } from "./connector-lifetime.js";

const scope = "publisher:connection";
const authorizePath = "/connector/authorize";
const resourcePath = "/connector/mcp";
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const now = () => Math.floor(Date.now() / 1000);

function consentPage(details, handle) {
  return `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Authorize a test agent · Agent Apps</title>
<h1>Connect ${escape(details.clientName)}</h1>
<p>Local test only. Use a disposable publisher account. This grant lets the agent check the connected account. It cannot edit listings.</p>
<p>The client name is self-reported. Authorization returns to <strong>${escape(details.redirectHost)}</strong>.
${details.redirectIsLoopback ? "That is an app listening on your computer." : ""}</p>
<form method="post" action="${authorizePath}">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <p><label>Test account handle <input name="identifier" autocomplete="username" required></label></p>
  <p><label>Test account password <input name="password" type="password" autocomplete="current-password" required></label></p>
  <button name="decision" value="approve">Allow</button>
  <button name="decision" value="deny" formnovalidate>Deny</button>
</form>`;
}

async function verifyFixtureAccount(request, form, pds) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) return null;
  const identifier = String(form.get("identifier") ?? "");
  const password = String(form.get("password") ?? "");
  if (!identifier || identifier.length > 253 || !password || password.length > 1024) return null;
  const response = await fetch(new URL("/xrpc/com.atproto.server.createSession", pds), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password }),
    redirect: "manual",
  });
  if (!response.ok) return null;
  const { did } = await response.json();
  return typeof did === "string" && did.startsWith("did:") ? did : null;
}

async function authorize(request, env, pds) {
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (request.method === "GET") {
      const parsed = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(parsed);
      const consent = await oauth.beginConsent(parsed);
      consent.headers.set("Content-Type", "text/html; charset=utf-8");
      consent.headers.set("Cache-Control", "no-store");
      return new Response(consentPage(details, consent.handle), { headers: consent.headers });
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (request.headers.get("Origin") !== new URL(request.url).origin) return new Response("Origin not allowed", { status: 403 });
    const form = await request.formData();
    const handle = String(form.get("handle") ?? "");
    if (form.get("decision") !== "approve") {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const approved = await oauth.approveConsent(request, handle, { scope: [scope] });
    const did = await verifyFixtureAccount(request, form, pds);
    if (!did) return new Response("Sign-in failed. Restart the connection with a disposable account.", { status: 401 });
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: encodeURIComponent(did),
      metadata: {},
      props: { did, authorizedAt: now() },
      scope: [scope],
      revokeExistingGrants: false,
    });
    approved.headers.set("Location", redirectTo);
    approved.headers.set("Cache-Control", "no-store");
    return new Response(null, { status: 302, headers: approved.headers });
  } catch {
    return new Response("Could not authorize this connection. Restart from your MCP client.", { status: 400 });
  }
}

function connectionMcp(request, props) {
  const expiresAt = props?.authorizedAt + MAX_SECONDS;
  if (!props?.did || !connectorTokenLifetimes(props.authorizedAt, now())) {
    return new Response("Reconnect this agent to renew its authorization.", { status: 401 });
  }
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "agent-apps-publisher-preview", version: "1.0.0" });
    server.registerTool("publisher_connection", {
      description: "Check which disposable publisher account authorized this connection.",
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: z.object({}).strict(),
      outputSchema: z.object({ did: z.string(), reconnectBy: z.string() }),
    }, async () => {
      const structuredContent = { did: props.did, reconnectBy: new Date(expiresAt * 1000).toISOString() };
      return { structuredContent, content: [{ type: "text", text: JSON.stringify(structuredContent) }] };
    });
    return server;
  });
  return handler.fetch(request);
}

export function localConnector(request, env, context, fallback) {
  const url = new URL(request.url);
  const fixture = env?.PUBLISHER_CONNECTOR_FIXTURE;
  if (env?.PUBLISHER_PREVIEW !== "true" || !env.OAUTH_KV || url.hostname !== "127.0.0.1" ||
      url.protocol !== "http:" || !/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(fixture ?? "")) return null;
  const resource = url.origin + resourcePath;
  return new OAuthProvider({
    apiRoute: resourcePath,
    apiHandler: { fetch: (request, _env, context) => connectionMcp(request, context.props) },
    defaultHandler: {
      fetch: (request, currentEnv) => new URL(request.url).pathname === authorizePath
        ? authorize(request, currentEnv, fixture)
        : fallback(),
    },
    authorizeEndpoint: authorizePath,
    tokenEndpoint: "/connector/token",
    clientRegistrationEndpoint: "/connector/register",
    accessTokenTTL: ACCESS_SECONDS,
    refreshTokenTTL: IDLE_SECONDS,
    refreshTokenIdleTTL: IDLE_SECONDS,
    scopesSupported: [scope],
    requiredScopes: [scope],
    resourceMetadata: { resource },
    tokenExchangeCallback: async ({ props }) => {
      const lifetimes = connectorTokenLifetimes(props?.authorizedAt, now());
      if (!lifetimes) throw new OAuthError("invalid_grant", { description: "Reconnect this agent to renew its authorization." });
      return lifetimes;
    },
  }).fetch(request, env, context);
}
