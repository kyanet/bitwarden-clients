jest.mock("electron", () => ({ ipcMain: { handle: jest.fn() } }));
jest.mock("electron-log", () => ({
  __esModule: true,
  default: { info: jest.fn(), debug: jest.fn(), warn: jest.fn() },
}));

import log from "electron-log";

import {
  decodeImageDataUri,
  IconRegistrar,
  IconRegistration,
  isPublicHostname,
  parseIconsUrl,
  parseRegistration,
} from "./kyanet-icon-register.main";

const ICONS_URL = "https://icons.example";
const KEY = "test-key-0123456789abcdef";
const ICON = "data:image/png;base64,AQID";
const FOUND_AT = "https://www.example.com/favicon.ico";
const DISCOVERY = { service: "kyanet/bitwarden-icon-server", version: 1 };

/** A server's answer; jsdom has no Response. */
const answer = (body: unknown, status = 200) => ({
  ok: status === 200,
  status,
  json: async () => (typeof body === "string" ? JSON.parse(body) : body),
});

const icon = (over: Partial<IconRegistration> = {}): IconRegistration => ({
  iconsUrl: ICONS_URL,
  hostname: "login.example.com",
  image: ICON,
  custom: false,
  foundAt: FOUND_AT,
  key: null,
  ...over,
});

