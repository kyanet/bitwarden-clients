jest.mock("electron", () => ({ ipcMain: { handle: jest.fn() }, net: { fetch: jest.fn() } }));

import { isFetchableIconUrl, toImageDataUri } from "./kyanet-icons.main";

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
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length),
  } as unknown as Response;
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
});
