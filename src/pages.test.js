import assert from "node:assert/strict";
import { test } from "node:test";
import { appMarkdown, libraryMarkdown } from "./pages.js";

const apps = [
  { name: "TabHoard", slug: "tabhoard", status: "Available", description: "Save links.", setupUrl: "https://tabhoard.at/", mcpUrl: "https://tabhoard.at/mcp" },
  { name: "Collective", slug: "collective", status: "In development", description: "Book club.", sourceUrl: "https://github.com/brittanyellich/collective-social" },
  { name: "Mystery", slug: "mystery", status: "Pilot", description: "Unknown app.", setupUrl: "https://mystery.example/" },
];

test("the library explains statuses, per-app records, auth, Spaces and tools", () => {
  const library = libraryMarkdown(apps);
  assert.match(library, /- Pilot: Live, but early/);
  assert.match(library, /\[TabHoard\][^\n]*\n  - Records: Writes `network\.cosmik\.card`[\s\S]*?  - Auth: OAuth on the person's own account[\s\S]*?  - Spaces: No[\s\S]*?  - Tools: `save_url`, `save_book`, `list_saves`/);
  assert.match(library, /\[Collective\][\s\S]*?Note: There's no MCP endpoint yet/);
  assert.match(library, /\[Mystery\][^\n]*\n  - Records, auth and tools: unknown/);
  assert.doesNotMatch(library, /Live, not yet listed/);
  assert.match(libraryMarkdown([{ name: "Projects", slug: "projects", status: "Pilot", description: "Board.", setupUrl: "https://project.crate.social/" }]), /\[Projects\][\s\S]*?`projects:board`[\s\S]*?`read_board`/);
});

test("app pages carry the same details for agents", () => {
  assert.match(appMarkdown({ ...apps[0], uri: "at://did:plc:x/at.agentapps.listing/y" }), /## For agents\n\n- Records: Writes/);
});