describe("kyanet icon registration", () => {
  it("accepts a host in a local network only with an icon chosen by the user", () => {
    for (const hostname of ["10.1.1.2", "nas.local"]) {
      expect(parseRegistration(icon({ hostname }))).toBeNull();
      expect(parseRegistration(icon({ hostname, custom: true }))?.hostname).toBe(hostname);
    }
    for (const hostname of ["nas", "../x", "a/b.local", "10.1.1.2:8080", "[::1]", undefined]) {
      expect(parseRegistration({ ...icon({ custom: true }), hostname })).toBeNull();
    }
  });

  it.each([
    ["https://icons.example/", ICONS_URL],
    ["https://vault.example/icons", "https://vault.example/icons"],
    ["http://icons.example", null],
    ["https://user:pass@icons.example", null],
    ["https://icons.bitwarden.net", null],
    ["https://icons.bitwarden.eu", null],
    ["https://notbitwarden.net", "https://notbitwarden.net"],
    [undefined, null],
  ])("parseIconsUrl(%p) is %p", (url, expected) => {
    expect(parseIconsUrl(url)).toBe(expected);
  });

  it("checks what the renderer sends", () => {
    expect(parseRegistration(icon({ key: KEY }))).toEqual(icon({ key: KEY }));
    expect(parseRegistration(icon({ key: "a\nb" }))?.key).toBeNull();
    expect(parseRegistration(icon({ foundAt: "file:///etc/passwd" }))?.foundAt).toBeNull();
    expect(
      parseRegistration(icon({ foundAt: "https://a.example:8443/x.ico" }))?.foundAt,
    ).toBeNull();
    for (const bad of [null, "x", icon({ hostname: "nas.local" }), icon({ iconsUrl: "x" })]) {
      expect(parseRegistration(bad)).toBeNull();
    }
  });

  it.each([
    ["login.example.com", true],
    ["example.co.jp", true],
    ["192.168.1.10", false],
    ["nas", false],
    ["nas.local", false],
    ["router.home.arpa", false],
    ["example.com/path", false],
    ["Example.com", false],
    [undefined, false],
  ])("isPublicHostname(%p) is %p", (hostname, expected) => {
    expect(isPublicHostname(hostname)).toBe(expected);
  });

  it("decodes only small base64 images", () => {
    expect(decodeImageDataUri(ICON)).toEqual(new Uint8Array([1, 2, 3]));
    expect(decodeImageDataUri("data:image/svg+xml,<svg/>")).toBeNull();
    expect(decodeImageDataUri("data:text/html;base64,AQID")).toBeNull();
    expect(decodeImageDataUri("data:image/png;base64,")).toBeNull();
    const large = Buffer.alloc(513 * 1024).toString("base64");
    expect(decodeImageDataUri("data:image/png;base64," + large)).toBeNull();
  });

  describe("IconRegistrar", () => {
    const originalFetch = globalThis.fetch;
    let discovery: jest.Mock;
    let put: jest.Mock;
    let loadImage: jest.Mock;
    let registrar: IconRegistrar;

    beforeEach(() => {
      jest.clearAllMocks();
      discovery = jest.fn().mockImplementation(async () => answer(DISCOVERY));
      put = jest.fn().mockResolvedValue({ status: 201 });
      globalThis.fetch = jest.fn((url: string, options: RequestInit) =>
        options.method === "PUT" ? put(url, options) : discovery(url, options),
      ) as unknown as typeof fetch;
      loadImage = jest.fn().mockResolvedValue(ICON);
      registrar = new IconRegistrar(loadImage);
    });

    afterEach(() => {
      jest.useRealTimers();
      globalThis.fetch = originalFetch;
    });

    it("asks the server once, following no redirect", async () => {
      expect(await registrar.supports(ICONS_URL)).toBe(true);
      expect(await registrar.supports(ICONS_URL + "/")).toBe(true);
      expect(discovery).toHaveBeenCalledTimes(1);
      const [url, options] = discovery.mock.calls[0];
      expect(url).toBe("https://icons.example/.well-known/bitwarden-icon-server");
      expect(options.redirect).toBe("error");
    });

    it("never contacts the official server", async () => {
      expect(await registrar.supports("https://icons.bitwarden.net")).toBe(false);
      await registrar.register(icon({ iconsUrl: "https://icons.bitwarden.net", key: KEY }));
      expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it.each([
      ["another service", answer({ service: "other", version: 1 })],
      ["another version", answer({ ...DISCOVERY, version: 2 })],
      ["a web page", answer("<html></html>")],
      ["null", answer(null)],
      ["an error", answer(DISCOVERY, 404)],
    ])("sends nothing to a server that answers with %s", async (_, response) => {
      discovery.mockResolvedValue(response);
      await registrar.register(icon({ key: KEY }));
      expect(await registrar.supports(ICONS_URL)).toBe(false);
      expect(discovery).toHaveBeenCalledTimes(1);
      expect(put).not.toHaveBeenCalled();
    });

    it("asks again later when the server can't be reached", async () => {
      jest.useFakeTimers();
      discovery.mockRejectedValueOnce(new TypeError("fetch failed"));
      expect(await registrar.supports(ICONS_URL)).toBe(false);
      expect(await registrar.supports(ICONS_URL)).toBe(false);
      jest.advanceTimersByTime(5 * 60_000);
      expect(await registrar.supports(ICONS_URL)).toBe(true);
      expect(discovery).toHaveBeenCalledTimes(2);
    });

    it("sends only the favicon's address without a key", async () => {
      await registrar.register(icon());
      const [url, options] = put.mock.calls[0];
      expect(url).toBe("https://icons.example/_register/login.example.com");
      expect(options).toMatchObject({
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ icon: FOUND_AT }),
        redirect: "error",
      });
    });

    it("sends the image with a key", async () => {
      await registrar.register(icon({ key: KEY }));
      await registrar.register(
        icon({ key: KEY, custom: true, foundAt: null, image: "https://cdn.example/icon.png" }),
      );
      expect(put.mock.calls.map(([url]) => url)).toEqual([
        "https://icons.example/_register/login.example.com?kind=auto",
        "https://icons.example/_register/login.example.com?kind=custom",
      ]);
      expect(loadImage.mock.calls).toEqual([["https://cdn.example/icon.png"]]);
      for (const [, options] of put.mock.calls) {
        expect(options).toMatchObject({
          headers: { authorization: `Bearer ${KEY}` },
          body: new Uint8Array([1, 2, 3]),
          redirect: "error",
        });
      }
    });

    it("sends the icon field's image once there is a key, and not before", async () => {
      await registrar.register(icon({ custom: true }));
      expect(put).not.toHaveBeenCalled();
      await registrar.register(icon({ custom: true, key: KEY }));
      expect(put).toHaveBeenCalledTimes(1);
    });

    it("sends the icon field's image for a host in a local network only with a key", async () => {
      await registrar.register(icon({ hostname: "10.1.1.2", custom: true }));
      await registrar.register(icon({ hostname: "10.1.1.2", key: KEY }));
      expect(put).not.toHaveBeenCalled();
      await registrar.register(icon({ hostname: "10.1.1.2", custom: true, key: KEY }));
      expect(put.mock.calls[0][0]).toBe("https://icons.example/_register/10.1.1.2?kind=custom");
    });

    it("sends each icon once, and nothing that isn't an image", async () => {
      await registrar.register(icon({ key: KEY }));
      await registrar.register(icon({ key: KEY }));
      loadImage.mockResolvedValue(null);
      await registrar.register(
        icon({ hostname: "b.example.com", key: KEY, image: "https://b.example.com/favicon.ico" }),
      );
      expect(put).toHaveBeenCalledTimes(1);
    });

    it("falls back to the favicon's address when the key is refused, and tries it later", async () => {
      jest.useFakeTimers();
      put.mockResolvedValueOnce({ status: 401 });
      await registrar.register(icon({ key: KEY }));
      await registrar.register(icon({ hostname: "b.example.com", key: KEY }));
      await registrar.register(icon({ key: KEY, custom: true }));
      const sentKeys = () => put.mock.calls.map(([, o]) => o.headers.authorization != null);
      expect(sentKeys()).toEqual([true, false, false]);

      jest.advanceTimersByTime(5 * 60_000);
      await registrar.register(icon({ key: KEY, custom: true }));
      expect(sentKeys()).toEqual([true, false, false, true]);
    });

    it.each([500, 503, 429, "network"])(
      "tries again up to three times after %p",
      async (failure) => {
        if (failure === "network") {
          put.mockRejectedValue(new TypeError("fetch failed"));
        } else {
          put.mockResolvedValue({ status: failure });
        }
        for (let i = 0; i < 5; i++) {
          await registrar.register(icon());
        }
        expect(put).toHaveBeenCalledTimes(3);
      },
    );

    it("never logs the hostname or the key", async () => {
      put.mockRejectedValueOnce(new TypeError("https://login.example.com failed"));
      await registrar.register(icon({ key: KEY }));
      put.mockResolvedValue({ status: 401 });
      await registrar.register(icon({ key: KEY, hostname: "other.example.com" }));
      const logged = JSON.stringify([
        ...(log.debug as jest.Mock).mock.calls,
        ...(log.warn as jest.Mock).mock.calls,
      ]);
      expect(logged).toContain("refused");
      expect(logged).not.toContain("example.com");
      expect(logged).not.toContain(KEY);
    });
  });
});
