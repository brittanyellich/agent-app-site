import assert from "node:assert/strict";
import { test } from "node:test";
import { appMarkdown, libraryMarkdown } from "./pages.js";

const apps = [
  { name: "TabHoard", slug: "tabhoard", status: "Available", description: "Save links.", setupUrl: "https://tabhoard.at/", mcpUrl: "https://tabhoard.at/mcp" },
  { name: "Collective", slug: "collective", status: "Pilot", setupUrl: "https://collectivesocial.app/", mcpUrl: "https://collectivesocial.app/mcp", description: "Book club.", sourceUrl: "https://github.com/brittanyellich/collective-social" },
  { name: "Mystery", slug: "mystery", status: "Pilot", description: "Unknown app.", setupUrl: "https://mystery.example/" },
];

test("the library explains statuses, per-app records, auth, Spaces and tools", () => {
  const library = libraryMarkdown(apps);
  assert.match(library, /- Pilot: Live, but early/);
  assert.match(library, /\[TabHoard\][^\n]*\n  - Records: Writes `network\.cosmik\.card`[\s\S]*?  - Auth: OAuth on the person's own account[\s\S]*?  - Spaces: No[\s\S]*?  - Tools: `save_url`, `save_book`, `list_saves`/);
  assert.match(library, /\[Collective\][\s\S]*?Note: Start with collective_groups/);
  assert.match(library, /\[Mystery\][^\n]*\n  - Records, auth and tools: unknown/);
  assert.doesNotMatch(library, /Live, not yet listed/);
  assert.match(libraryMarkdown([{ name: "Projects", slug: "projects", status: "Pilot", description: "Board.", setupUrl: "https://project.crate.social/" }]), /\[Projects\][\s\S]*?`projects:board`[\s\S]*?`read_board`/);
});

test("app pages carry the same details for agents", () => {
  assert.match(appMarkdown(apps[0]), /## For agents\n\n- Records: Writes/);
  assert.match(appMarkdown({ ...apps[0], uri: "at://did:plc:4hodhjl2kposuchzvpiviwps/at.agentapps.listing/3n4envbxzyc26" }), /## For agents\n\n- Records: Writes/);
  assert.match(appMarkdown({ ...apps[0], uri: "at://did:plc:x/at.agentapps.listing/y" }), /## For agents\n\n- Records, auth and tools: unknown/);
});

test("llms.txt marks app summaries as generated and links an app's own llms.txt only when verified", async () => {
  const { llmsLine, llmsText } = await import("./pages.js");
  const app = { name: "TabHoard", slug: "tabhoard", status: "Available", description: "Save links.", setupUrl: "https://unverified.example/" };
  assert.equal(llmsLine(app, { llmsUrl: "https://tabhoard.at/llms.txt" }), "- [TabHoard](/apps/tabhoard.md): Save links. (Available). The app's own llms.txt: https://tabhoard.at/llms.txt");
  assert.equal(llmsLine(app, undefined), "- [TabHoard](/apps/tabhoard.md): Save links. (Available)");
  const text = llmsText("## Find an app\n\n- [App library](/apps.md): old\n\n## Next\n", [app]);
  assert.match(text, /summary Agent Apps generates[\s\S]*- \[TabHoard\]\(\/apps\/tabhoard\.md\): Save links\. \(Available\)\n\n## Next/);
  assert.doesNotMatch(text, /own llms\.txt: http/);
});

test("Projects links its verified upstream llms.txt", async () => {
  const { llmsLine } = await import("./pages.js");
  const line = llmsLine({ name: "Crate Projects", slug: "projects", status: "Available", description: "Boards.", setupUrl: "https://project.crate.social/" });
  assert.match(line, /The app's own llms\.txt: https:\/\/project\.crate\.social\/llms\.txt$/);
  const other = llmsLine({ name: "Crate", slug: "crate", status: "Available", description: "Context.", setupUrl: "https://crate.social/app/" });
  assert.doesNotMatch(other, /own llms/);
});

test("TabHoard links its verified upstream llms.txt", async () => {
  const { llmsLine } = await import("./pages.js");
  const line = llmsLine({ name: "TabHoard", slug: "tabhoard", status: "Available", description: "Save.", setupUrl: "https://tabhoard.at/" });
  assert.match(line, /The app's own llms\.txt: https:\/\/tabhoard\.at\/llms\.txt$/);
});

test("Planner links its verified upstream llms.txt", async () => {
  const { llmsLine } = await import("./pages.js");
  const line = llmsLine({ name: "Crate Planner", slug: "crate-planner", status: "Available", description: "Plan.", setupUrl: "https://planner.crate.social/" });
  assert.match(line, /The app's own llms\.txt: https:\/\/planner\.crate\.social\/llms\.txt$/);
});
