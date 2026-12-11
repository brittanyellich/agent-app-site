const byId = (id) => document.getElementById(id);
const status = byId("app-status");

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function show(id, visible) {
  byId(id).hidden = !visible;
}

function render(app) {
  document.title = `${app.name} · Agent Apps`;
  byId("app-name").textContent = app.name;
  byId("app-summary").textContent = app.description;
  if (app.iconUrl) byId("app-icon").src = app.iconUrl;
  show("app-icon", Boolean(app.iconUrl));
  if (app.imageUrl) {
    byId("app-cover").src = app.imageUrl;
    byId("app-cover").alt = app.imageAlt ?? "";
    if (app.imagePosition) byId("app-cover").style.objectPosition = app.imagePosition;
  }
  show("app-cover", Boolean(app.imageUrl));

  const meta = [app.status, ...(app.tags ?? [])].filter(Boolean).map((item) => element("li", item));
  if (app.publisher?.handle) {
    const item = element("li");
    const link = element("a", "by @" + app.publisher.handle);
    link.href = "https://bsky.app/profile/" + encodeURIComponent(app.publisher.handle);
    link.rel = "noopener";
    item.append(link);
    meta.splice(1, 0, item);
  }
  byId("app-meta").replaceChildren(...meta);

  const visit = byId("app-visit");
  if (app.setupUrl) visit.href = app.setupUrl;
  visit.hidden = !app.setupUrl;
  if (app.sourceUrl) byId("app-source").href = app.sourceUrl;
  show("app-source", Boolean(app.sourceUrl));

  const details = app.details ?? (app.prompt ? `Try asking: “${app.prompt}”` : "");
  byId("app-details").textContent = details;
  show("app-about", Boolean(details));

  const shots = app.screenshots ?? [];
  byId("app-shots").replaceChildren(...shots.map(({ url, alt }) => {
    const item = element("li");
    const figure = element("figure");
    const image = element("img");
    image.src = url;
    image.alt = alt;
    image.loading = "lazy";
    figure.append(image);
    if (alt) figure.append(element("figcaption", alt));
    item.append(figure);
    return item;
  }));
  show("app-screenshots", shots.length > 0);

  byId("app-mcp-url").textContent = app.mcpUrl ?? "";
  show("app-mcp", Boolean(app.mcpUrl));
  const copy = byId("app-copy");
  if (app.mcpUrl && navigator.clipboard?.writeText) {
    copy.hidden = false;
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(app.mcpUrl);
        byId("app-copy-status").textContent = "MCP URL copied.";
      } catch {
        byId("app-copy-status").textContent = "Select the URL above to copy it.";
      }
    });
  }

  const links = [
    ...(app.links ?? []),
    ...(app.uri ? [{ url: "https://pdsls.dev/" + app.uri, label: "Listing record" }] : []),
  ];
  byId("app-links").replaceChildren(...links.map(({ url, label }) => {
    const item = element("li");
    const link = element("a", label);
    link.href = url;
    link.rel = "noopener";
    item.append(link);
    return item;
  }));
  show("app-more", links.length > 0);

  status.hidden = true;
  byId("app").hidden = false;
}

const slug = location.pathname.split("/")[2];
fetch("/api/apps/" + encodeURIComponent(slug))
  .then(async (response) => {
    if (response.status === 404) throw new Error("This app isn’t in the library.");
    if (!response.ok) throw new Error("This app couldn’t be loaded. Try again shortly.");
    render((await response.json()).app);
  })
  .catch((error) => { status.textContent = error.message; });
