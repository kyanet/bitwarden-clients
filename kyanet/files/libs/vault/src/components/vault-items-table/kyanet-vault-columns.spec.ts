import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import {
  formatKyanetDate,
  kyanetAnyDeleted,
  kyanetDeletionDate,
  sortByKyanetDeletionDate,
  kyanetCreationDate,
  kyanetRevisionDate,
  kyanetWebsite,
  sortByKyanetCreationDate,
  sortByKyanetRevisionDate,
  sortByKyanetWebsite,
} from "./kyanet-vault-columns";

function login(uri: string | null, revisionDate?: string, creationDate?: string): CipherView {
  const cipher = new CipherView();
  cipher.type = CipherType.Login;
  cipher.login = new LoginView();
  if (uri != null) {
    cipher.login.uris = [Object.assign(new LoginUriView(), { uri })];
  }
  // A new CipherView is dated now; leave the dates out unless the test gives them.
  cipher.revisionDate = (revisionDate ? new Date(revisionDate) : undefined) as Date;
  cipher.creationDate = (creationDate ? new Date(creationDate) : undefined) as Date;
  return cipher;
}

describe("kyanet vault columns", () => {
  it("shows the first URI in full", () => {
    expect(kyanetWebsite(login("https://example.com/register"))).toBe(
      "https://example.com/register",
    );
    expect(kyanetWebsite(login(null))).toBeUndefined();
  });

  it("hides desktop app pairing data and credentials in a URI", () => {
    expect(kyanetWebsite(login("desktopapp://autotype?data=secret"))).toBeUndefined();
    expect(kyanetWebsite(login("https://user:pw@example.com/a"))).toBe("https://example.com/a");
  });

  it("reads dates from a cipher view", () => {
    const cipher = login(null, "2026-12-21T10:00:00Z", "2026-01-02T03:04:05Z");
    expect(kyanetRevisionDate(cipher)?.toISOString()).toBe("2026-12-21T10:00:00.000Z");
    expect(kyanetCreationDate(cipher)?.toISOString()).toBe("2026-01-02T03:04:05.000Z");
  });

  it("reads dates given as strings, as in list views", () => {
    const listView = { revisionDate: "2026-12-21T10:00:00Z", creationDate: "bad" } as any;
    expect(kyanetRevisionDate(listView)?.toISOString()).toBe("2026-12-21T10:00:00.000Z");
    expect(kyanetCreationDate(listView)).toBeUndefined();
  });

  it("formats a date for a cell, and nothing for no date", () => {
    expect(formatKyanetDate(new Date(2026, 11, 21, 23, 12), "ja")).toBe("2026/12/21 23:12");
    expect(formatKyanetDate(undefined)).toBe("");
  });

  it("sorts websites from the top-level domain down, with items without one last", () => {
    const items = [
      login(null),
      login("https://www.zeta.com/"),
      login("https://direct.example.co.jp/login"),
      login("androidapp://jp.co.example.mobile"),
      login("https://biz.example.co.jp/web/id/login"),
      login("https://alpha.com"),
      login("https://example.co.jp/"),
      login("https://jfc.go.jp/"),
      login("https://ipa.go.jp/"),
    ];
    const sorted = [...items].sort(sortByKyanetWebsite).map((c) => kyanetWebsite(c));
    expect(sorted).toEqual([
      "https://alpha.com",
      "https://www.zeta.com/",
      "https://example.co.jp/",
      "https://biz.example.co.jp/web/id/login",
      "https://direct.example.co.jp/login",
      "androidapp://jp.co.example.mobile",
      "https://ipa.go.jp/",
      "https://jfc.go.jp/",
      undefined,
    ]);
  });

  it("sorts URIs on the same host by the whole URI", () => {
    const items = [login("https://example.com/register"), login("https://example.com/login")];
    expect([...items].sort(sortByKyanetWebsite).map((c) => kyanetWebsite(c))).toEqual([
      "https://example.com/login",
      "https://example.com/register",
    ]);
  });

  it("sorts IPv4 addresses after domains, in numeric order", () => {
    const items = [
      login("https://192.168.1.10/"),
      login("https://zeta.com/"),
      login("https://192.168.1.9/"),
    ];
    expect([...items].sort(sortByKyanetWebsite).map((c) => kyanetWebsite(c))).toEqual([
      "https://zeta.com/",
      "https://192.168.1.9/",
      "https://192.168.1.10/",
    ]);
  });

  it("sorts by date, with items without one last", () => {
    const items = [
      login(null, "2026-03-01T00:00:00Z", "2025-03-01T00:00:00Z"),
      login(null),
      login(null, "2026-01-01T00:00:00Z", "2025-05-01T00:00:00Z"),
    ];
    expect(
      [...items].sort(sortByKyanetRevisionDate).map((c) => c.revisionDate?.getMonth()),
    ).toEqual([0, 2, undefined]);
    expect(
      [...items].sort(sortByKyanetCreationDate).map((c) => c.creationDate?.getMonth()),
    ).toEqual([2, 4, undefined]);
  });

  it("reads when an item was moved to the trash", () => {
    const deleted = login(null);
    deleted.deletedDate = new Date("2026-12-20T09:00:00Z");
    expect(kyanetDeletionDate(deleted)?.toISOString()).toBe("2026-12-20T09:00:00.000Z");
    expect(kyanetDeletionDate(login(null))).toBeUndefined();
    expect(kyanetDeletionDate({ deletedDate: "2026-12-19T00:00:00Z" } as any)?.getUTCDate()).toBe(
      19,
    );
  });

  it("shows the Deleted column only for rows in the trash", () => {
    const deleted = login(null);
    deleted.deletedDate = new Date("2026-12-20T09:00:00Z");
    expect(kyanetAnyDeleted([login(null), deleted])).toBe(true);
    expect(kyanetAnyDeleted([login(null)])).toBe(false);
    expect(kyanetAnyDeleted([])).toBe(false);
  });

  it("sorts by when items were moved to the trash", () => {
    const first = login(null);
    first.deletedDate = new Date("2026-12-01T00:00:00Z");
    const second = login(null);
    second.deletedDate = new Date("2026-12-20T00:00:00Z");
    expect([second, first].sort(sortByKyanetDeletionDate)).toEqual([first, second]);
  });
});
