import { CipherType } from "../enums/cipher-type";
import { FieldType } from "../enums/field-type.enum";
import { CipherView } from "../models/view/cipher.view";
import { FieldView } from "../models/view/field.view";
import { LoginUriView } from "../models/view/login-uri.view";
import { LoginView } from "../models/view/login.view";

import { buildCipherIcon } from "./build-cipher-icon";
import {
  getCustomIconImage,
  guessDomainFromAppId,
  guessDomainFromAppUri,
  kyanetDisplayableUri,
} from "./kyanet-custom-icon";

const iconsServerUrl = "https://icons.example";

function createLogin(uri: string, iconFieldValue?: string, iconFieldName = "icon"): CipherView {
  const cipher = new CipherView();
  cipher.type = CipherType.Login;
  cipher.login = new LoginView();
  const loginUri = new LoginUriView();
  loginUri.uri = uri;
  cipher.login.uris = [loginUri];
  if (iconFieldValue !== undefined) {
    const field = new FieldView();
    field.name = iconFieldName;
    field.value = iconFieldValue;
    field.type = FieldType.Text;
    cipher.fields = [field];
  }
  return cipher;
}

describe("getCustomIconImage (kyanet patch)", () => {
  it("returns null without an icon field", () => {
    expect(
      getCustomIconImage(createLogin("https://biz.example.co.jp/web/id/login"), iconsServerUrl),
    ).toBeNull();
  });

  it("uses an image URL with a path as is", () => {
    const cipher = createLogin(
      "https://biz.example.co.jp/web/id/login",
      "https://biz.example.co.jp/web/favicon.ico",
    );
    expect(getCustomIconImage(cipher, iconsServerUrl)).toBe(
      "https://biz.example.co.jp/web/favicon.ico",
    );
  });

  it("uses a data URI as is", () => {
    const cipher = createLogin("https://example.com", "data:image/png;base64,AAAA");
    expect(getCustomIconImage(cipher, iconsServerUrl)).toBe("data:image/png;base64,AAAA");
  });

  it("fetches the favicon of a hostname from the icons server", () => {
    const cipher = createLogin("https://biz.example.co.jp/web/id/login", "example.co.jp");
    expect(getCustomIconImage(cipher, iconsServerUrl)).toBe(
      "https://icons.example/example.co.jp/icon.png",
    );
  });

  it("fetches the favicon of a site URL without a path from the icons server", () => {
    const cipher = createLogin(
      "https://biz.example.co.jp/web/id/login",
      "https://www.example.co.jp/",
    );
    expect(getCustomIconImage(cipher, iconsServerUrl)).toBe(
      "https://icons.example/www.example.co.jp/icon.png",
    );
  });

  it("matches the field name case-insensitively", () => {
    const cipher = createLogin("https://example.com", "example.org", " Icon ");
    expect(getCustomIconImage(cipher, iconsServerUrl)).toBe(
      "https://icons.example/example.org/icon.png",
    );
  });

  it("ignores an empty icon field", () => {
    expect(getCustomIconImage(createLogin("https://example.com", "  "), iconsServerUrl)).toBeNull();
  });
});

describe("buildCipherIcon with the kyanet patch", () => {
  it("uses the icon field in place of the website's favicon", () => {
    const cipher = createLogin(
      "https://biz.example.co.jp/web/id/login",
      "https://biz.example.co.jp/web/favicon.ico",
    );
    const icon = buildCipherIcon(iconsServerUrl, cipher, true);
    expect(icon.image).toBe("https://biz.example.co.jp/web/favicon.ico");
    expect(icon.imageEnabled).toBe(true);
  });

  it("uses the icon field for a login whose URI is an app", () => {
    const cipher = createLogin("androidapp://com.example.app", "example.com");
    expect(buildCipherIcon(iconsServerUrl, cipher, true).image).toBe(
      "https://icons.example/example.com/icon.png",
    );
  });

  it("keeps the website's favicon without an icon field", () => {
    const cipher = createLogin("https://www.example.com/login");
    expect(buildCipherIcon(iconsServerUrl, cipher, true).image).toBe(
      "https://icons.example/www.example.com/icon.png",
    );
  });

  it("shows no icon image when website icons are turned off", () => {
    const cipher = createLogin("https://example.com", "https://example.com/favicon.ico");
    expect(buildCipherIcon(iconsServerUrl, cipher, false).image).toBeNull();
  });
});

