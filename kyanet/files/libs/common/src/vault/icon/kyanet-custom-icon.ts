import { Utils } from "../../platform/misc/utils";
import { CipherViewLike, CipherViewLikeUtils } from "../utils/cipher-view-like-utils";

/** [kyanet patch] The name of the custom field that sets a login's icon. */
export const CUSTOM_ICON_FIELD_NAME = "icon";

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
  const value = CipherViewLikeUtils.getFields(cipher)
    ?.find((field) => field.name?.trim().toLowerCase() === CUSTOM_ICON_FIELD_NAME)
    ?.value?.trim();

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
