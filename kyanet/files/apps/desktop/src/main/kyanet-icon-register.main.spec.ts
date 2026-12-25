jest.mock("electron", () => ({ app: { getPath: jest.fn() }, ipcMain: { handle: jest.fn() } }));
jest.mock("electron-log", () => ({
  __esModule: true,
  default: { info: jest.fn(), debug: jest.fn(), warn: jest.fn() },
}));

import log from "electron-log";

import {
  decodeImageDataUri,
  IconRegistrar,
  isPublicHostname,
  parseSettings,
} from "./kyanet-icon-register.main";

const SETTINGS = { url: "https://icons.example/api", token: "secret-token" };
const ICON = "data:image/png;base64,AQID";

describe("kyanet icon registration", () => {
  describe("parseSettings", () => {
    it("reads the URL without its trailing slash, and the token", () => {
      expect(parseSettings('{"url":"https://icons.example/api/","token":"secret-token"}')).toEqual(
        SETTINGS,
      );
    });

    it("accepts a byte order mark", () => {
      expect(parseSettings("\uFEFF" + JSON.stringify(SETTINGS))).toEqual(SETTINGS);
    });

    it.each([
      "",
      "null",
      "{}",
      '{"url":"https://icons.example"}',
      '{"url":"https://icons.example","token":""}',
      '{"url":"https://icons.example","token":"a\\nb"}',
      '{"url":"http://icons.example","token":"secret-token"}',
      '{"url":"icons.example","token":"secret-token"}',
    ])("refuses %p", (text) => {
      expect(parseSettings(text)).toBeNull();
    });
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
    let fetchMock: jest.Mock;
    let loadImage: jest.Mock;
    let registrar: IconRegistrar;

    beforeEach(() => {
      jest.clearAllMocks();
      fetchMock = jest.fn().mockResolvedValue({ status: 201 });
      globalThis.fetch = fetchMock;
      loadImage = jest.fn().mockResolvedValue(ICON);
      registrar = new IconRegistrar(SETTINGS, loadImage);
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it("sends only the hostname and the image, and follows no redirect", async () => {
      await registrar.register("login.example.com", ICON);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, options] = fetchMock.mock.calls[0];
      expect(url).toBe("https://icons.example/api/icons/login.example.com");
      expect(options).toMatchObject({
        method: "PUT",
        headers: {
          authorization: "Bearer secret-token",
          "content-type": "application/octet-stream",
        },
        body: new Uint8Array([1, 2, 3]),
        redirect: "error",
      });
      expect(loadImage).not.toHaveBeenCalled();
    });

    it("fetches the image of an icon field's URL first", async () => {
      await registrar.register("login.example.com", "https://example.com/app/favicon.ico");
      expect(loadImage).toHaveBeenCalledWith("https://example.com/app/favicon.ico");
      expect(fetchMock.mock.calls[0][1].body).toEqual(new Uint8Array([1, 2, 3]));
    });

    it("sends each hostname once", async () => {
      await registrar.register("login.example.com", ICON);
      await registrar.register("login.example.com", "data:image/png;base64,BAUG");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("sends nothing for a private hostname or something that isn't an image", async () => {
      await registrar.register("nas.local", ICON);
      await registrar.register("a.example.com", "file:///etc/passwd");
      loadImage.mockResolvedValue(null);
      await registrar.register("b.example.com", "https://b.example.com/favicon.ico");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("goes on after a network error", async () => {
      fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
      await registrar.register("a.example.com", ICON);
      await registrar.register("b.example.com", ICON);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("stops once the server refuses the token, including what is already queued", async () => {
      fetchMock.mockResolvedValue({ status: 401 });
      void registrar.register("a.example.com", ICON);
      await registrar.register("b.example.com", ICON);
      await registrar.register("c.example.com", ICON);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("never logs the hostname or the token", async () => {
      fetchMock.mockRejectedValueOnce(new TypeError("https://login.example.com failed"));
      await registrar.register("login.example.com", ICON);
      fetchMock.mockResolvedValue({ status: 401 });
      await registrar.register("other.example.com", ICON);
      const logged = JSON.stringify([
        ...(log.debug as jest.Mock).mock.calls,
        ...(log.warn as jest.Mock).mock.calls,
      ]);
      expect(logged).not.toContain("example.com");
      expect(logged).not.toContain("secret-token");
    });
  });
});