describe("guessing a website from an app ID (kyanet patch)", () => {
  it.each([
    ["jp.co.example.web21sp", "example.co.jp"],
    ["com.example.android.mail", "example.com"],
    ["uk.co.example.app", "example.co.uk"],
    ["jp.example.app", "example.jp"],
    ["io.example", "example.io"],
    ["com.example_app.mobile", null],
    ["example", null],
    ["", null],
  ])("guessDomainFromAppId(%p) is %p", (appId, expected) => {
    expect(guessDomainFromAppId(appId)).toBe(expected);
  });

  it.each([
    ["androidapp://jp.co.example.web21sp", "example.co.jp"],
    ["iosapp://com.example.ios", "example.com"],
    ["AndroidApp://com.example.app", "example.com"],
    ["https://test.androidapp://.example", null],
    ["https://example.com", null],
  ])("guessDomainFromAppUri(%p) is %p", (uri, expected) => {
    expect(guessDomainFromAppUri(uri)).toBe(expected);
  });
});

describe("buildCipherIcon for app URIs with the kyanet patch", () => {
  it("shows the favicon of the website guessed from an Android app", () => {
    expect(
      buildCipherIcon(iconsServerUrl, createLogin("androidapp://jp.co.example.web21sp"), true)
        .image,
    ).toBe("https://icons.example/example.co.jp/icon.png");
  });

  it("shows the favicon of the website guessed from an iOS app", () => {
    expect(
      buildCipherIcon(iconsServerUrl, createLogin("iosapp://com.example.ios"), true).image,
    ).toBe("https://icons.example/example.com/icon.png");
  });

  it("prefers the icon field to the guessed website", () => {
    const cipher = createLogin("androidapp://jp.co.example.web21sp", "example.org");
    expect(buildCipherIcon(iconsServerUrl, cipher, true).image).toBe(
      "https://icons.example/example.org/icon.png",
    );
  });

  it("shows no image for an app when website icons are turned off", () => {
    expect(
      buildCipherIcon(iconsServerUrl, createLogin("androidapp://com.example.app"), false).image,
    ).toBeNull();
  });
});

describe("buildCipherIcon for logins with several URIs (kyanet patch)", () => {
  const imageFor = (...uris: string[]) => {
    const cipher = createLogin(uris[0]);
    cipher.login.uris = uris.map((uri) => Object.assign(new LoginUriView(), { uri }));
    return buildCipherIcon(iconsServerUrl, cipher, true).image;
  };

  it("uses the first website, before a website guessed from an app", () => {
    const expected = `${iconsServerUrl}/login.example.org/icon.png`;
    expect(imageFor("androidapp://com.example.app", "https://login.example.org/x")).toBe(expected);
    expect(imageFor("ssh://a.example", "login.example.org")).toBe(expected);
    expect(imageFor("https://login.example.org", "https://b.example")).toBe(expected);
  });

  it("guesses from any app when there is no website", () => {
    expect(imageFor("ssh://a.example", "androidapp://com.example.app")).toBe(
      `${iconsServerUrl}/example.com/icon.png`,
    );
  });

  it("does not take a regular expression for a website", () => {
    expect(imageFor("androidapp://com.example.app", "^https://.*\\.example\\.org/")).toBe(
      `${iconsServerUrl}/example.com/icon.png`,
    );
  });
});

describe("the default icon for app logins (kyanet patch)", () => {
  it("is a phone for an Android or iOS app, when no image is found", () => {
    expect(buildCipherIcon(iconsServerUrl, createLogin("androidapp://example"), true).icon).toBe(
      "bwi-mobile",
    );
    expect(
      buildCipherIcon(iconsServerUrl, createLogin("iosapp://com.example.ios"), false).icon,
    ).toBe("bwi-mobile");
  });

  it("stays the upstream icon for a website", () => {
    expect(buildCipherIcon(iconsServerUrl, createLogin("https://example.com"), true).icon).toBe(
      "bwi-globe",
    );
  });
});

describe("kyanetDisplayableUri (kyanet patch)", () => {
  it("shows a URI in full", () => {
    expect(kyanetDisplayableUri(" https://example.com/login?x=1 ")).toBe(
      "https://example.com/login?x=1",
    );
  });

  it("removes a user name and password embedded in the URI", () => {
    expect(kyanetDisplayableUri("https://user:secret@example.com/login")).toBe(
      "https://example.com/login",
    );
    expect(kyanetDisplayableUri("ftp://user@example.com/")).toBe("ftp://example.com/");
  });

  it("never shows a desktop app pairing URI", () => {
    expect(kyanetDisplayableUri("desktopapp://autotype?version=1.0.0&data=secret")).toBeNull();
    expect(kyanetDisplayableUri(" desktopapp://autotype?data=secret")).toBeNull();
  });

  it("shows nothing for an empty URI", () => {
    expect(kyanetDisplayableUri("  ")).toBeNull();
    expect(kyanetDisplayableUri(undefined)).toBeNull();
  });
});
