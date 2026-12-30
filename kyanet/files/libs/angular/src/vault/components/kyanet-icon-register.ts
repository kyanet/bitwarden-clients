import { inject } from "@angular/core";
import { catchError, firstValueFrom, of, switchMap, timeout } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { getCustomIconImage } from "@bitwarden/common/vault/icon/kyanet-custom-icon";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";

import { getFoundIconUrl } from "./kyanet-favicon-fallback";

/** [kyanet patch] An icon shown for a login that its entry on the icons server did not give. */
export interface ShownIcon {
  /** The image: a `data:` URI or an http(s) URL. */
  image: string;
  /** Whether it is the one set by the login's "icon" custom field. */
  custom: boolean;
  /** Where the favicon fallbacks found it. */
  foundAt: string | null;
}

/** [kyanet patch] The desktop app's bridge to register icons from its main process. */
interface KyanetRegisterBridge {
  supportsRegistration?(iconsUrl: string): Promise<boolean>;
  register?(
    request: ShownIcon & { iconsUrl: string; hostname: string; key: string | null },
  ): Promise<void>;
}

/** The icons server ignores shorter keys. Only what fits in a header is accepted. */
const KEY_PATTERN = /^[\x21-\x7e]{20,}$/;
const VAULT_TIMEOUT_MS = 10_000;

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

function isSameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return false;
  }
}

/**
 * [kyanet patch] Returns the icon an image shows for a login, or `null` when it is the icons
 * server's own entry for the login's hostname, which there is no point in registering.
 */
export function getShownIcon(
  image: HTMLImageElement,
  cipher: CipherViewLike,
  iconsUrl: string,
): ShownIcon | null {
  const customImage = getCustomIconImage(cipher, iconsUrl);
  if (customImage != null && isSameUrl(image.src, customImage)) {
    const ownEntry = `${iconsUrl}/${getIconHostname(cipher)}/icon.png`;
    return isSameUrl(customImage, ownEntry)
      ? null
      : { image: image.src, custom: true, foundAt: null };
  }
  const foundAt = getFoundIconUrl(image, cipher);
  if (foundAt == null) {
    return null;
  }
  const custom = foundAt === customImage;
  // An icon found through another of the login's URIs may be of another site. Registered, it would
  // show up on every login for this hostname, on every device.
  const isSameSite = Utils.getDomain(foundAt) === Utils.getDomain(getIconHostname(cipher));
  return custom || isSameSite ? { image: image.src, custom, foundAt } : null;
}

/**
 * [kyanet patch] Returns the key that lets the app register any image on the icons server: the
 * password of the vault's login whose website is that server. Items that the user may not read
 * freely are left out, and the user's own items come before an organization's.
 */
export function findRegistrationKey(ciphers: CipherView[], iconsUrl: string): string | null {
  const host = Utils.getHost(iconsUrl);
  const isForServer = (uri: string | null | undefined) =>
    uri != null && !/^http:/i.test(uri.trim()) && Utils.getHost(uri.trim()) === host;
  const items = ciphers.filter(
    (cipher) =>
      host != null &&
      cipher.type === CipherType.Login &&
      !cipher.isDeleted &&
      cipher.archivedDate == null &&
      cipher.reprompt === CipherRepromptType.None &&
      cipher.viewPassword &&
      KEY_PATTERN.test(cipher.login?.password ?? "") &&
      cipher.login.uris?.some(({ uri }) => isForServer(uri)),
  );
  const item = items.find((cipher) => !cipher.organizationId) ?? items[0];
  return item?.login.password ?? null;
}

/**
 * [kyanet patch] Whether the icons server has a host of its own, apart from the Bitwarden server.
 * A self-hosted server's icons are by default on the same host as its web vault, where the vault's
 * login for that host may well hold the master password, which must never be sent as a key. Ports
 * are ignored, since they don't make it another machine.
 */
export function isSeparateIconsServer(
  environment: Pick<Environment, "getIconsUrl" | "getWebVaultUrl" | "getApiUrl" | "getIdentityUrl">,
): boolean {
  const hostname = Utils.getHostname(environment.getIconsUrl());
  return (
    !!hostname &&
    ![environment.getWebVaultUrl(), environment.getApiUrl(), environment.getIdentityUrl()].some(
      (url) => Utils.getHostname(url) === hostname,
    )
  );
}

/**
 * [kyanet patch] Creates the handler of icon images' load events. When the image shown did not
 * come from the icons server's entry for the login's own hostname, the handler passes it to the
 * main process, which registers it on the icons server. That is an image found by the favicon
 * fallbacks, or one set by the "icon" custom field.
 *
 * Nothing is registered, and the vault is not searched for a key, unless the main process confirms
 * that the icons server is a kyanet/bitwarden-icon-server. Must be called in an injection context.
 */
export function createIconRegistration(): (
  event: Event | null | undefined,
  cipher: CipherViewLike,
) => void {
  const environmentService = inject(EnvironmentService);
  // Optional, so that upstream's tests of the icon component need no change.
  const cipherService = inject(CipherService, { optional: true });
  const accountService = inject(AccountService, { optional: true });

  const findKey = async (iconsUrl: string): Promise<string | null> => {
    if (cipherService == null || accountService == null) {
      return null;
    }
    const ciphers = await firstValueFrom(
      accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => cipherService.cipherViews$(userId)),
        timeout({ first: VAULT_TIMEOUT_MS }),
        catchError(() => of([] as CipherView[])),
      ),
    );
    return findRegistrationKey(ciphers ?? [], iconsUrl);
  };

  const register = async (
    bridge: KyanetRegisterBridge,
    image: HTMLImageElement,
    cipher: CipherViewLike,
  ): Promise<void> => {
    const hostname = getIconHostname(cipher);
    if (hostname == null) {
      return;
    }
    const source = image.src;
    const environment = await firstValueFrom(environmentService.environment$);
    const iconsUrl = environment.getIconsUrl();
    // The image element is reused for other logins, so it may have changed meanwhile.
    const icon = image.src === source ? getShownIcon(image, cipher, iconsUrl) : null;
    if (icon != null && (await bridge.supportsRegistration?.(iconsUrl))) {
      const key = isSeparateIconsServer(environment) ? await findKey(iconsUrl) : null;
      await bridge.register?.({ ...icon, iconsUrl, hostname, key });
    }
  };

  return (event, cipher) => {
    const bridge = (globalThis as { kyanetIcons?: KyanetRegisterBridge }).kyanetIcons;
    const image = event?.target;
    if (bridge?.register != null && image instanceof HTMLImageElement) {
      // Registering must never affect the icon shown.
      register(bridge, image, cipher).catch(() => {});
    }
  };
}
