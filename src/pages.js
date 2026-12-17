import { agentDetails, detailLines, statusMeanings, unlisted } from "./agent-details.js";

const md = (value = "") => String(value).replace(/[\\`*_[\]<>]/g, "\\$&").replace(/\s+/g, " ").trim();

function libraryLine(app) {
  const details = [
    `[${md(app.name)}](/apps/${app.slug}.md) · ${md(app.status)}. ${md(app.description)}`,
    app.setupUrl && `[Visit app](${app.setupUrl})`,
    app.sourceUrl && `[Source](${app.sourceUrl})`,
    app.mcpUrl && `MCP endpoint: \`${app.mcpUrl}\``,
  ].filter(Boolean);
  return [`- ${details.join(" · ")}.`, ...detailLines(agentDetails(app), "  ")].join("\n");
}

function unlistedLine(app) {
  return [
    `- ${md(app.name)} · ${md(app.status)}. ${md(app.description)} · [Visit app](${app.setupUrl}) · MCP endpoint: \`${app.mcpUrl}\`.`,
    ...detailLines(app, "  "),
  ].join("\n");
}

export function libraryMarkdown(apps) {
  const statuses = statusMeanings.map(([name, meaning]) => `- ${name}: ${meaning}`).join("\n");
  return `# App library

Each app links to a detail page with setup, MCP and source links. Under each app: the records it reads or writes, how it signs in (the person's account or the agent's own), whether it uses Spaces, and its MCP tools. "Unknown" means we haven't confirmed it.

## Status

${statuses}

## Apps

${apps.map(libraryLine).join("\n")}
${unlisted.length ? `\n## Live, not yet listed\n\n${unlisted.map(unlistedLine).join("\n")}\n` : ""}
Ask the person before starting account authorization in any app.
`;
}

export function appMarkdown(app) {
  const lines = [`# ${md(app.name)}`, "", md(app.description), "", `- Status: ${md(app.status)}`];
  if (app.publisher?.handle) lines.push(`- Publisher: @${app.publisher.handle}`);
  if (app.tags?.length) lines.push(`- Tags: ${app.tags.map(md).join(", ")}`);
  if (app.setupUrl) lines.push(`- Visit app: ${app.setupUrl}`);
  if (app.mcpUrl) lines.push(`- MCP endpoint: \`${app.mcpUrl}\``);
  if (app.sourceUrl) lines.push(`- Source: ${app.sourceUrl}`);
  const own = agentDetails(app)?.llmsUrl;
  if (own) lines.push(`- The app's own llms.txt: ${own}`);
  for (const link of app.links ?? []) lines.push(`- ${md(link.label)}: ${link.url}`);
  if (app.uri) lines.push(`- Listing record: \`${app.uri}\``);
  if (app.details) lines.push("", "## About", "", md(app.details));
  lines.push("", "## For agents", "", ...detailLines(agentDetails(app)));
  if (app.prompt) lines.push("", "## Try asking", "", `> ${md(app.prompt)}`);
  if (app.screenshots?.length) {
    lines.push("", "## Screenshots", "", ...app.screenshots.map(({ url, alt }) => `- ![${md(alt)}](${url})`));
  }
  lines.push("", `Ask the person before starting account authorization in ${md(app.name)}.`);
  return lines.join("\n") + "\n";
}

export function llmsLine(app, info = agentDetails(app)) {
  const own = info?.llmsUrl ? `. The app's own llms.txt: ${info.llmsUrl}` : "";
  return `- [${md(app.name)}](/apps/${app.slug}.md): ${md(app.description)} (${md(app.status)})${own}`;
}

// Replace the static app quicklinks in llms.txt with the live library.
export function llmsText(source, apps) {
  const start = source.indexOf("- [App library](/apps.md)");
  const end = source.indexOf("\n## ", start) + 1;
  if (start < 0 || end <= start) return source;
  const links = apps.map((app) => llmsLine(app));
  const note = "Each /apps/<slug>.md link is a summary Agent Apps generates from the app's listing. Where an app publishes its own llms.txt, it's linked after the summary.";
  return `${source.slice(0, start)}- [App library](/apps.md): Every app with availability and links.\n\n${note}\n\n${links.join("\n")}\n\n${source.slice(end)}`;
}

const attr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Fill the detail page's title, description and main details before it reaches the browser.
export function renderAppPage(response, app) {
  if (typeof HTMLRewriter === "undefined") return response;
  const text = (value) => ({ element: (el) => { el.setInnerContent(value); } });
  return new HTMLRewriter()
    .on("title", text(`${app.name} · Agent Apps`))
    .on("head", { element: (el) => {
      el.append(`<meta name="description" content="${attr(app.description)}">`, { html: true });
      el.append(`<link rel="alternate" type="text/markdown" href="/apps/${app.slug}.md">`, { html: true });
    } })
    .on("#app-name", text(app.name))
    .on("#app-summary", text(app.description))
    .on("#app-visit", { element: (el) => { if (app.setupUrl) el.setAttribute("href", app.setupUrl); } })
    .transform(response);
}
