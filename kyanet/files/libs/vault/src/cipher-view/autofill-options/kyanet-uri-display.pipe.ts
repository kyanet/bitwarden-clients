import { inject, Pipe, PipeTransform } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";

/** [kyanet patch] Prefix of a desktop app pairing URI, whose data must never be shown. */
const DESKTOP_APP_URI_PREFIX = "desktopapp://";

/**
 * [kyanet patch] Shows a login URI in full in view mode, so that URIs on the same host that differ
 * only by path (e.g. `/login` and `/register`) can be told apart without opening edit mode.
 * A desktop app pairing URI keeps the upstream host-only display.
 */
@Pipe({ name: "kyanetDisplayUri" })
export class KyanetDisplayUriPipe implements PipeTransform {
  transform(login: LoginUriView | null | undefined): string | undefined {
    if (login?.uri == null || login.uri.toLowerCase().startsWith(DESKTOP_APP_URI_PREFIX)) {
      return login?.hostOrUri;
    }
    return login.uri;
  }
}

/**
 * [kyanet patch] Labels a login URI in view mode: "Android app" or "iOS app" for a mobile app URI,
 * and the usual "Website" for any other URI.
 */
@Pipe({ name: "kyanetUriLabel" })
export class KyanetUriLabelPipe implements PipeTransform {
  private readonly i18nService = inject(I18nService);

  transform(login: LoginUriView | null | undefined): string {
    const uri = login?.uri?.toLowerCase() ?? "";
    const isJapanese = this.i18nService.translationLocale?.startsWith("ja") ?? false;
    if (uri.startsWith("androidapp://")) {
      return isJapanese ? "Android アプリ" : "Android app";
    }
    if (uri.startsWith("iosapp://")) {
      return isJapanese ? "iOS アプリ" : "iOS app";
    }
    return this.i18nService.t("website");
  }
}
