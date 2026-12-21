import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";

/** [kyanet patch] How many folders up from the login page to look for a favicon. */
const MAX_FOLDER_LEVELS = 4;

/**
 * [kyanet patch] Returns the favicon URLs to try, in order, when the icon from the icons server
 * fails to load: `favicon.ico` in the folder of the login's first website URI, then in each folder
 * above it, up to the site root.
 *
 * The icons server only looks for a favicon at the root of the site, so it misses sites that keep
 * it next to their login page (e.g. `https://biz.example.co.jp/web/favicon.ico` for
 * `https://biz.example.co.jp/web/id/login`). These URLs are loaded by the app directly, only for
 * logins whose icon the icons server could not find.
 */
export function getFaviconFallbacks(cipher: CipherViewLike): string[] {
  const uri = CipherViewLikeUtils.uri(cipher);
  if (!uri || !/^https?:\/\//i.test(uri)) {
    return [];
  }

  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return [];
  }
  if (url.hostname.endsWith(".onion") || url.hostname.endsWith(".i2p")) {
    return [];
  }

  // The last path segment is the page itself, unless the path ends with "/".
  const folders = url.pathname
    .split("/")
    .slice(1, -1)
    .filter((folder) => folder !== "");
  const candidates: string[] = [];
  for (let level = Math.min(folders.length, MAX_FOLDER_LEVELS); level >= 0; level--) {
    const path = folders
      .slice(0, level)
      .map((folder) => folder + "/")
      .join("");
    candidates.push(`${url.origin}/${path}favicon.ico`);
  }
  return candidates;
}

/**
 * [kyanet patch] Handles an icon image's error event by loading the next favicon fallback for the
 * cipher into the same image. Returns `true` when a fallback is being tried, and `false` when there
 * are none left, so that the caller can show the default icon.
 */
export function retryWithFaviconFallback(
  event: Event | null | undefined,
  cipher: CipherViewLike,
): boolean {
  const image = event?.target;
  if (!(image instanceof HTMLImageElement)) {
    return false;
  }

  const candidates = getFaviconFallbacks(cipher);
  const key = candidates.join(" ");
  // The image element is reused when the cipher changes, so start over for a new list.
  const next =
    image.dataset.kyanetFallbackKey === key ? Number(image.dataset.kyanetFallbackNext ?? "0") : 0;

  if (next >= candidates.length) {
    return false;
  }

  image.dataset.kyanetFallbackKey = key;
  image.dataset.kyanetFallbackNext = String(next + 1);
  image.src = candidates[next];
  return true;
}
