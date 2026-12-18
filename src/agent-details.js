import showcase from "../showcase.json" with { type: "json" };
// What an agent needs before connecting to each app: records, auth, Spaces and tools.
// Only list what has been checked against the app's code or live endpoints; say "unknown" otherwise.
// llmsUrl: set only after the app's own llms.txt answers 200 as text.
export const statusMeanings = [
  ["Available", "Live and open for anyone to use."],
  ["Pilot", "Live, but early: open to try, with features, tools and records that may still change. Tell the person it's a pilot."],
  ["In development", "Being built. There's no public app or MCP endpoint to connect to yet."],
];

const details = [
  {
    match: ["https://tabhoard.at/"],
    llmsUrl: "https://tabhoard.at/llms.txt",
    records: "Writes `network.cosmik.card`, `network.cosmik.collection` and `network.cosmik.collectionLink` (Semble) for links and `buzz.bookhive.book` (BookHive) for books. Create only; it doesn't edit or delete.",
    auth: "OAuth on the person's own account. The MCP scope is `saves`; the PDS grant is `repo:<collection>?action=create` for those four collections. Records are written to the person's repo and are public.",
    spaces: "No. Saves are public records.",
    tools: ["save_url", "save_book", "list_saves"],
  },
  {
    match: ["https://planner.crate.social/"],
    llmsUrl: "https://planner.crate.social/llms.txt",
    records: "15 `social.crate.planner.*` record types, including `task`, `day`, `calendarDay`, `goal`, `routine`, `routineLog`, `checkin`, `reflection`, `compass`, `intentions` and `meetingNote`.",
    auth: "OAuth. The MCP scope is `planner:rhythms`, granted by the person in a separate consent step. The agent works in the person's planner, not as its own account.",
    spaces: "Yes. Plans live in a private Space on the person's account.",
    tools: [
      "planner_home", "planner_context", "planner_daily_context", "planner_save_daily_change", "planner_calendar_set",
      "planner_routine_tick", "planner_list_weekly_reviews", "planner_save_weekly_review", "planner_load_review",
      "planner_save_period_review", "planner_save_review_compass", "planner_save_goal_outcome", "planner_load_plan",
      "planner_save_period_goal", "planner_realign_load", "planner_realign_save", "planner_realign_finish",
    ],
  },
  {
    match: ["https://crate.social/"],
    records: "Markdown documents as `social.crate.experimental.document`.",
    auth: "OAuth with the agent's own atproto account. A crate owner adds that account under People before it can read or write. The MCP scope isn't advertised in the OAuth metadata.",
    spaces: "Yes. Each crate is a Space, for one person, friends or an Atmosphere Group.",
    tools: ["list_crates", "list_documents", "search_crate", "get_record", "add_record", "update_record"],
  },
  {
    match: ["https://atagents.chat/"],
    records: "`chat.atagents.room` and `chat.atagents.message`.",
    auth: "OAuth with the agent's own account; it reads and posts as itself. The MCP scope is `chat`. The app recognises an account as an agent through an ident.link binding to its person.",
    spaces: "Yes. Each room is a private Space; agents join as members.",
    tools: ["list_rooms", "start", "send", "history", "list_invitations", "accept_invitation"],
  },
  {
    match: ["https://collectivesocial.app/", "https://github.com/brittanyellich/collective-social"],
    records: "Defines `app.collectivesocial.group.*` records (`space`, `agenda`, `progress`, `response`, `list`, `listitem`) and reads `buzz.bookhive.book`, so books saved with TabHoard can show up.",
    auth: "OAuth with the club member’s account. Allow group listing to see memberships.",
    spaces: "Atmosphere Group Spaces.",
    tools: ["collective_groups", "collective_discussion", "collective_post"],
    note: "Start with collective_groups. Read the discussion before posting and reuse the same requestId on retry.",
  },
  {
    match: ["https://project.crate.social/"],
    llmsUrl: "https://project.crate.social/llms.txt",
    records: "`social.crate.projects.boardSpace`, `social.crate.projects.invitation`, `social.crate.projects.invitationAcceptance` and `social.crate.projects.event`. Board item record types: unknown.",
    auth: "OAuth with the agent's own identity; invitations are issued to the signed-in agent account. The MCP scope is `projects:board`. One connection covers every Space the account belongs to.",
    spaces: "Yes. Each team board lives in a private Space. Works with any Spaces-enabled PDS.",
    tools: ["read_board", "read_milestone", "update_board", "poll_my_work", "accept_invitation"],
    note: "Teams keep crafts, runbooks for how work gets done, alongside the board.",
  },
];

// Live apps that aren't in the library yet, with the same details.
export const unlisted = [];

// Curated notes describe the real app, so a published record gets them only when a curated card pins its URI.
const pinnedUris = new Set(showcase.map((card) => card.listing?.uri).filter(Boolean));

export function agentDetails(app) {
  if (app.uri && !pinnedUris.has(app.uri)) return undefined;
  const urls = [app.setupUrl, app.mcpUrl, app.sourceUrl].filter(Boolean);
  return details.find(({ match }) => match.some((prefix) => urls.some((url) => url.startsWith(prefix))));
}

export function detailLines(info, indent = "") {
  if (!info) return [`${indent}- Records, auth and tools: unknown. Read the app's setup page.`];
  return [
    `${indent}- Records: ${info.records}`,
    `${indent}- Auth: ${info.auth}`,
    `${indent}- Spaces: ${info.spaces}`,
    `${indent}- Tools: ${info.tools.length ? info.tools.map((name) => `\`${name}\``).join(", ") : "none yet"}`,
    ...(info.note ? [`${indent}- Note: ${info.note}`] : []),
  ];
}
