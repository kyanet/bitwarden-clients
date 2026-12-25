import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { FieldType } from "@bitwarden/common/vault/enums/field-type.enum";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import { getIconHostname, registerShownIcon } from "./kyanet-icon-register";

function createLogin(uri: string, icon?: string): CipherView {
  const cipher = new CipherView();
  cipher.type = CipherType.Login;
  cipher.login = new LoginView();
  cipher.login.uris = [Object.assign(new LoginUriView(), { uri })];
  if (icon != null) {
    cipher.fields = [
      Object.assign(new FieldView(), { name: "icon", value: icon, type: FieldType.Text }),
    ];
  }
  return cipher;
}

describe("getIconHostname (kyanet patch)", () => {
  it.each([
    ["https://login.example.com/app?x=1", "login.example.com"],
    ["http://nas.example:8080/", "nas.example"],
    ["example.com/login", "example.com"],
    ["androidapp://com.example.app", null],
    ["iosapp://com.example.app", null],
    ["ssh://example.com", null],
    ["nas", null],
    ["", null],
  ])("for %p is %p", (uri, expected) => {
    expect(getIconHostname(createLogin(uri))).toBe(expected);
  });
});

describe("registerShownIcon (kyanet patch)", () => {
  let register: jest.Mock;

  const loaded = (src: string) => {
    const image = document.createElement("img");
    image.src = src;
    return { target: image } as unknown as Event;
  };

  beforeEach(() => {
    register = jest.fn().mockResolvedValue(undefined);
    (globalThis as any).kyanetIcons = { register };
  });

  afterEach(() => {
    delete (globalThis as any).kyanetIcons;
  });

  it("passes on an image found by the fallbacks", () => {
    registerShownIcon(loaded("data:image/png;base64,AQID"), createLogin("https://a.example.com/x"));
    expect(register).toHaveBeenCalledWith("a.example.com", "data:image/png;base64,AQID");
  });

  it("passes on the icon field's image", () => {
    const icon = "https://example.com/app/favicon.ico";
    registerShownIcon(loaded(icon), createLogin("https://a.example.com/", icon));
    expect(register).toHaveBeenCalledWith("a.example.com", icon);
  });

  it("does not pass on an icon that came from the icons server", () => {
    registerShownIcon(
      loaded("https://icons.example/a.example.com/icon.png"),
      createLogin("https://a.example.com/"),
    );
    expect(register).not.toHaveBeenCalled();
  });

  it("does nothing for an app", () => {
    registerShownIcon(
      loaded("data:image/png;base64,AQID"),
      createLogin("androidapp://com.example"),
    );
    expect(register).not.toHaveBeenCalled();
  });

  it("does nothing outside the desktop app", () => {
    delete (globalThis as any).kyanetIcons;
    expect(() =>
      registerShownIcon(loaded("data:image/png;base64,AQID"), createLogin("https://a.example.com")),
    ).not.toThrow();
  });

  it("ignores a failure", async () => {
    register.mockRejectedValue(new Error("no handler"));
    registerShownIcon(loaded("data:image/png;base64,AQID"), createLogin("https://a.example.com"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(register).toHaveBeenCalledTimes(1);
  });
});
