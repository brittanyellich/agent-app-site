import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";

const binary = process.env.VLPDS_BIN;
assert(binary, "Set VLPDS_BIN to a local vlpds executable.");
const pds = "http://127.0.0.1:18776";
const handle = "publisher.example.com";
const password = "local-test-only-46832";
const editorPath = new URL("../dist/apps/manage/", import.meta.url);
const dist = new URL("../dist/", import.meta.url);
const source = await readFile(new URL("../src/publisher.js", import.meta.url), "utf8");
assert(source.includes("fetch: publisherFetch"), "Publisher OAuth fetch option changed.");
const bundle = await build({
  stdin: {
    contents: source.replace("fetch: publisherFetch", "fetch: publisherFetch, allowHttp: loopback"),
    resolveDir: new URL("../src/", import.meta.url).pathname,
  },
  bundle: true,
  format: "esm",
  write: false,
});
const files = new Map([
  ["/apps/manage/", new URL("index.html", editorPath)],
  ["/apps/manage/editor.js", new URL("editor.js", editorPath)],
  ["/apps/manage/handoff.js", new URL("handoff.js", editorPath)],
  ["/apps/manage/records.js", new URL("records.js", editorPath)],
  ["/style.css", new URL("style.css", dist)],
  ["/favicon.png", new URL("favicon.png", dist)],
  ["/assets/agent-apps.png", new URL("assets/agent-apps.png", dist)],
]);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const editor = createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  const asset = files.get(pathname);
  if (pathname === "/apps/manage/publisher.js") {
    response.writeHead(200, { "Content-Type": "text/javascript" }).end(bundle.outputFiles[0].contents);
  } else if (asset) {
    response.writeHead(200, { "Content-Type": types[extname(asset.pathname)] }).end(await readFile(asset));
  } else {
    response.writeHead(404).end();
  }
});
editor.listen(0, "127.0.0.1");
await once(editor, "listening");
const editorOrigin = "http://127.0.0.1:" + editor.address().port;
const profileDirectory = await mkdtemp(join(tmpdir(), "agentapps-oauth-"));
const pdsProcess = spawn(binary, [
  "--memory", "--listen", "127.0.0.1:18776", "--public-url", pds,
  "--handle-domain", "example.com", "--dev-mode", "--no-rate-limits", "--plc-mode", "unregistered",
], {
  stdio: "ignore",
  env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("VLPDS_"))),
});
const chrome = spawn(process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  "--headless", "--no-first-run", "--disable-gpu", "--remote-debugging-pipe",
  "--user-data-dir=" + profileDirectory,
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const pending = new Map();
let id = 0, buffer = "";
chrome.stdio[4].on("data", (bytes) => {
  buffer += bytes;
  for (let end; (end = buffer.indexOf("\0")) !== -1;) {
    const message = JSON.parse(buffer.slice(0,end)); buffer = buffer.slice(end+1);
    const request = pending.get(message.id);
    if (!request) continue;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  }
});
function send(method, params={}, sessionId) {
  return new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+"\0");
  });
}
try {
  const {targetId} = await send("Target.createTarget",{url:"about:blank"});
  const {sessionId} = await send("Target.attachToTarget",{targetId,flatten:true});
  const call = (method, params) => send(method,params,sessionId);
  const evaluate = async (expression) => {
    const result = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error("Browser assertion failed");
    return result.result.value;
  };
  const readyUrl = pds + "/.well-known/oauth-authorization-server";
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (pdsProcess.exitCode !== null) throw new Error("Disposable PDS exited. Is port 18776 free?");
    const response = await fetch(readyUrl, { signal: AbortSignal.timeout(500) }).catch(() => null);
    if (response?.ok && (await response.json()).issuer === pds) {
      await delay(250);
      if (pdsProcess.exitCode !== null) throw new Error("Disposable PDS could not bind port 18776.");
      ready = true;
      break;
    }
    await delay(100);
  }
  assert(ready, "Disposable PDS did not start.");
  const account = await (await fetch(pds + "/xrpc/com.atproto.server.createAccount", {
    method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({handle,password,email:"publisher@example.test"}),
  })).json();
  if (!account.did) throw Error(account.error + ": " + account.message);
  const {didDoc} = await (await fetch(pds + "/xrpc/com.atproto.identity.resolveDid?did=" + encodeURIComponent(account.did))).json();
  if (!didDoc) throw Error("Could not resolve disposable DID");
  const png = readFileSync(new URL("../dist/favicon.png", import.meta.url));
  const store = "fyi.atstore.listing.detail";
  const listing = "at.agentapps.listing";
  const profile = "community.lexicon.app.profile";
  const storeKey = "original-tabhoard";
  const storeUri = `at://${account.did}/${store}/${storeKey}`;
  async function rpc(method, data, contentType = "application/json") {
    const response = await fetch(pds + "/xrpc/" + method, {
      method: data ? "POST" : "GET",
      headers: {authorization: "Bearer " + account.accessJwt, "content-type": contentType},
      body: data && (contentType === "application/json" ? JSON.stringify(data) : data),
    });
    const result = await response.json();
    if (!response.ok) throw Error(method + ": " + result.error + " " + result.message);
    return result;
  }
  const {blob} = await rpc("com.atproto.repo.uploadBlob", png, "image/png");
  await rpc("com.atproto.repo.createRecord", {repo:account.did, collection:store, rkey:storeKey, record:{
    $type:store, name:"Tabhoard", tagline:"Save links and books.", description:"Save and revisit your links.", externalUrl:"https://tabhoard.at/", slug:"tabhoard", categorySlug:["books"], icon:blob
  }});
  await call("Page.enable");

  await call("Page.addScriptToEvaluateOnNewDocument", {source:`if (location.origin === ${JSON.stringify(editorOrigin)}) {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = function (input, init) {
      const url = new URL(input instanceof Request ? input.url : input, location.origin);

      if (url.hostname === "bsky.social" && url.pathname.endsWith("resolveHandle") && url.searchParams.get("handle") === ${JSON.stringify(handle)}) return Promise.resolve(Response.json({did:${JSON.stringify(account.did)}}));
      if (url.hostname === "plc.directory" && decodeURIComponent(url.pathname).endsWith(${JSON.stringify(account.did)})) return Promise.resolve(Response.json(${JSON.stringify(didDoc)}));
      if (url.origin !== ${JSON.stringify(pds)}) throw new Error("Unexpected OAuth service origin");
      return originalFetch(input, init);
    };
  }`});
  await call("Page.navigate",{url:editorOrigin + "/apps/manage/"});
  async function waitFor(expression, milestone) {
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await evaluate(expression)) return;
      await delay(150);
    }
    throw new Error("Timed out waiting for " + milestone);
  }
  await waitFor('document.readyState === "complete" && document.querySelector("#publisher-status")?.textContent === ""', "publisher initialization");
  await evaluate(`(() => { const f=document.querySelector("#publisher-login"); f.elements.handle.value=${JSON.stringify(handle)}; f.requestSubmit(); })()`);
  await waitFor(`location.origin === ${JSON.stringify(pds)} && !!document.querySelector('input[name=password]')`, "PDS sign-in");
  assert.equal(await evaluate("location.origin + location.pathname"), pds + "/oauth/authorize");
  const found = await evaluate(`(() => { const password=document.querySelector("input[name=password]"); if(!password)return false; password.form.elements.identifier.value=${JSON.stringify(handle)}; password.value=${JSON.stringify(password)}; password.form.requestSubmit(); return true; })()`);
  if (!found) throw Error("Missing OAuth sign-in form");
  await waitFor(`location.origin === ${JSON.stringify(pds)} && [...document.querySelectorAll("button")].some(button => button.textContent.trim() === "Allow")`, "consent");
  const consent = await evaluate(`(() => { const button=[...document.querySelectorAll("button")].find(button=>button.textContent.trim()==="Allow"); button?.click(); return !!button; })()`);
  if (!consent) throw Error("Missing OAuth consent button");
  await waitFor(`location.origin === ${JSON.stringify(editorOrigin)} && document.querySelector("#store-apps")?.options.length === 2`, "callback and account listings");
  const callback = await evaluate(`({origin:location.origin, path:location.pathname, identity:document.querySelector("#publisher-identity")?.textContent, status:document.querySelector("#publisher-status")?.textContent})`);
  assert.equal(callback.origin + callback.path, editorOrigin + "/apps/manage/");
  if (callback.identity !== "Signed in as "+account.did) throw Error("OAuth callback failed");
  const selected = await evaluate(`(() => {
    const picker = document.querySelector("#store-apps");
    picker.value = ${JSON.stringify(storeUri)};
    picker.dispatchEvent(new Event("change"));
    const form = document.querySelector("#app-editor");
    const original = form.elements.name.value;
    form.elements.name.value = "Tabhoard Local Acceptance";
    form.elements.name.dispatchEvent(new Event("input", { bubbles:true }));
    form.elements.community.checked = true;
    form.elements.community.dispatchEvent(new Event("input", { bubbles:true }));
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(png.toString("base64"))}), char => char.charCodeAt(0))], "cover.png", {type:"image/png"}));
    document.querySelector("#upload-cover").files = transfer.files;
    form.elements.heroAlt.value = "A test cover";
    form.elements.heroAlt.dispatchEvent(new Event("input", { bubbles:true }));
    document.querySelector("#publish-app").click();
    return { original, confirm:document.querySelector("#publish-confirm").open, status:document.querySelector("#editor-status").textContent };
  })()`);
  if (selected.original !== "Tabhoard" || !selected.confirm) throw Error(JSON.stringify(selected));
  const list = collection => rpc("com.atproto.repo.listRecords?" + new URLSearchParams({repo:account.did,collection}));
  if ((await list(listing)).records.length) throw Error("Write occurred before confirmation");
  await evaluate(`document.querySelector("#confirm-publish").click()`);
  await waitFor('/^(Published|Publishing could not be verified|Your account changed)/.test(document.querySelector("#editor-status")?.textContent)', "publish result");
  const publishedStatus = await evaluate(`document.querySelector("#editor-status").textContent`);
  if (!publishedStatus.startsWith("Published")) throw Error(publishedStatus);
  for (const collection of [listing, profile, store]) {
    const {records:[record]} = await list(collection);
    if ((record.value.name ?? record.value.displayName) !== "Tabhoard Local Acceptance") throw Error("Title mismatch in " + collection);
    if (!(record.value.images?.length || record.value.heroImage)) throw Error("Artwork missing in " + collection);
    if (collection === store && record.uri !== storeUri) throw Error("AT Store record moved");
  }
  console.log("Verified a confirmed local PDS batch wrote all three records and preserved the imported AT Store URI.");
  await evaluate(`document.querySelector("#publisher-logout").click()`);
  await waitFor(`document.querySelector("#publisher-login")?.hidden === false && document.querySelector("#publisher-account")?.hidden === true`, "sign-out");
  const signedOut = await evaluate(`document.querySelector("#publisher-login")?.hidden === false && document.querySelector("#publisher-account")?.hidden === true`);
  if (!signedOut) throw Error("Sign-out did not restore the signed-out state");
  console.log("Verified OAuth redirect, consent, callback, account restoration, and sign-out against disposable PDS.");

} finally {
  chrome.kill();
  pdsProcess.kill();
  editor.close();
  editor.closeAllConnections();
  await rm(profileDirectory, { recursive: true, force: true, maxRetries: 3 });
}
