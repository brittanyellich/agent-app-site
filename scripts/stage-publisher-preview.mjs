import { cp, mkdir, writeFile } from "node:fs/promises";

const directory = ".wrangler/publisher-preview";
const fixture = process.env.AGENTAPPS_CONNECTOR_FIXTURE;
if (fixture && !/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(fixture)) {
  throw new Error("The connector fixture must be a loopback PDS origin.");
}
await mkdir(directory, { recursive: true });
await cp("dist", directory + "/assets", {
  recursive: true,
  filter: (source) => !source.endsWith("/.assetsignore"),
});
await writeFile(directory + "/wrangler.json", JSON.stringify({
  name: "agent-app-site-publisher-preview",
  main: fixture ? "../../src/connector-worker.js" : "../../src/worker.js",
  compatibility_date: "2026-12-10",
  assets: { directory: "./assets", binding: "ASSETS", run_worker_first: ["/api/*", "/mcp", "/mcp/", "/apps/*", "/apps.md", "/llms.txt", "/connector/*", "/.well-known/oauth-*"] },
  vars: { PUBLISHER_PREVIEW: "true", ...(fixture && { PUBLISHER_CONNECTOR_FIXTURE: fixture }) },
  ...(fixture && { kv_namespaces: [{ binding: "OAUTH_KV", id: "agent-apps-local-connector" }] }),
  workers_dev: false,
  preview_urls: false,
}, null, 2));
