import { CipherType } from "../enums/cipher-type";
import { FieldType } from "../enums/field-type.enum";
import { CipherView } from "../models/view/cipher.view";
import { FieldView } from "../models/view/field.view";
import { LoginUriView } from "../models/view/login-uri.view";
import { LoginView } from "../models/view/login.view";

import { buildCipherIcon } from "./build-cipher-icon";
import { getCustomIconImage } from "./kyanet-custom-icon";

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
