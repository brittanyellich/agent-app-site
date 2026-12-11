import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { build } from "esbuild";

const [command, ...args] = process.argv.slice(2);
if (command !== "dev" && command !== "deploy") {
  throw new Error("Use publisher-release.mjs dev or deploy.");
}

await mkdir(".wrangler", { recursive: true });
const directory = await mkdtemp(".wrangler/publisher-release-");
try {
  const assets = join(directory, "assets");
  await cp("dist", assets, { recursive: true });
  const ignoreFile = join(assets, ".assetsignore");
  const publisherPaths = new Set(["/apps/manage/", "/apps/admin/", "/oauth-client-metadata.json"]);
  const rules = (await readFile(ignoreFile, "utf8")).split(/\r?\n/);
  await writeFile(ignoreFile, rules.filter((rule) => !publisherPaths.has(rule.trim())).join("\n"));
  await build({
    entryPoints: ["src/publisher.js"],
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    outfile: join(assets, "apps/manage/publisher.js"),
  });
  await build({
    entryPoints: ["src/admin.js"],
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    outfile: join(assets, "apps/admin/admin.js"),
  });

  const config = JSON.parse(await readFile("wrangler.jsonc", "utf8"));
  config.$schema = relative(directory, config.$schema);
  config.main = relative(directory, config.main);
  config.assets.directory = "./assets";
  config.vars = { ...config.vars, PUBLISHER_RELEASE: "true" };
  const configPath = join(directory, "wrangler.json");
  await writeFile(configPath, JSON.stringify(config, null, 2));

  process.exitCode = await new Promise((resolveExit, reject) => {
    const wrangler = spawn(process.execPath, [
      "node_modules/wrangler/bin/wrangler.js", command, "--config", configPath, ...args,
    ], { stdio: "inherit" });
    const stop = () => wrangler.kill("SIGTERM");
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    wrangler.once("error", reject);
    wrangler.once("exit", (code) => {
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
      resolveExit(code ?? 1);
    });
  });
} finally {
  await rm(directory, { recursive: true, force: true });
}
