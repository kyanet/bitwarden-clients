import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { kyanetDisplayableUri } from "@bitwarden/common/vault/icon/kyanet-custom-icon";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";

import { kyanetIsActiveCipher } from "./kyanet-active-cipher";

/**
 * [kyanet patch] Extra columns for the vault items table: the website (the first URI in full),
 * when the item was last updated, and when it was created. Each is sortable and can be hidden
 * from "Customize your view".
 */
export const KYANET_VAULT_COLUMNS = [
  "kyanetWebsite",
  "kyanetUpdated",
  "kyanetCreated",
  "kyanetDeleted",
] as const;

type DateValue = Date | string | null | undefined;

/**
 * The first URI of a login, in full, or `undefined`. A desktop app pairing URI is never shown, and
 * a user name and password embedded in a URI are left out.
 */
export function kyanetWebsite(cipher: CipherViewLike): string | undefined {
  return kyanetDisplayableUri(CipherViewLikeUtils.uri(cipher)) ?? undefined;
}

/** When the item was last updated, or `undefined` when unknown. */
export function kyanetRevisionDate(cipher: CipherViewLike): Date | undefined {
  return toDate((cipher as { revisionDate?: DateValue }).revisionDate);
}

/** When the item was created, or `undefined` when unknown. */
export function kyanetCreationDate(cipher: CipherViewLike): Date | undefined {
  return toDate((cipher as { creationDate?: DateValue }).creationDate);
}

/** When the item was moved to the trash, or `undefined` when it isn't in the trash. */
export function kyanetDeletionDate(cipher: CipherViewLike): Date | undefined {
  return toDate((cipher as { deletedDate?: DateValue }).deletedDate);
}

/** Whether any of the rows is in the trash: the Deleted column shows only then. */
export function kyanetAnyDeleted(ciphers: readonly CipherViewLike[] | null | undefined): boolean {
  return (ciphers ?? []).some((cipher) => kyanetDeletionDate(cipher) != null);
}

function toDate(value: DateValue): Date | undefined {
  if (value == null || value === "") {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Formats a date for a table cell in the user's locale, e.g. `2026/12/21 23:12`. */
export function formatKyanetDate(date: Date | undefined, locale?: string): string {
  if (date == null) {
    return "";
  }
  return date.toLocaleString(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Compares two values, placing missing ones after present ones, so they land last ascending and
 * first descending (the table negates the result for a descending sort). Equal values return 0, so
 * the table's default order decides.
 */
function compareMissingLast<T>(
  a: T | undefined,
  b: T | undefined,
  compare: (x: T, y: T) => number,
) {
  if (a == null && b == null) {
    return 0;
  }
  if (a == null) {
    return 1;
  }
  if (b == null) {
    return -1;
  }
  return compare(a, b);
}

/** The key the Website column sorts by: see {@link kyanetWebsiteSortKey}. */
export interface KyanetWebsiteSortKey {
  /** Host labels from the top-level domain down, or an app ID's labels as written. */
  labels: string[];
  /** The whole URI, to order URIs on the same host. */
  uri: string;
}

const APP_URI = /^(androidapp|iosapp):\/\//;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * The key the Website column sorts by: the hostname's labels from the top-level domain down
 * (`direct.example.co.jp` → `jp`, `co`, `example`, `direct`), so that sites sort by top-level
 * domain (all `go.jp` together), a site's subdomains sort right after it, then by the whole URI.
 * An Android or iOS app ID is already written from the top-level domain down
 * (`jp.co.example.app`), so its labels are used as they are, and it sorts among its company's
 * sites. IPv4 addresses sort after every domain, in numeric order.
 */
export function kyanetWebsiteSortKey(cipher: CipherViewLike): KyanetWebsiteSortKey | undefined {
  const uri = kyanetWebsite(cipher)?.trim().toLowerCase();
  if (!uri) {
    return undefined;
  }
  const app = APP_URI.exec(uri);
  if (app != null) {
    return { labels: uri.slice(app[0].length).split(/[/?#]/)[0].split("."), uri };
  }
  const hostname = Utils.getHostname(uri) ?? uri;
  if (IPV4.test(hostname)) {
    return {
      labels: ["\uffff", ...hostname.split(".").map((octet) => octet.padStart(3, "0"))],
      uri,
    };
  }
  return { labels: hostname.split(".").reverse(), uri };
}

/** Compares label by label; a host sorts before its own subdomains. */
function compareKeys(a: KyanetWebsiteSortKey, b: KyanetWebsiteSortKey): number {
  for (let i = 0; i < Math.min(a.labels.length, b.labels.length); i++) {
    const result = a.labels[i].localeCompare(b.labels[i]);
    if (result !== 0) {
      return result;
    }
  }
  return a.labels.length - b.labels.length || a.uri.localeCompare(b.uri);
}

export const sortByKyanetWebsite = (a: CipherViewLike, b: CipherViewLike): number =>
  compareMissingLast(kyanetWebsiteSortKey(a), kyanetWebsiteSortKey(b), compareKeys);

export const sortByKyanetRevisionDate = (a: CipherViewLike, b: CipherViewLike): number =>
  compareMissingLast(
    kyanetRevisionDate(a),
    kyanetRevisionDate(b),
    (x, y) => x.getTime() - y.getTime(),
  );

export const sortByKyanetCreationDate = (a: CipherViewLike, b: CipherViewLike): number =>
  compareMissingLast(
    kyanetCreationDate(a),
    kyanetCreationDate(b),
    (x, y) => x.getTime() - y.getTime(),
  );

export const sortByKyanetDeletionDate = (a: CipherViewLike, b: CipherViewLike): number =>
  compareMissingLast(
    kyanetDeletionDate(a),
    kyanetDeletionDate(b),
    (x, y) => x.getTime() - y.getTime(),
  );

/** The helpers the table template uses, with headers translated for the user's language. */
export function kyanetVaultColumns(i18nService: I18nService) {
  const isJapanese = i18nService.translationLocale?.startsWith("ja") ?? false;
  const label = (key: string, english: string, japanese: string) =>
    i18nService.t(key) || (isJapanese ? japanese : english);
  return {
    labels: {
      website: label("website", "Website", "ウェブサイト"),
      updated: label("dateUpdated", "Updated", "更新日"),
      created: label("dateCreated", "Created", "作成日"),
      deleted: label("dateDeleted", "Deleted", "削除日"),
    },
    website: kyanetWebsite,
    updated: (cipher: CipherViewLike) =>
      formatKyanetDate(kyanetRevisionDate(cipher), i18nService.translationLocale),
    created: (cipher: CipherViewLike) =>
      formatKyanetDate(kyanetCreationDate(cipher), i18nService.translationLocale),
    sortByWebsite: sortByKyanetWebsite,
    sortByUpdated: sortByKyanetRevisionDate,
    deleted: (cipher: CipherViewLike) =>
      formatKyanetDate(kyanetDeletionDate(cipher), i18nService.translationLocale),
    anyDeleted: kyanetAnyDeleted,
    sortByCreated: sortByKyanetCreationDate,
    sortByDeleted: sortByKyanetDeletionDate,
    /** Whether the row is the item open in the side panel, to highlight it. */
    isActive: kyanetIsActiveCipher,
  };
}
