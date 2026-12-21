jest.mock("electron", () => ({ ipcMain: { handle: jest.fn() } }));
jest.mock("electron-log", () => ({
  __esModule: true,
  default: { info: jest.fn(), debug: jest.fn() },
}));

import * as path from "path";
import { pathToFileURL } from "url";

import { isAppFrameUrl, isFetchableIconUrl, toImageDataUri } from "./kyanet-icons.main";

/** A minimal stand-in for a fetch Response, since the test environment has none. */
function fakeResponse(body: Uint8Array, status: number, contentType: string): Response {
  const headers: Record<string, string> = {
    "content-type": contentType,
    "content-length": String(body.length),
  };
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    body: null,
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length),
  } as unknown as Response;
}

/** A response whose body streams the given chunks and has no Content-Length header. */
function streamingResponse(chunks: Uint8Array[], contentType: string) {
  let index = 0;
  const cancel = jest.fn();
  const response = {
    ok: true,
    status: 200,
    headers: { get: (name: string) => (name === "content-type" ? contentType : null) },
    body: {
      getReader: () => ({
        read: async () =>
          index < chunks.length
            ? { done: false, value: chunks[index++] }
            : { done: true, value: undefined },
        cancel,
      }),
    },
  } as unknown as Response;
  return { response, cancel };
}

describe("kyanet icon fetcher", () => {
  it.each([
    ["https://example.com/favicon.ico", true],
    ["http://nas.example:8080/favicon.ico", true],
    ["file:///etc/passwd", false],
    ["bw-desktop-file://bundle/x.png", false],
    ["not a url", false],
    [42, false],
  ])("isFetchableIconUrl(%p) is %p", (url, expected) => {
    expect(isFetchableIconUrl(url)).toBe(expected);
  });

  it("returns an image as a data URI", async () => {
    const response = fakeResponse(new Uint8Array([1, 2, 3]), 200, "image/x-icon");
    expect(await toImageDataUri(response)).toBe("data:image/x-icon;base64,AQID");
  });

  it("refuses a response that isn't an image", async () => {
    const response = fakeResponse(new TextEncoder().encode("<html></html>"), 200, "text/html");
    expect(await toImageDataUri(response)).toBeNull();
  });

  it("refuses an error response", async () => {
    const response = fakeResponse(new Uint8Array([1]), 404, "image/png");
    expect(await toImageDataUri(response)).toBeNull();
  });

  it("refuses a too large image", async () => {
    const response = fakeResponse(new Uint8Array(600 * 1024), 200, "image/png");
    expect(await toImageDataUri(response)).toBeNull();
  });

  it("stops reading a streamed body that grows too large", async () => {
    const chunk = new Uint8Array(256 * 1024);
    const { response, cancel } = streamingResponse([chunk, chunk, chunk, chunk], "image/png");
    expect(await toImageDataUri(response)).toBeNull();
    expect(cancel).toHaveBeenCalled();
  });

  it("reads a small streamed body", async () => {
    const { response } = streamingResponse(
      [new Uint8Array([1, 2]), new Uint8Array([3])],
      "image/png",
    );
    expect(await toImageDataUri(response)).toBe("data:image/png;base64,AQID");
  });

  describe("isAppFrameUrl", () => {
    const bundleDir = path.resolve("/app/build");
    const bundleIndex = pathToFileURL(path.join(bundleDir, "index.html")).href;

    it.each([
      [bundleIndex, true],
      [bundleIndex + "#/vault", true],
      ["bw-desktop-file://bundle/index.html#/vault", true],
      [pathToFileURL(path.join(bundleDir, "other.html")).href, false],
      [pathToFileURL(path.resolve("/tmp/evil.html")).href, false],
      ["file://attacker.example/app/build/index.html", false],
      ["bw-desktop-file://other/index.html", false],
      ["https://example.com/", false],
      ["", false],
    ])("isAppFrameUrl(%p) is %p", (url, expected) => {
      expect(isAppFrameUrl(url, bundleDir)).toBe(expected);
    });
  });
});
