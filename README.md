# agentapps.at local prototype

Run `npm ci` and `npm run dev` to preview the public Worker. To open the publisher prototype, run `npm run build` and `python3 server.py`, then visit `http://127.0.0.1:8765/apps/manage/`. Wrangler’s public assets exclude the publisher editor and OAuth metadata.

The landing page uses a shared sticky stage on desktop with static compositions on mobile and when reduced motion is enabled. The BookHive captures and illustrated frame are supplied assets. The Tabhoard dragon comes from the Tabhoard repository’s public/favicon-192.png. Riley, Sam, the square-headed agent, and the lavender background come from Crate’s original landing/public/intro-art layers in collectivesocial/crate. The stage uses CSS background sizing to frame the original transparent canvas layers. The BookHive demo images replace the real profile photo with Riley and obscure the other titles. The direct Tabhoard-to-BookHive readback still needs a real-account check.

The library and JSON search read curated entries in `showcase.json`. Entries can describe an in-progress showcase app. A publishable listing requires an MCP URL.

## Publishing design

The draft `at.agentapps.listing` Lexicon describes a public listing written to the publisher's repo. The website indexes reviewed listings by AT URI. The publishing service should validate HTTPS URLs before writing. The Lexicon's URI format alone does not enforce HTTPS.

The proposed MCP exposes public `search_apps` over the same index and authenticated `publish_app` with a listing preview before consent. A web form could share the same write path. The public MCP supports search. Publisher tools and automatic enrollment of new listings are pending. The schema is published as `at.agentapps.listing`.

Proposed addition to the Kit's publishing guide once the listing flow exists: “List your app on agentapps.at so people and agents can find it. Publish a listing from your Atmosphere account with the app's name, what it does, its setup page, and its HTTPS MCP endpoint.” Keep the Kit, website, and each app in their own repositories.

