const form = document.querySelector("form");
const query = document.querySelector("#query");
const status = document.querySelector("#status");
const results = document.querySelector("#results");
let pending;

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function card(app) {
  const article = element("article", "");
  if (app.imageUrl) {
    const image = element("img", "");
    image.className = "app-cover";
    image.src = app.imageUrl;
    image.alt = app.imageAlt ?? "";
    image.loading = "lazy";
    article.append(image);
  }
  const prompt = element("p", app.prompt);
  prompt.className = "prompt";
  article.append(element("h2", app.name), prompt, element("p", app.description), element("p", app.status));
  const links = element("div", "");
  links.className = "links";
  for (const [label, url] of [["Setup", app.setupUrl], ["Source", app.sourceUrl]]) {
    if (url) {
      const link = element("a", label);
      link.href = url;
      links.append(link);
    }
  }
  article.append(links);
  return article;
}

async function search() {
  pending?.abort();
  const request = new AbortController();
  pending = request;
  const params = new URLSearchParams({ q: query.value.trim() });
  try {
    const response = await fetch("/api/apps?" + params, { signal: request.signal });
    if (!response.ok) throw new Error("Search unavailable");
    const { apps } = await response.json();
    if (request.signal.aborted) return;
    results.replaceChildren(...apps.map(card));
    status.textContent = apps.length ? `${apps.length} ${apps.length === 1 ? "app" : "apps"}` : "No matching apps.";
  } catch {
    if (!request.signal.aborted) status.textContent = "Search is unavailable. Browse the Markdown library below.";
  }
}

query.value = new URLSearchParams(location.search).get("q") ?? "";
form.addEventListener("submit", (event) => {
  event.preventDefault();
  history.replaceState(null, "", "?" + new URLSearchParams({ q: query.value.trim() }));
  search();
});
search();

const copyButton = document.querySelector("#copy-mcp");
const mcpUrl = document.querySelector("#library-mcp-url");
const copyStatus = document.querySelector("#copy-mcp-status");

if (copyButton && navigator.clipboard?.writeText) {
  copyButton.hidden = false;
  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(mcpUrl.value);
      copyStatus.textContent = "MCP URL copied.";
    } catch {
      mcpUrl.focus();
      mcpUrl.select();
      copyStatus.textContent = "Copy the selected URL.";
    }
  });
}
