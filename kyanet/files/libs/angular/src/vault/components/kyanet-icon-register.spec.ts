import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { FieldType } from "@bitwarden/common/vault/enums/field-type.enum";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import { getIconCandidates } from "./kyanet-favicon-fallback";
import {
  createIconRegistration,
  findRegistrationKey,
  getIconHostname,
  getShownIcon,
  isSeparateIconsServer,
} from "./kyanet-icon-register";

const ICONS_URL = "https://icons.example";
const KEY = "test-key-0123456789abcdef";
const DATA_URI = "data:image/png;base64,AQID";

const environment = (icons: string, vault = "https://vault.example", api = `${vault}/api`) => ({
  getIconsUrl: () => icons,
  getWebVaultUrl: () => vault,
  getApiUrl: () => api,
  getIdentityUrl: () => `${vault}/identity`,
});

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
    ["http://10.1.1.2:8080/", "10.1.1.2"],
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

/** An image as the favicon fallbacks leave it. */
function shown(src: string, cipher?: CipherView, foundAt?: string): HTMLImageElement {
  const image = document.createElement("img");
  image.src = src;
  if (cipher != null) {
    image.dataset.kyanetFallbackKey = getIconCandidates(cipher).join(" ");
    image.dataset.kyanetFoundAt = foundAt;
  }
  return image;
}

describe("getShownIcon (kyanet patch)", () => {
  const FOUND_AT = "https://a.example.com/favicon.ico";

  it("is the image found by the fallbacks, with its address", () => {
    const cipher = createLogin("https://a.example.com/");
    expect(getShownIcon(shown(DATA_URI, cipher, FOUND_AT), cipher, ICONS_URL)).toEqual({
      image: DATA_URI,
      custom: false,
      foundAt: FOUND_AT,
    });
  });

  it.each(["https://cdn.example/icon.png", DATA_URI])(
    "is custom for the icon field's %p",
    (icon) => {
      const cipher = createLogin("https://a.example.com/", icon);
      expect(getShownIcon(shown(icon), cipher, ICONS_URL)).toMatchObject({
        image: icon,
        custom: true,
      });
    },
  );

  it("is custom for another site's icon set by the icon field", () => {
    const cipher = createLogin("https://a.example.com/", "b.example.com");
    const image = `${ICONS_URL}/b.example.com/icon.png`;
    expect(getShownIcon(shown(image), cipher, ICONS_URL)).toMatchObject({ image, custom: true });
  });

  it("is custom when the icon field's URL was loaded through the main process", () => {
    const icon = "https://cdn.example/icon.png";
    const cipher = createLogin("https://a.example.com/", icon);
    expect(getShownIcon(shown(DATA_URI, cipher, icon), cipher, ICONS_URL)?.custom).toBe(true);
    expect(getShownIcon(shown(DATA_URI, cipher, FOUND_AT), cipher, ICONS_URL)?.custom).toBe(false);
  });

  it("is nothing for an icon found on another site through a later URI", () => {
    const cipher = createLogin("https://a.example.com/");
    cipher.login.uris.push(
      Object.assign(new LoginUriView(), { uri: "https://other.example.org/" }),
      Object.assign(new LoginUriView(), { uri: "https://b.example.com/" }),
    );
    const at = (foundAt: string) =>
      getShownIcon(shown(DATA_URI, cipher, foundAt), cipher, ICONS_URL)?.foundAt;
    expect(at("https://other.example.org/favicon.ico")).toBeUndefined();
    expect(at("https://b.example.com/favicon.ico")).toBe("https://b.example.com/favicon.ico");
  });

  it("is nothing for the icons server's own entry", () => {
    const entry = `${ICONS_URL}/a.example.com/icon.png`;
    const uri = "https://a.example.com/";
    expect(getShownIcon(shown(entry), createLogin(uri), ICONS_URL)).toBeNull();
    expect(getShownIcon(shown(entry), createLogin(uri, "a.example.com"), ICONS_URL)).toBeNull();
  });

  it("is nothing for an image left from another login", () => {
    const other = createLogin("https://b.example.com/");
    const image = shown(DATA_URI, other, "https://b.example.com/favicon.ico");
    expect(getShownIcon(image, createLogin("https://a.example.com/"), ICONS_URL)).toBeNull();
  });
});

describe("findRegistrationKey (kyanet patch)", () => {
  const keyItem = (over: Partial<CipherView> = {}, uri = ICONS_URL, password = KEY) => {
    const cipher = createLogin(uri);
    cipher.login.password = password;
    return Object.assign(cipher, over);
  };

  it.each([ICONS_URL, `${ICONS_URL}/`, " icons.example "])("finds the item for %p", (uri) => {
    expect(
      findRegistrationKey([createLogin("https://a.example"), keyItem({}, uri)], ICONS_URL),
    ).toBe(KEY);
  });

  it("prefers the user's own item to an organization's", () => {
    const shared = keyItem({ organizationId: "org" }, ICONS_URL, "shared-key-0123456789");
    expect(findRegistrationKey([shared, keyItem()], ICONS_URL)).toBe(KEY);
    expect(findRegistrationKey([shared], ICONS_URL)).toBe("shared-key-0123456789");
  });

  it.each<[string, CipherView]>([
    ["another host", keyItem({}, "https://icons.example.com")],
    ["a parent domain", keyItem({}, "https://example")],
    ["another port", keyItem({}, "https://icons.example:8443")],
    ["an http address", keyItem({}, "http://icons.example")],
    ["a short password", keyItem({}, ICONS_URL, "short")],
    ["a password that is not a key", keyItem({}, ICONS_URL, "a pass phrase with spaces")],
    ["an item in the trash", keyItem({ deletedDate: new Date() })],
    ["an archived item", keyItem({ archivedDate: new Date() })],
    [
      "an item that asks for the master password",
      keyItem({ reprompt: CipherRepromptType.Password }),
    ],
    ["an item whose password is hidden", keyItem({ viewPassword: false })],
  ])("ignores %s", (_, cipher) => {
    expect(findRegistrationKey([cipher], ICONS_URL)).toBeNull();
  });
});

