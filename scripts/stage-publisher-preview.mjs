import { cp, mkdir, writeFile } from "node:fs/promises";

const directory = ".wrangler/publisher-preview";
await mkdir(directory, { recursive: true });
await cp("dist", directory + "/assets", {
  recursive: true,
  filter: (source) => !source.endsWith("/.assetsignore"),
});
await writeFile(directory + "/wrangler.json", JSON.stringify({
  name: "agent-app-site-publisher-preview",
  main: "../../src/worker.js",
  compatibility_date: "2026-12-10",
  assets: { directory: "./assets", binding: "ASSETS", run_worker_first: ["/api/*", "/mcp", "/mcp/"] },
  vars: { PUBLISHER_PREVIEW: "true" },
  workers_dev: false,
  preview_urls: false,
}, null, 2));
