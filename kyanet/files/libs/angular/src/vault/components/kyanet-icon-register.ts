import { Utils } from "@bitwarden/common/platform/misc/utils";
import { hasCustomIcon } from "@bitwarden/common/vault/icon/kyanet-custom-icon";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";

/** [kyanet patch] The desktop app's bridge to register icons from its main process. */
interface KyanetRegisterBridge {
  register?(hostname: string, source: string): Promise<void>;
}

/**
 * [kyanet patch] Returns the hostname that unpatched clients ask the icons server about for a
 * login, or `null` when they don't ask: they do only for a website in the first URI.
 */
export function getIconHostname(cipher: CipherViewLike): string | null {
  const uri = CipherViewLikeUtils.uri(cipher)?.trim();
  if (!uri) {
    return null;
  }
  const isWebsite = uri.includes("://") ? /^https?:\/\//i.test(uri) : uri.includes(".");
  return isWebsite ? Utils.getHostname(uri) || null : null;
}

/**
 * [kyanet patch] Handles an icon image's load event: when the image shown did not come from the
 * icons server's entry for the login's own hostname, passes it to the main process, which registers
 * it on the user's icons server if one is set up. That is an image found by the favicon fallbacks
 * (always a `data:` URI in the desktop app) or one set by the "icon" custom field.
 */
export function registerShownIcon(event: Event | null | undefined, cipher: CipherViewLike): void {
  const bridge = (globalThis as { kyanetIcons?: KyanetRegisterBridge }).kyanetIcons;
  const image = event?.target;
  if (bridge?.register == null || !(image instanceof HTMLImageElement)) {
    return;
  }
  const source = image.src;
  const isOwnImage =
    source.startsWith("data:image/") || (hasCustomIcon(cipher) && /^https?:\/\//i.test(source));
  const hostname = isOwnImage ? getIconHostname(cipher) : null;
  if (hostname != null) {
    // Registering must never affect the icon shown.
    bridge.register(hostname, source).catch(() => {});
  }
}
