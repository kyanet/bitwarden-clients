import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";

/**
 * [kyanet patch] Extra columns for the vault items table: the website (the first URI in full),
 * when the item was last updated, and when it was created. Each is sortable and can be hidden
 * from "Customize your view".
 */
export const KYANET_VAULT_COLUMNS = ["kyanetWebsite", "kyanetUpdated", "kyanetCreated"] as const;

type DateValue = Date | string | null | undefined;

/** The first URI of a login, in full, or `undefined`. */
export function kyanetWebsite(cipher: CipherViewLike): string | undefined {
  return CipherViewLikeUtils.uri(cipher) || undefined;
}

/** When the item was last updated, or `undefined` when unknown. */
export function kyanetRevisionDate(cipher: CipherViewLike): Date | undefined {
  return toDate((cipher as { revisionDate?: DateValue }).revisionDate);
}

/** When the item was created, or `undefined` when unknown. */
export function kyanetCreationDate(cipher: CipherViewLike): Date | undefined {
  return toDate((cipher as { creationDate?: DateValue }).creationDate);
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

export const sortByKyanetWebsite = (a: CipherViewLike, b: CipherViewLike): number =>
  compareMissingLast(kyanetWebsite(a)?.toLowerCase(), kyanetWebsite(b)?.toLowerCase(), (x, y) =>
    x.localeCompare(y),
  );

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
    },
    website: kyanetWebsite,
    updated: (cipher: CipherViewLike) =>
      formatKyanetDate(kyanetRevisionDate(cipher), i18nService.translationLocale),
    created: (cipher: CipherViewLike) =>
      formatKyanetDate(kyanetCreationDate(cipher), i18nService.translationLocale),
    sortByWebsite: sortByKyanetWebsite,
    sortByUpdated: sortByKyanetRevisionDate,
    sortByCreated: sortByKyanetCreationDate,
  };
}
