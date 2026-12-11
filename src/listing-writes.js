import { TID } from "@atproto/common-web";
import { recordsFor } from "../dist/apps/manage/records.js";

export const listing = "at.agentapps.listing";
export const profile = "community.lexicon.app.profile";
export const store = "fyi.atstore.listing.detail";
export const collections = [listing, profile, store];
const imagePurpose = {
  icon: "community.lexicon.app.defs#purposeIcon",
  cover: "community.lexicon.app.defs#purposeHero",
  screenshot: "community.lexicon.app.defs#purposeScreenshot",
};

function canonical(url) {
  return url?.replace(/\/$/, "");
}

function mergeLinks(saved = [], next = [], key, urlKey) {
  return [
    ...next,
    ...saved.filter((link) => !next.some((item) =>
      item[urlKey] === link[urlKey] ||
      (item[key] && item[key] !== "other" && item[key] === link[key]) ||
      (item.label === "MCP endpoint" && item.label === link.label))),
  ];
}

function mergeArtwork(previous, uploads) {
  const purposes = new Set(uploads.map(({ purpose }) => purpose));
  return [...(previous ?? []).filter(({ purpose }) => !purposes.has(purpose)), ...uploads];
}

export function findTargets(records, draft, existingUri, importedStoreUri) {
  const sameUrl = (url) => canonical(url) === canonical(draft.setupUrl);
  const previous = existingUri
    ? records[listing].find(({ uri }) => uri === existingUri)
    : (importedStoreUri && records[listing].find(({ value }) => value.storeUri === importedStoreUri))
      || records[listing].find(({ value }) => sameUrl(value.setupUrl));
  if (existingUri && !previous) throw new Error("This listing was removed. Reload before publishing.");
  const community = records[profile].find(({ uri }) => uri.endsWith("/self"));
  if (draft.community && community && community.uri !== previous?.value.profileUri &&
      !community.value.links?.some(({ uri }) => sameUrl(uri) || canonical(uri) === canonical(previous?.value.setupUrl))) {
    throw new Error("This account already has a community app profile for a different app. Sign in with this app’s publisher account or leave that destination unchecked.");
  }
  const storeUri = previous?.value.storeUri ?? importedStoreUri;
  const existingStore = records[store].find(({ uri }) => uri === storeUri)
    ?? records[store].find(({ value }) => sameUrl(value.externalUrl));
  if (draft.store && importedStoreUri && existingStore?.uri !== importedStoreUri) {
    throw new Error("This AT Store listing is no longer in the signed-in account. Reload before publishing.");
  }
  if (draft.store && records[store].some(({ uri, value }) => value.slug === draft.slug && uri !== existingStore?.uri)) {
    throw new Error("That AT Store slug belongs to another listing in this account.");
  }
  return { [listing]: previous, [profile]: community, [store]: existingStore };
}

export function prepareWrites({ draft, targets, uploads, did, now, nextKey = TID.nextStr, appProfileUri, only }) {
  const output = recordsFor({ ...draft, createdAt: now, updatedAt: now })
    .filter(([record]) => !only || only.includes(record.$type));
  const keys = Object.fromEntries(output.map(([record]) => {
    const collection = record.$type;
    return [collection, targets[collection]?.uri.split("/").at(-1) ?? (collection === profile ? "self" : nextKey())];
  }));
  return output.map(([record]) => {
    const collection = record.$type;
    const previous = targets[collection]?.value ?? {};
    const value = { ...previous, ...record, createdAt: previous.createdAt ?? record.createdAt };
    if (collection === listing) {
      if (uploads.length) value.images = mergeArtwork(previous.images, uploads);
      if (keys[profile]) value.profileUri = `at://${did}/${profile}/${keys[profile]}`;
      else if (appProfileUri) value.profileUri = appProfileUri;
      if (keys[store]) value.storeUri = `at://${did}/${store}/${keys[store]}`;
    } else if (collection === profile) {
      value.links = mergeLinks(previous.links, record.links, "role", "uri");
      const imageUpdates = (record.images ?? []).map((image) => ({
        ...image,
        purpose: Object.keys(imagePurpose).find((purpose) => imagePurpose[purpose] === image.purpose),
      }));
      for (const image of uploads) {
        const limit = image.image.size <= 2_000_000;
        if (!limit) throw new Error("Images shared with Lexicon Community must be 2 MB or smaller.");
      }
      const uploaded = new Set(uploads.map(({ purpose }) => purpose));
      const replacements = [...imageUpdates.filter(({ purpose }) => !uploaded.has(purpose)), ...uploads]
        .map((image) => ({ ...image, purpose: imagePurpose[image.purpose] }));
      if (replacements.length) value.images = mergeArtwork(previous.images, replacements);
    } else {
      value.links = mergeLinks(previous.links, record.links, "type", "url");
      if (previous.categorySlug?.length) {
        value.categorySlug = [record.categorySlug[0], ...previous.categorySlug.slice(1)
          .filter((category) => category !== record.categorySlug[0])];
      }
      const icon = uploads.find(({ purpose }) => purpose === "icon");
      const cover = uploads.find(({ purpose }) => purpose === "cover");
      const screenshots = uploads.filter(({ purpose }) => purpose === "screenshot");
      if (icon) value.icon = icon.image;
      if (cover) value.heroImage = cover.image;
      if (screenshots.length) value.screenshots = screenshots.map(({ image }) => image);
      if (!value.icon) throw new Error("Choose an icon file to create an AT Store listing.");
    }
    return {
      $type: `com.atproto.repo.applyWrites#${targets[collection] ? "update" : "create"}`,
      collection,
      rkey: keys[collection],
      value,
    };
  });
}

const profileUriPattern = /^at:\/\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/community\.lexicon\.app\.profile\/self$/;
export function appProfileUriFor(did) {
  const uri = `at://${did}/${profile}/self`;
  if (!profileUriPattern.test(uri)) throw new Error("The app account could not be resolved.");
  return uri;
}
