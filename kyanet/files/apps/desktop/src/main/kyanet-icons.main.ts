import { ipcMain, net } from "electron";

/**
 * [kyanet patch] Fetches website icons for the renderer in the main process.
 *
 * Some sites serve their favicon with `Cross-Origin-Resource-Policy: same-origin`, which stops the
 * renderer from showing it in an `<img>`, although the image loads fine when opened directly. The
 * main process isn't subject to that policy, so it fetches the image and hands it to the renderer
 * as a `data:` URI. Only images are returned, and only from http(s) URLs.
 */

export const KYANET_FETCH_ICON_CHANNEL = "kyanet.fetchIcon";

/** The app's own renderer origin; requests from any other frame are refused. */
const APP_SCHEME = "bw-desktop-file:";
const MAX_ICON_BYTES = 512 * 1024;
const TIMEOUT_MS = 10_000;
const MAX_CACHE_ENTRIES = 500;

const cache = new Map<string, string | null>();

/** Returns whether the URL may be fetched: a valid http or https URL. */
export function isFetchableIconUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 2048) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** Returns the image as a `data:` URI, or `null` when the response isn't a small image. */
export async function toImageDataUri(response: Response): Promise<string | null> {
  const contentType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!response.ok || !contentType.startsWith("image/")) {
    return null;
  }
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_ICON_BYTES) {
    return null;
  }
  const body = await readAtMost(response, MAX_ICON_BYTES);
  if (body == null || body.length === 0) {
    return null;
  }
  return `data:${contentType};base64,${body.toString("base64")}`;
}

/**
 * Reads the response body, but stops and returns `null` as soon as it grows past `maxBytes`, so a
 * huge or endless response can't use up memory. The Content-Length header can't be relied on.
 */
async function readAtMost(response: Response, maxBytes: number): Promise<Buffer | null> {
  if (response.body == null) {
    const body = Buffer.from(await response.arrayBuffer());
    return body.length > maxBytes ? null : body;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function fetchIcon(url: string): Promise<string | null> {
  if (cache.has(url)) {
    return cache.get(url) ?? null;
  }

  let result: string | null = null;
  try {
    const response = await net.fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      credentials: "omit",
      redirect: "follow",
    });
    result = await toImageDataUri(response);
  } catch {
    result = null;
  }

  if (cache.size >= MAX_CACHE_ENTRIES) {
    cache.delete(cache.keys().next().value as string);
  }
  cache.set(url, result);
  return result;
}

ipcMain.handle(KYANET_FETCH_ICON_CHANNEL, async (event, url: unknown) => {
  const frameUrl = event.senderFrame?.url ?? "";
  if (!frameUrl.startsWith(APP_SCHEME) || !isFetchableIconUrl(url)) {
    return null;
  }
  return fetchIcon(url);
});
