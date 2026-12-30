import { Utils } from "@bitwarden/common/platform/misc/utils";
import {
  getCustomIconImage,
  getIconUris,
  guessDomainFromAppUri,
} from "@bitwarden/common/vault/icon/kyanet-custom-icon";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";

/** [kyanet patch] How many folders up from the login page to look for a favicon. */
const MAX_FOLDER_LEVELS = 4;

/**
 * [kyanet patch] Returns the favicon URLs to try, in order, when the icon from the icons server
 * fails to load: those of each of the login's websites, then those of its apps, whose websites are
 * only guessed.
 */
export function getFaviconFallbacks(cipher: CipherViewLike): string[] {
  const uris = getIconUris(cipher);
  const isApp = (uri: string) => guessDomainFromAppUri(uri) != null;
  const ordered = [...uris.filter((uri) => !isApp(uri)), ...uris.filter(isApp)];
  return [...new Set(ordered.flatMap(getUriFallbacks))];
}

/**
 * Returns the favicon URLs to try for one URI: `favicon.ico` in the folder of the website's page,
 * then in each folder above it, up to the site root.
 *
 * The icons server only looks for a favicon at the root of the site, so it misses sites that keep
 * it next to their login page (e.g. `https://biz.example.co.jp/web/favicon.ico` for
 * `https://biz.example.co.jp/web/id/login`). These URLs are loaded by the app directly, only for
 * logins whose icon the icons server could not find.
 */
function getUriFallbacks(uri: string): string[] {
  const appDomain = guessDomainFromAppUri(uri);
  if (appDomain != null) {
    // An app has no login page: try the root of the website guessed from its ID.
    return [`https://${appDomain}/favicon.ico`, `https://www.${appDomain}/favicon.ico`];
  }
  if (!/^https?:\/\//i.test(uri)) {
    return [];
  }

  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return [];
  }
  const bareHostname = url.hostname.replace(/\.$/, "");
  if (bareHostname.endsWith(".onion") || bareHostname.endsWith(".i2p")) {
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

  // A login on a subdomain (e.g. `auth.example.com`) often has no favicon of its own, while the
  // company's main site does: try the registrable domain, and its `www`, last.
  const domain = Utils.getDomain(uri);
  if (domain && domain !== url.hostname && !/^[\d.]+$/.test(domain)) {
    for (const host of [domain, `www.${domain}`]) {
      const candidate = `${url.protocol}//${host}/favicon.ico`;
      if (host !== url.hostname && !candidates.includes(candidate)) {
        candidates.push(candidate);
      }
    }
  }
  return candidates;
}

/** [kyanet patch] The desktop app's bridge to fetch icons in its main process. */
interface KyanetIconsBridge {
  fetch(url: string): Promise<string | null>;
}

function getIconsBridge(): KyanetIconsBridge | undefined {
  return (globalThis as { kyanetIcons?: KyanetIconsBridge }).kyanetIcons;
}

/**
 * Writes a line to the desktop app's log file, through its `ipc.platform.log` bridge; does nothing
 * elsewhere. Never pass URLs or other vault data.
 */
function logToDesktop(message: string): void {
  const log = (
    globalThis as { ipc?: { platform?: { log?: (level: number, message: string) => unknown } } }
  ).ipc?.platform?.log;
  try {
    void log?.(0, `[kyanet] ${message}`); // 0: LogLevel.Debug, which release builds do not write
  } catch {
    // Logging must never break the icon.
  }
}

/**
 * [kyanet patch] Returns the image URLs to try when a login's icon fails to load: the image set in
 * its "icon" custom field (when that is a direct image URL), then its favicon fallbacks.
 */
export function getIconCandidates(cipher: CipherViewLike): string[] {
  const customIcon = getCustomIconImage(cipher, null);
  const candidates = customIcon != null && /^https?:\/\//i.test(customIcon) ? [customIcon] : [];
  for (const fallback of getFaviconFallbacks(cipher)) {
    if (!candidates.includes(fallback)) {
      candidates.push(fallback);
    }
  }
  return candidates;
}

/**
 * [kyanet patch] Handles an icon image's error event by trying the login's other icon candidates
 * in the same image. Returns `true` while a candidate is being tried, and `false` when there are
 * none left, so that the caller can show the default icon.
 *
 * In the desktop app, the candidates are fetched by the main process and shown as `data:` URIs,
 * since some sites stop their images from loading in other origins. Elsewhere, the image loads
 * each candidate URL directly.
 */
export function retryWithFaviconFallback(
  event: Event | null | undefined,
  cipher: CipherViewLike,
): boolean {
  const image = event?.target;
  if (!(image instanceof HTMLImageElement)) {
    return false;
  }

  const candidates = getIconCandidates(cipher);
  const key = candidates.join(" ");
  // The image element is reused when the cipher changes, so start over for a new list.
  if (image.dataset.kyanetFallbackKey !== key) {
    image.dataset.kyanetFallbackKey = key;
    image.dataset.kyanetFallbackNext = "0";
    delete image.dataset.kyanetFallbackDone;
    delete image.dataset.kyanetFoundAt;
  }
  if (image.dataset.kyanetFallbackDone != null) {
    return false;
  }

  const bridge = getIconsBridge();
  if (bridge != null) {
    if (image.dataset.kyanetFallbackNext === "pending") {
      return true;
    }
    image.dataset.kyanetFallbackNext = "pending";
    logToDesktop(`Icon failed; trying ${candidates.length} fallbacks in the main process`);
    void loadThroughBridge(bridge, image, key, candidates);
    return true;
  }

  const next = Number(image.dataset.kyanetFallbackNext ?? "0");
  if (next === 0) {
    logToDesktop(`Icon failed; trying ${candidates.length} fallbacks directly (no bridge)`);
  }
  if (next >= candidates.length) {
    image.dataset.kyanetFallbackDone = "";
    return false;
  }
  image.dataset.kyanetFallbackNext = String(next + 1);
  image.src = candidates[next];
  return true;
}

/**
 * [kyanet patch] Returns the URL of the candidate that an image shows for a login, or `null` when
 * the image did not come from the login's candidates through the desktop app's bridge.
 */
export function getFoundIconUrl(image: HTMLImageElement, cipher: CipherViewLike): string | null {
  const isForCipher = image.dataset.kyanetFallbackKey === getIconCandidates(cipher).join(" ");
  return isForCipher && image.src.startsWith("data:image/")
    ? (image.dataset.kyanetFoundAt ?? null)
    : null;
}

async function loadThroughBridge(
  bridge: KyanetIconsBridge,
  image: HTMLImageElement,
  key: string,
  candidates: string[],
): Promise<void> {
  for (const candidate of candidates) {
    let dataUri: string | null = null;
    try {
      dataUri = await bridge.fetch(candidate);
    } catch {
      dataUri = null;
    }
    if (image.dataset.kyanetFallbackKey !== key) {
      return; // The image was reused for another cipher meanwhile.
    }
    if (dataUri != null && dataUri.startsWith("data:image/")) {
      image.dataset.kyanetFallbackDone = "";
      image.dataset.kyanetFoundAt = candidate;
      image.src = dataUri;
      return;
    }
  }

  logToDesktop(`None of ${candidates.length} fallbacks gave an icon`);
  // Nothing loaded: fire the error again, so that the component shows the default icon.
  image.dataset.kyanetFallbackDone = "";
  image.dispatchEvent(new Event("error"));
}
