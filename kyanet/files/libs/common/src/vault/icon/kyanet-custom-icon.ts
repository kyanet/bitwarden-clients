import { isDesktopAppUri } from "../../desktop-native/models/desktop-autotype-pairing-uri";
import { Utils } from "../../platform/misc/utils";
import { CipherViewLike, CipherViewLikeUtils } from "../utils/cipher-view-like-utils";

/** [kyanet patch] The name of the custom field that sets a login's icon. */
export const CUSTOM_ICON_FIELD_NAME = "icon";

function getCustomIconValue(cipher: CipherViewLike): string | undefined {
  return CipherViewLikeUtils.getFields(cipher)
    ?.find((field) => field.name?.trim().toLowerCase() === CUSTOM_ICON_FIELD_NAME)
    ?.value?.trim();
}

/**
 * [kyanet patch] Returns the image for a login's icon from its custom field named "icon"
 * (case-insensitive), or `null` when it has none. The field's value may be:
 * - an image URL with a path (e.g. `https://example.com/favicon.ico`) or a `data:image/...` URI,
 *   used as is
 * - a hostname or a site URL without a path (e.g. `example.com`), whose favicon is fetched from the
 *   icons server in place of the login's own website
 */
export function getCustomIconImage(
  cipher: CipherViewLike,
  iconsServerUrl: string | null,
): string | null {
  const value = getCustomIconValue(cipher);

  if (!value) {
    return null;
  }

  const lowerValue = value.toLowerCase();
  if (lowerValue.startsWith("data:image/")) {
    return value;
  }

  const isUrl = lowerValue.startsWith("https://") || lowerValue.startsWith("http://");
  if (isUrl) {
    const pathname = Utils.getUrl(value)?.pathname ?? "";
    if (pathname.length > 1 || iconsServerUrl == null) {
      return value;
    }
  }

  if (iconsServerUrl == null) {
    return null;
  }

  const hostname = Utils.getHostname(isUrl ? value : `https://${value}`);
  return hostname ? `${iconsServerUrl}/${hostname}/icon.png` : null;
}

/** [kyanet patch] Second-level labels under a country code, as in `co.jp` or `com.au`. */
const SECOND_LEVEL_LABELS = new Set([
  "ac",
  "ad",
  "co",
  "ed",
  "go",
  "gr",
  "lg",
  "ne",
  "or",
  "com",
  "edu",
  "gov",
  "mil",
  "net",
  "org",
]);

const APP_URI_PREFIXES = ["androidapp://", "iosapp://"];

/**
 * [kyanet patch] Guesses the website domain of an Android package name or iOS bundle ID, which
 * usually starts with its publisher's domain reversed: `jp.co.example.app` → `example.co.jp`,
 * `com.example.android.mail` → `example.com`. Returns `null` when it doesn't look like one.
 */
export function guessDomainFromAppId(appId: string): string | null {
  const labels = appId.trim().toLowerCase().split(".");
  if (
    labels.length < 2 ||
    !labels.every((label) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label))
  ) {
    return null;
  }
  const isUnderCountryCode =
    labels.length >= 3 && labels[0].length === 2 && SECOND_LEVEL_LABELS.has(labels[1]);
  return labels
    .slice(0, isUnderCountryCode ? 3 : 2)
    .reverse()
    .join(".");
}

/**
 * [kyanet patch] Returns the guessed website domain of an `androidapp://` or `iosapp://` URI, or
 * `null` for any other URI.
 */
export function guessDomainFromAppUri(uri: string | null | undefined): string | null {
  const lowerUri = uri?.trim().toLowerCase() ?? "";
  const prefix = APP_URI_PREFIXES.find((p) => lowerUri.startsWith(p));
  return prefix == null
    ? null
    : guessDomainFromAppId(lowerUri.slice(prefix.length).split(/[/?#]/)[0]);
}

/** [kyanet patch] How many of a login's URIs are used to look for its icon. */
const MAX_ICON_URIS = 5;

/** [kyanet patch] Returns a login's URIs that may give it an icon, in order. */
export function getIconUris(cipher: CipherViewLike): string[] {
  const uris = (CipherViewLikeUtils.getLogin(cipher)?.uris ?? []) as { uri?: string | null }[];
  return uris
    .map(({ uri }) => uri?.trim() ?? "")
    .filter((uri) => uri !== "")
    .slice(0, MAX_ICON_URIS);
}

/**
 * Returns the hostname of a website's URI, or `null` for anything else, such as an app or a
 * regular expression that matches websites.
 */
function getWebsiteHostname(uri: string): string | null {
  if (!/^(https?:\/\/)?[a-z0-9_-]+(\.[a-z0-9_-]+)+([:/?#]|$)/i.test(uri)) {
    return null;
  }
  const hostname = Utils.getHostname(uri);
  return hostname && !/\.(onion|i2p)$/.test(hostname) ? hostname : null;
}

/**
 * [kyanet patch] Returns the image for a login's icon set by the kyanet patches, or `null` to use
 * the upstream logic, which only knows the first URI: the "icon" custom field first, then, for a
 * login whose first URI is not a website, the favicon of the first URI that is one, or else of the
 * website guessed from an Android or iOS app's ID.
 */
export function getKyanetIconImage(
  cipher: CipherViewLike,
  iconsServerUrl: string | null,
): string | null {
  const customIcon = getCustomIconImage(cipher, iconsServerUrl);
  if (customIcon != null || iconsServerUrl == null) {
    return customIcon;
  }
  const uris = getIconUris(cipher);
  const hostnames = uris.map(getWebsiteHostname);
  if (hostnames[0] != null) {
    return null;
  }
  const host =
    hostnames.find((hostname) => hostname != null) ??
    uris.map(guessDomainFromAppUri).find((domain) => domain != null);
  return host == null ? null : `${iconsServerUrl}/${host}/icon.png`;
}

/**
 * [kyanet patch] The default icon for a login whose URI is an Android or iOS app, shown when no
 * image is found: a phone, from Bitwarden's own icon font. Returns `null` for any other login.
 */
export function getKyanetLoginIcon(cipher: CipherViewLike): string | null {
  const lowerUri = CipherViewLikeUtils.uri(cipher)?.trim().toLowerCase() ?? "";
  return APP_URI_PREFIXES.some((prefix) => lowerUri.startsWith(prefix)) ? "bwi-mobile" : null;
}

/**
 * [kyanet patch] Returns a login URI for display in full, or `null` when it must not be shown:
 * a desktop app pairing URI (its data must never be shown, as upstream does). A user name and
 * password embedded in the URI (`https://user:pass@host/`) are removed, so they aren't exposed on
 * screen.
 */
export function kyanetDisplayableUri(uri: string | null | undefined): string | null {
  if (uri == null || uri.trim() === "" || isDesktopAppUri(uri)) {
    return null;
  }
  const trimmed = uri.trim();
  const credentials = /^([a-z][a-z0-9+.-]*:\/\/)[^/?#@]*@/i.exec(trimmed);
  return credentials == null ? trimmed : credentials[1] + trimmed.slice(credentials[0].length);
}