The homepage ecosystem badges use the six app marks featured by [PDSls](https://pdsls.dev/), sourced from its public logo files and stylesheet.

## Publisher editor

Open `/apps/manage/` to draft listings or sign in with AT Protocol OAuth. Choose an existing Agent Apps listing to edit it, or import an existing AT Store listing from the signed-in account. Imported AT Store listings retain their record keys even when the website URL changes. Checking Lexicon Community or AT Store includes that destination in the next reviewed publish. Unchecking leaves its existing record alone.

- The required Agent Apps listing has an explicit HTTPS MCP endpoint. The community profile and AT Store listing can carry it as a labeled link.
- A single name, summary, primary URL, source URL, and artwork can be reused. The community profile takes a short description and optional long description. AT Store maps the summary to its tagline and additionally needs a stable slug, a category key, and an uploaded icon blob. The community profile can reuse the icon and cover as HTTPS URLs or use blobs with alt text.
- The editor lists existing Agent Apps records in the signed-in repository and preserves record keys, creation timestamps, and fields outside the form. A community profile uses the singleton key `self`, so a publisher with multiple distinct apps needs to use each app’s account for its canonical profile. A community entry is for a catalog reference and is a separate record.
- The publish confirmation identifies all selected destinations. Record writes share a repository batch with a commit precondition, so record changes either succeed together or fail together.

References: [AT Store listing schema](https://github.com/ATProtocol-Community/ATStore/blob/main/lexicons/fyi/atstore/listing/detail.json) and [Lexicon Community app namespace](https://lexicon.community/lexicons/#app).

## Cloudflare deployment

The website lives in [bluesky-social/agent-app-site](https://github.com/bluesky-social/agent-app-site). The Worker serves `dist/` as static assets and handles `GET /api/apps` from the same curated `showcase.json` as the prototype server.

- `npm ci` installs the locked Wrangler version. Use Node 22 or later.
- `npm run dev` previews the Worker locally, including the static routes and API.
- `npm run check` checks browser scripts and runs the Worker tests.
- `npm run deploy:check` builds a deployment bundle without uploading it.

Pull requests and pushes to `main` run checks. Production deployment is a manual run of **Check and deploy Agent Apps** from `main`. Configure the GitHub `production` environment with a `CLOUDFLARE_API_TOKEN` secret and a `CLOUDFLARE_ACCOUNT_ID` variable. Use a deployment token authorized for Workers and the `agentapps.at` zone. The Worker configuration declares `agentapps.at` as its custom domain. Check existing records and routes for that hostname in Cloudflare before the first production run.

Before enabling production deployment, verify Tabhoard's result in BookHive using a demo account, and confirm the curated listings and links. After deployment, exercise the homepage, About page, library, `/api/apps?q=save%20books`, and `/llms.txt` on the custom domain. With the publisher switch off, verify that `/apps/manage/` and `/oauth-client-metadata.json` return 404. The publisher uses the official browser OAuth SDK and an HTTPS client metadata document at `/oauth-client-metadata.json`. It requests create/update access to the three listing collections and permission to upload images. Image files are uploaded to the signed-in publisher’s PDS, then selected records are created or updated in one repository batch guarded by its commit CID. AT Store requires an uploaded icon for a new listing. New uploads replace the corresponding icon, cover, or screenshot set. Existing blobs are retained when no replacement is selected.

The library starts from curated entries. After reviewing a published listing, add a `listing` object with its exact record `uri` and HTTPS `pds` origin to the corresponding card in `showcase.json`. The website and MCP search then use that record’s current details. The card retains its curated prompt and readiness status, and falls back to its curated details if the record is unavailable. This mapping does not enroll new apps automatically.

### Disposable publisher acceptance

After `npm ci`, run `VLPDS_BIN=/absolute/path/to/vlpds npm run check:publisher-oauth`. Set `CHROME_BIN` if Chrome is installed outside the standard macOS location. Keep loopback port 18776 free. The script starts an in-memory PDS, a local editor server, and a fresh headless browser. It creates an unregistered account, seeds an AT Store record, and discards the PDS on exit.

The test substitutes handle and DID discovery for that account and permits its HTTP loopback issuer in the test bundle. The official browser SDK and disposable PDS handle the actual OAuth flow. The test checks sign-in and consent, then opens the unconsumed callback in a fresh browser context. It must fail before any token exchange. The initiating context completes the callback, imports the existing listing, and publishes the same title and artwork across all three records after confirmation while preserving the AT Store URI. The test restarts Chrome and the loopback editor, restores the stored session using the original browser profile, and verifies a successful refresh at the same issuer before signing out. It shortens only the advertised initial token lifetime in the fixture to exercise refresh in about a minute. Hosted client metadata and production indexing require separate checks.

### Publisher release switch

The publisher is released. Manual production deployments include the editor, the library approvals page and OAuth client metadata by default. Clear **Include the publisher editor, library approvals page and OAuth client metadata** to deploy the read-only build, which excludes those routes.

Run `npm run deploy:check` to dry-run the default build and `npm run deploy:publisher -- --dry-run` to dry-run the enabled build. Run `npm run dev:publisher-release -- --port 18778` to serve the enabled release locally. The release uses the production Worker and keeps the local-only publisher MCP and connector preview disabled.

### Production publisher checklist

1. Review the OAuth SDK’s transitive Zod 3 oversized-input advisory before enabling the editor. The browser publisher limits decoded responses from the OAuth client and authenticated account requests to 1 MiB before parsing, and it requests listing pages of 25 records. This reduces exposure while the SDK still depends on Zod 3. The dependency remains affected in npm audit.
2. Enable and build the publisher editor and client metadata in the production Worker. Verify sign-in and callback on the intended origin.
3. Sign in as Tabhoard’s owner, import the existing AT Store record, and publish the Agent Apps record with artwork. Confirm the AT Store record retains its original URI.
4. Bind the approved Agent Apps record URI to the existing Tabhoard card. Verify title, artwork, and links on the website and search results. Repeat for the other curated apps that have published listings.

## Search MCP

The public Worker exposes stateless Streamable HTTP at `/mcp`. Connect a compatible MCP client to `https://agentapps.at/mcp` after release. The only tool, `search_apps`, uses the same curated catalog as the website and `/api/apps`. Search by name or task, or omit the query to browse. Set `connectableOnly: true` to return only entries with a known MCP endpoint. Responses include readiness, the Agent Apps library link, and setup, source, and MCP URLs when available.

The App Library exposes a copyable MCP URL under **Connect your agent** and a first search to try. To rehearse a fresh connection, start Wrangler on port 18767 and run `npm run check:mcp`. For a deployed preview, use `npm run check:mcp -- https://your-preview.example/mcp`. The script uses the official remote client and checks both a real result and an empty result.

### Local publisher handoff

Run `npm run dev:publisher` and connect an MCP client to `http://127.0.0.1:18768/mcp`. The local-only `prepare_app_listing` tool returns a browser review link with the proposed public metadata in the URL fragment. Opening the link does not create a draft or publish. Choose **Use proposed details**, review or edit the form, and save a draft before signing in if you want to keep those details across the OAuth redirect. The public Worker keeps exposing only `search_apps`.

`list_publisher_listings` reads a publisher's existing listings by handle or DID, with icon, cover and approval status. `prepare_app_listing` checks the MCP URL and reports a warning without blocking, turns on the app profile when `appAccount` is given, and carries `iconUrl`, `heroUrl` and `coverFocus` into the editor.

For an existing listing, `prepare_listing_edit` accepts the full record URI and any of the title, summary, description, setup, MCP or source URL, app account and profile, image links and cover focus. AT Store records accept title changes only. `prepare_listing_title_edit` remains as a title-only shortcut. The browser keeps the proposal through sign-in and loads the exact record only if it belongs to the signed-in publisher. The publisher still reviews and confirms the write. This flow is a browser handoff and has no long-lived agent grant.

### Test separate agent authorization

Set `AGENTAPPS_CONNECTOR_FIXTURE` to the loopback PDS URL from a disposable Agent App Kit lease before running `npm run dev:publisher`. The generated local Worker exposes a protected `/connector/mcp` and its OAuth discovery. This consent flow takes credentials only for the disposable local PDS. It discards the PDS login session and issues a connector grant with one read-only tool, `publisher_connection`. It does not grant repository writes.

Run `node scripts/check-connector.mjs /path/to/disposable-lease.json` with that preview running. The test authorizes two independent clients, refreshes the first, revokes it, checks that the second still works, and reconnects the first. The local KV grant lasts 30 days between refreshes with a 90-day maximum from consent. The test Worker and its KV binding are excluded from the public build. Production publisher OAuth, owner-facing connected-agent management, and downstream write scopes remain separate work.
