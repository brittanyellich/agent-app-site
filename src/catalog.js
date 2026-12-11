const collection = "at.agentapps.listing";
const listingUriPattern = /^at:\/\/(did:[a-z]+:[a-zA-Z0-9.:%-]+)\/at\.agentapps\.listing\/([a-zA-Z0-9._~:-]+)$/;

function httpsUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    // Invalid record or catalog URL.
  }
}

function blobImage(pds, did, images, purpose) {
  const image = Array.isArray(images) && images.find((item) =>
    item?.purpose === purpose &&
    ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(item.image?.mimeType) &&
    typeof item.image.ref?.$link === "string" &&
    /^b[a-z2-7]{20,100}$/.test(item.image.ref.$link));
  if (!image) return;
  const url = new URL("/xrpc/com.atproto.sync.getBlob", pds);
  url.search = new URLSearchParams({ did, cid: image.image.ref.$link });
  return { imageUrl: url.href, imageAlt: typeof image.alt === "string" ? image.alt.slice(0, 1000) : "" };
}

function blobUrl(pds, did, image) {
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(image?.mimeType) ||
    typeof image.ref?.$link !== "string" || !/^b[a-z2-7]{20,100}$/.test(image.ref.$link)) return;
  const url = new URL("/xrpc/com.atproto.sync.getBlob", pds);
  url.search = new URLSearchParams({ did, cid: image.ref.$link });
  return url.href;
}

function focusPosition(focus) {
  const valid = (n) => Number.isInteger(n) && n >= 0 && n <= 100;
  if (!focus || !valid(focus.x) || !valid(focus.y)) return;
  return `${focus.x}% ${focus.y}%`;
}

export function readListingRecord({ uri, value }, pds, did) {
  if (typeof uri !== "string" || !uri.startsWith(`at://${did}/${collection}/`) || value?.$type !== collection) return;
  const name = typeof value.name === "string" && value.name.trim();
  const description = typeof value.description === "string" && value.description.trim();
  const setupUrl = httpsUrl(value.setupUrl);
  const mcpUrl = httpsUrl(value.mcpUrl);
  if (!name || name.length > 320 || !description || description.length > 2000 || !setupUrl || !mcpUrl) return;
  const heroUrl = httpsUrl(value.heroUrl);
  const artwork = blobImage(pds, did, value.images, "cover")
    ?? (heroUrl && {
      imageUrl: heroUrl,
      imageAlt: typeof value.heroAlt === "string" ? value.heroAlt.slice(0, 1000) : "",
    })
    ?? blobImage(pds, did, value.images, "icon");
  return {
    name,
    description,
    status: "Available",
    setupUrl,
    mcpUrl,
    ...(httpsUrl(value.sourceUrl) && { sourceUrl: httpsUrl(value.sourceUrl) }),
    ...artwork,
    ...(artwork?.imageUrl && focusPosition(value.coverFocus) && { imagePosition: focusPosition(value.coverFocus) }),
    uri,
    iconUrl: blobImage(pds, did, value.images, "icon")?.imageUrl ?? httpsUrl(value.iconUrl),
    screenshots: (Array.isArray(value.images) ? value.images : [])
      .filter((item) => item?.purpose === "screenshot")
      .map((item) => ({ url: blobUrl(pds, did, item.image), alt: typeof item.alt === "string" ? item.alt.slice(0, 1000) : "" }))
      .filter(({ url }) => url)
      .slice(0, 20),
    ...(typeof value.storeUri === "string" &&
      value.storeUri.startsWith(`at://${did}/fyi.atstore.listing.detail/`) && { storeUri: value.storeUri }),
  };
}

async function readApp({ listing, ...card }, fetchRecord) {
  const match = typeof listing?.uri === "string" && listing.uri.match(listingUriPattern);
  const pds = httpsUrl(listing?.pds);
  if (!match || !pds) return card;
  const [, did, rkey] = match;
  const url = new URL("/xrpc/com.atproto.repo.getRecord", pds);
  url.search = new URLSearchParams({ repo: did, collection, rkey });

  try {
    const response = await fetchRecord(url, { redirect: "manual", signal: AbortSignal.timeout(2500) });
    if (!response.ok) return card;
    const record = await response.json();
    if (record.uri !== listing.uri) return card;
    const app = readListingRecord(record, new URL(pds).origin, did);
    if (!app) return card;
    const { uri, ...fields } = app;
    return { ...card, ...fields, status: card.status, sourceUrl: fields.sourceUrl ?? card.sourceUrl };
  } catch {
    return card;
  }
}

export function readCatalog(cards, fetchRecord = fetch) {
  return Promise.all(cards.map((card) => readApp(card, fetchRecord)));
}
