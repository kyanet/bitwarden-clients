import { ipcMain } from "electron";
import log from "electron-log";

/**
 * [kyanet patch] Fetches website icons for the renderer in the main process.
 *
 * Some sites serve their favicon with `Cross-Origin-Resource-Policy: same-origin`, which stops the
 * renderer from showing it in an `<img>`, although the image loads fine when opened directly. The
 * main process fetches the image with Node's fetch, which has no such browser policies (nor CORS),
 * and hands it to the renderer as a `data:` URI. Only images are returned, and only from http(s)
 * URLs. No cookies or other credentials are sent.
 */

export const KYANET_FETCH_ICON_CHANNEL = "kyanet.fetchIcon";

/**
 * The app's own renderer schemes; requests from any other frame are refused. Release builds load
 * the renderer from `file:`, newer ones from the `bw-desktop-file:` scheme. The main window never
 * navigates to another site (window.main.ts cancels it), so no web page runs in these frames.
 */
const APP_SCHEMES = ["bw-desktop-file:", "file:"];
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

/** Why a response gave no icon, for the log; `null` when it is a usable image. */
function refusalReason(response: Response, contentType: string): string | null {
  if (!response.ok) {
    return `status ${response.status}`;
  }
  if (!contentType.startsWith("image/")) {
    return `not an image (${contentType || "no content type"})`;
  }
  return null;
}

/** Returns the image as a `data:` URI, or `null` when the response isn't a small image. */
export async function toImageDataUri(response: Response): Promise<string | null> {
  const contentType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const reason = refusalReason(response, contentType);
  if (reason != null) {
    logRefusal(reason);
    return null;
  }
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_ICON_BYTES) {
    logRefusal("too large");
    return null;
  }
  const body = await readAtMost(response, MAX_ICON_BYTES);
  if (body == null || body.length === 0) {
    logRefusal(body == null ? "too large" : "empty");
    return null;
  }
  log.debug(`[kyanet] Icon fetched: ${contentType}, ${body.length} bytes`);
  return `data:${contentType};base64,${body.toString("base64")}`;
}

/**
 * Logs why an icon wasn't fetched, at debug level: only development builds write it to the log
 * file. The URL is left out on purpose: which sites are in the vault
 * is vault data, and must not end up in the log file.
 */
function logRefusal(reason: string): void {
  log.debug(`[kyanet] Icon not fetched: ${reason}`);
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
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "follow",
      headers: { accept: "image/*,*/*;q=0.8" },
    });
    result = await toImageDataUri(response);
  } catch (error) {
    logRefusal(error instanceof Error ? error.name : "error");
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
  if (!APP_SCHEMES.some((scheme) => frameUrl.startsWith(scheme))) {
    // Only the scheme is logged: the frame's URL can hold vault data in its route.
    log.debug(`[kyanet] Icon request refused from a ${frameUrl.split(":")[0] || "unknown"} frame`);
    return null;
  }
  if (!isFetchableIconUrl(url)) {
    log.debug("[kyanet] Icon request refused: not an http(s) URL");
    return null;
  }
  return fetchIcon(url);
});

log.debug("[kyanet] Icon fetcher ready");
