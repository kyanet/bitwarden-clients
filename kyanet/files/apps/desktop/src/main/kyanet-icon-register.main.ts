import { readFileSync } from "fs";
import * as path from "path";

import { app, ipcMain } from "electron";
import log from "electron-log";

import { fetchIcon, isFetchableIconUrl, isFromApp, MAX_ICON_BYTES } from "./kyanet-icons.main";

/**
 * [kyanet patch] Registers icons that the official icons server lacks on the user's own icons
 * server (kyanet/bitwarden-icon-server), so that unpatched clients pointed at it show them too.
 *
 * Off unless the user creates the settings file below. Only the login's hostname and the image are
 * sent: no path, item name or account information. Hostnames are vault data, so they are never
 * logged, nor written to disk to remember what was sent.
 */

export const KYANET_REGISTER_ICON_CHANNEL = "kyanet.registerIcon";

/** In the app's data folder: `{ "url": "https://...", "token": "..." }`. */
export const SETTINGS_FILE = "kyanet-icon-server.json";

const TIMEOUT_MS = 30_000;

export interface IconServerSettings {
  url: string;
  token: string;
}

/** Returns the settings in the file's text, or `null` when they aren't complete and valid. */
export function parseSettings(text: string): IconServerSettings | null {
  let settings: Partial<Record<keyof IconServerSettings, unknown>> | null;
  let url: URL;
  try {
    // Windows' Notepad may save the file with a byte order mark.
    settings = JSON.parse(text.replace(/^\uFEFF/, ""));
    url = new URL(String(settings?.url));
  } catch {
    return null;
  }
  const token = settings?.token;
  // The token is a secret, so it may only travel over https.
  if (url.protocol !== "https:" || typeof token !== "string" || !/^[\x21-\x7e]+$/.test(token)) {
    return null;
  }
  return { url: url.origin + url.pathname.replace(/\/+$/, ""), token };
}

/** Top-level names that only exist inside a local network (or Tor and I2P). */
const PRIVATE_SUFFIXES = new Set([
  "local",
  "localhost",
  "localdomain",
  "internal",
  "intranet",
  "private",
  "corp",
  "home",
  "lan",
  "arpa",
  "test",
  "invalid",
  "onion",
  "i2p",
]);

/** Whether a hostname is a public one: not an IP address or a name inside a local network. */
export function isPublicHostname(hostname: unknown): hostname is string {
  if (typeof hostname !== "string" || hostname.length > 253) {
    return false;
  }
  const labels = hostname.split(".");
  const suffix = labels[labels.length - 1];
  return (
    labels.length >= 2 &&
    labels.every((label) => /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label)) &&
    /^[a-z]/.test(suffix) &&
    !PRIVATE_SUFFIXES.has(suffix)
  );
}

/** Returns the bytes of a base64 `data:` image, or `null` when it is something else or too big. */
export function decodeImageDataUri(dataUri: string): Uint8Array<ArrayBuffer> | null {
  const match = /^data:image\/[a-z0-9.+-]+(?:;[a-z0-9=.-]+)*;base64,/i.exec(dataUri);
  if (match == null || dataUri.length > MAX_ICON_BYTES * 1.4 + match[0].length) {
    return null;
  }
  const bytes = new Uint8Array(Buffer.from(dataUri.slice(match[0].length), "base64"));
  return bytes.length === 0 || bytes.length > MAX_ICON_BYTES ? null : bytes;
}

/** Sends icons to the server one at a time, and each hostname once per run of the app. */
export class IconRegistrar {
  private readonly seen = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly settings: IconServerSettings,
    private readonly loadImage: (url: string) => Promise<string | null>,
  ) {}

  /** `source` is the image shown for the hostname: a `data:` URI or an http(s) URL. */
  register(hostname: unknown, source: unknown): Promise<void> {
    if (
      this.stopped ||
      !isPublicHostname(hostname) ||
      typeof source !== "string" ||
      this.seen.has(hostname)
    ) {
      return Promise.resolve();
    }
    this.seen.add(hostname);
    this.queue = this.queue
      .then(() => this.send(hostname, source))
      .catch((error) => {
        log.debug(`[kyanet] Icon not registered: ${error instanceof Error ? error.name : "error"}`);
      });
    return this.queue;
  }

  private async send(hostname: string, source: string): Promise<void> {
    if (this.stopped) {
      return;
    }
    const dataUri = isFetchableIconUrl(source) ? await this.loadImage(source) : source;
    const image = dataUri == null ? null : decodeImageDataUri(dataUri);
    if (image == null) {
      log.debug("[kyanet] Icon not registered: not a small image");
      return;
    }
    const response = await fetch(`${this.settings.url}/icons/${hostname}`, {
      method: "PUT",
      headers: {
        authorization: `Bearer ${this.settings.token}`,
        "content-type": "application/octet-stream",
      },
      body: image,
      // Never carry the token over to another address.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    log.debug(`[kyanet] Icon registration: status ${response.status}`);
    if (response.status === 401 || response.status === 403) {
      // The token is wrong or was revoked: don't keep sending hostnames.
      this.stopped = true;
      log.warn("[kyanet] The icons server refused the token; icons are not registered");
    }
  }
}

let registrar: IconRegistrar | null | undefined;

/** Reads the settings once, on the first icon; `null` when registration isn't set up. */
function getRegistrar(): IconRegistrar | null {
  if (registrar !== undefined) {
    return registrar;
  }
  registrar = null;
  let text: string;
  try {
    text = readFileSync(path.join(app.getPath("userData"), SETTINGS_FILE), "utf8");
  } catch {
    return registrar; // No settings file: the feature is off.
  }
  const settings = parseSettings(text);
  if (settings == null) {
    log.warn(`[kyanet] ${SETTINGS_FILE} is not valid; icons are not registered`);
  } else {
    registrar = new IconRegistrar(settings, fetchIcon);
  }
  return registrar;
}

ipcMain.handle(KYANET_REGISTER_ICON_CHANNEL, (event, hostname: unknown, source: unknown) => {
  if (isFromApp(event)) {
    void getRegistrar()?.register(hostname, source);
  }
});
