export function recordsFor(draft) {
  const { name, summary, description, setupUrl, mcpUrl, sourceUrl, heroUrl, heroAlt, iconUrl, createdAt, updatedAt } = draft;
  const focus = /^(\d{1,3}) (\d{1,3})$/.exec(draft.coverFocus ?? "");
  const coverFocus = focus && { x: Math.min(100, +focus[1]), y: Math.min(100, +focus[2]) };
  const records = [[{
    $type: "at.agentapps.listing", name, description: summary, setupUrl, mcpUrl, createdAt,
    ...(sourceUrl && { sourceUrl }), ...(iconUrl && { iconUrl }), ...(heroUrl && { heroUrl, heroAlt }), ...(coverFocus && { coverFocus }),
  }]];
  if (draft.community) {
    const prefix = "community.lexicon.app.defs#";
    const links = [{ uri: setupUrl, role: prefix + "linkRoleWebsite" }];
    if (sourceUrl) links.push({ uri: sourceUrl, role: prefix + "linkRoleSourceCode" });
    links.push({ uri: mcpUrl, label: "MCP endpoint" });
    const images = [];
    if (iconUrl) images.push({ uri: iconUrl, purpose: prefix + "purposeIcon", alt: name + " app icon" });
    if (heroUrl) images.push({ uri: heroUrl, purpose: prefix + "purposeHero", alt: heroAlt });
    records.push([{
      $type: "community.lexicon.app.profile", name, description: summary, links, createdAt, updatedAt,
      ...(description && { longDescription: description }), ...(images.length && { images }),
    }, "The app’s own identity record, at record key self. Publish it from the app’s dedicated account, not a personal account."]);
  }
  if (draft.store) {
    records.push([{
      $type: "fyi.atstore.listing.detail", slug: draft.slug, name, tagline: summary, externalUrl: setupUrl,
      categorySlug: [draft.category], createdAt, updatedAt,
      ...(description && { description }),
      links: [
        ...(sourceUrl ? [{ type: "source", url: sourceUrl }] : []),
        { type: "other", label: "MCP endpoint", url: mcpUrl },
      ],
    }, heroUrl ? "Before publishing, upload the icon and cover to the publisher’s repo and add the returned blob references. The icon is required." : "Before publishing, upload the icon to the publisher’s repo and add its required blob reference."]);
  }
  return records;
}
