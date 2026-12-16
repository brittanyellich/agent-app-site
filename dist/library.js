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
  const destination = `/apps/${app.slug}/`;
  const content = element(destination ? "a" : "div", "");
  if (destination) {
    content.className = "app-card-link";
    content.href = destination;
  }
  if (app.imageUrl) {
    const image = element("img", "");
    image.className = "app-cover";
    image.src = app.imageUrl;
    image.alt = app.imageAlt ?? "";
    if (app.imagePosition) image.style.objectPosition = app.imagePosition;
    image.loading = "lazy";
    content.append(image);
  }
  const prompt = element("p", app.prompt);
  prompt.className = "prompt";
  content.append(element("h2", app.name), prompt, element("p", app.description), element("p", app.status));
  if (destination) {
    const action = element("span", "View details →");
    action.className = "app-card-action";
    content.append(action);
  }
  article.append(content);
  if (app.setupUrl && app.sourceUrl && app.setupUrl !== app.sourceUrl) {
    const links = element("div", "");
    links.className = "links";
    const link = element("a", "Source");
    link.href = app.sourceUrl;
    link.setAttribute("aria-label", `Source for ${app.name}`);
    links.append(link);
    article.append(links);
  }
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

const connectDialog = document.querySelector("#connect-dialog");
const connectOpen = document.querySelector("#connect-open");
const copyStatus = document.querySelector("#copy-mcp-status");

if (connectDialog?.showModal) {
  document.querySelector("#connect-fallback").hidden = true;
  connectOpen.hidden = false;
  connectOpen.addEventListener("click", () => {
    copyStatus.textContent = "";
    connectDialog.showModal();
  });
  document.querySelector("#connect-close").addEventListener("click", () => connectDialog.close());
  connectDialog.addEventListener("click", (event) => {
    if (event.target === connectDialog) connectDialog.close();
  });
  connectDialog.addEventListener("close", () => connectOpen.focus());
  connectDialog.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const stops = [...connectDialog.querySelectorAll("button, input, a[href]")];
    const index = stops.indexOf(document.activeElement);
    const edge = event.shiftKey ? index <= 0 : index === stops.length - 1;
    if (!edge) return;
    event.preventDefault();
    stops.at(event.shiftKey ? -1 : 0).focus();
  });

}

for (const button of document.querySelectorAll("[data-copy]")) {
  const field = document.getElementById(button.dataset.copy);
  const label = document.querySelector(`label[for="${field.id}"]`).textContent;
  button.setAttribute("aria-label", `Copy ${label}`);
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      copyStatus.textContent = `Copied: ${field.value}`;
      button.textContent = "Copied";
      setTimeout(() => (button.textContent = "Copy"), 1500);
    } catch {
      field.focus();
      field.select();
      copyStatus.textContent = "Press Ctrl+C or ⌘C to copy the selected text.";
    }
  });
}