describe("isSeparateIconsServer (kyanet patch)", () => {
  it.each([
    [environment(ICONS_URL), true],
    [environment(ICONS_URL, "https://vault.bitwarden.com"), true],
    [environment("https://vault.example/icons"), false],
    [environment("https://VAULT.example:8443"), false],
    [environment("https://api.example", "https://vault.example", "https://api.example"), false],
    [environment(""), false],
  ])("case %#", (urls, expected) => {
    expect(isSeparateIconsServer(urls)).toBe(expected);
  });
});

describe("createIconRegistration (kyanet patch)", () => {
  const cipher = createLogin("https://a.example.com/x");
  const foundAt = "https://a.example.com/favicon.ico";
  let bridge: { supportsRegistration: jest.Mock; register: jest.Mock };
  let cipherViews$: jest.Mock;

  const load = async (image: HTMLImageElement, login = cipher) => {
    const handler = TestBed.runInInjectionContext(() => createIconRegistration());
    handler({ target: image } as unknown as Event, login);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  const configure = (providers: unknown[], iconsUrl = ICONS_URL, vaultUrl?: string) =>
    TestBed.configureTestingModule({
      providers: [
        {
          provide: EnvironmentService,
          useValue: { environment$: of(environment(iconsUrl, vaultUrl)) },
        },
        ...(providers as []),
      ],
    });

  beforeEach(() => {
    bridge = {
      supportsRegistration: jest.fn().mockResolvedValue(true),
      register: jest.fn().mockResolvedValue(undefined),
    };
    (globalThis as any).kyanetIcons = bridge;
    const keyItem = createLogin(ICONS_URL);
    keyItem.login.password = KEY;
    cipherViews$ = jest.fn().mockReturnValue(of([keyItem]));
  });

  afterEach(() => {
    delete (globalThis as any).kyanetIcons;
  });

  const withVault = (iconsUrl?: string, vaultUrl?: string) =>
    configure(
      [
        { provide: CipherService, useValue: { cipherViews$ } },
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user" }) } },
      ],
      iconsUrl,
      vaultUrl,
    );

  it("passes on the icon and the vault's key", async () => {
    withVault();
    await load(shown(DATA_URI, cipher, foundAt));
    expect(bridge.supportsRegistration).toHaveBeenCalledWith(ICONS_URL);
    expect(cipherViews$).toHaveBeenCalledWith("user");
    expect(bridge.register).toHaveBeenCalledWith({
      iconsUrl: ICONS_URL,
      hostname: "a.example.com",
      image: DATA_URI,
      custom: false,
      foundAt,
      key: KEY,
    });
  });

  it("passes on the icon without a key when the vault can't be read", async () => {
    configure([]);
    await load(shown(DATA_URI, cipher, foundAt));
    expect(bridge.register).toHaveBeenCalledWith(expect.objectContaining({ key: null }));
  });

  it("never takes a password from the vault for a server on the vault's own host", async () => {
    const vaultUrl = "https://vault.example";
    const vaultLogin = createLogin(vaultUrl);
    vaultLogin.login.password = "a-long-master-password-123";
    cipherViews$.mockReturnValue(of([vaultLogin]));
    withVault(`${vaultUrl}/icons`, vaultUrl);
    await load(shown(DATA_URI, cipher, foundAt));
    expect(cipherViews$).not.toHaveBeenCalled();
    expect(bridge.register).toHaveBeenCalledWith(expect.objectContaining({ key: null }));
  });

  it("neither registers nor reads the vault when the server does not accept icons", async () => {
    withVault();
    bridge.supportsRegistration.mockResolvedValue(false);
    await load(shown(DATA_URI, cipher, foundAt));
    expect(cipherViews$).not.toHaveBeenCalled();
    expect(bridge.register).not.toHaveBeenCalled();
  });

  it("does not even ask the server about its own entry or an app", async () => {
    withVault();
    await load(shown(`${ICONS_URL}/a.example.com/icon.png`));
    const app = createLogin("androidapp://com.example");
    await load(shown(DATA_URI, app, "https://example.com/favicon.ico"), app);
    expect(bridge.supportsRegistration).not.toHaveBeenCalled();
  });

  it("does nothing outside the desktop app, and ignores failures", async () => {
    withVault();
    bridge.register.mockRejectedValue(new Error("no handler"));
    await load(shown(DATA_URI, cipher, foundAt));
    expect(bridge.register).toHaveBeenCalledTimes(1);
    delete (globalThis as any).kyanetIcons;
    await load(shown(DATA_URI, cipher, foundAt));
  });
});
