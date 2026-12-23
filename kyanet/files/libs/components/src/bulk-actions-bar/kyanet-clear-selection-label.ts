import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

/**
 * [kyanet patch] The label of the button that clears the selection. In Japanese, upstream's
 * "clear" reads as "erase" and sits next to the delete button, so it looks like it deletes the
 * selected items. The same string labels the filters' clear button, so it is not changed itself.
 */
export function kyanetClearSelectionLabel(i18nService: I18nService): string {
  return i18nService.translationLocale?.startsWith("ja") ? "選択を解除" : i18nService.t("clear");
}
