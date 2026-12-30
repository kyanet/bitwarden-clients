import { ipcMain } from "electron";
import log from "electron-log";

import { fetchIcon, isFetchableIconUrl, isFromApp, MAX_ICON_BYTES } from "./kyanet-icons.main";

/**
 * [kyanet patch] Registers icons that the official icons server lacks on the user's own icons
 * server (kyanet/bitwarden-icon-server), so that unpatched clients pointed at it show them too.
 *
 * Does nothing unless the "icons server URL" of the app's environment settings is such a server,
 * which it confirms by asking the server once. Without a key, only the login's hostname and the
 * address of the favicon found are sent, and the server fetches the favicon itself. With the key
 * that the user keeps in the vault, the image is sent, so any image can be registered.
 *
 * Hostnames and the key are vault data, so they are never logged nor written to disk.
 */

export const KYANET_SUPPORTS_REGISTRATION_CHANNEL = "kyanet.supportsIconRegistration";
export const KYANET_REGISTER_ICON_CHANNEL = "kyanet.registerIcon";

const DISCOVERY_PATH = "/.well-known/bitwarden-icon-server";
const DISCOVERY_TIMEOUT_MS = 10_000;
const REGISTER_TIMEOUT_MS = 30_000;
/** How long to wait before asking again a server that could not be reached. */
const DISCOVERY_RETRY_MS = 5 * 60_000;
/** How long not to use a key that the server refused; the user may be setting it up. */
const REFUSED_KEY_MS = 5 * 60_000;
/** How many times to send an icon, over a run of the app, when the server fails. */
const MAX_ATTEMPTS = 3;

/** An icon that the app shows for a hostname. */
export interface IconRegistration {
  iconsUrl: string;
  hostname: string;
  /** The image shown: a `data:` URI or an http(s) URL. */
  image: string;
  /** Whether the image was set by the user, in the login's "icon" field. */
  custom: boolean;
  /** The address of the favicon, when the app found the image by itself. */
  foundAt: string | null;
  /** The key from the vault, if there is one. */
  key: string | null;
}

/**
 * Returns the server's base URL, or `null` when it can't be a kyanet/bitwarden-icon-server: the
 * official ones, which must not even be asked, and those without https, since the key is a secret.
 */
export function parseIconsUrl(iconsUrl: unknown): string | null {
  let url: URL;
  try {
    url = new URL(String(iconsUrl));
  } catch {
    return null;
  }
  const isOfficial = /(^|\.)bitwarden\.(com|net|eu|pw)$/.test(url.hostname);
  return url.protocol !== "https:" || url.username !== "" || url.password !== "" || isOfficial
    ? null
    : url.origin + url.pathname.replace(/\/+$/, "");
}

/** Checks a message from the renderer. */
export function parseRegistration(request: unknown): IconRegistration | null {
  const { hostname, image, custom, foundAt, key, ...rest } = (request ?? {}) as Record<
    keyof IconRegistration,
    unknown
  >;
  const iconsUrl = parseIconsUrl(rest.iconsUrl);
  if (iconsUrl == null || !isHostname(hostname) || typeof image !== "string") {
    return null;
  }
  // Hosts inside a local network are only registered when the user chose their icon.
  if (custom !== true && !isPublicHostname(hostname)) {
    return null;
  }
  return {
    iconsUrl,
    hostname,
    image,
    custom: custom === true,
    foundAt: isFetchableIconUrl(foundAt) && new URL(foundAt).port === "" ? foundAt : null,
    key: typeof key === "string" && /^[\x21-\x7e]+$/.test(key) ? key : null,
  };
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

/** Whether it is a hostname with a dot, or an IPv4 address; clients ask for no other icons. */
export function isHostname(hostname: unknown): hostname is string {
  if (typeof hostname !== "string" || hostname.length > 253) {
    return false;
  }
  const labels = hostname.split(".");
  return (
    labels.length >= 2 &&
    labels.every((label) => /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label))
  );
}

/** Whether a hostname is a public one: not an IP address or a name inside a local network. */
export function isPublicHostname(hostname: unknown): hostname is string {
  if (!isHostname(hostname)) {
    return false;
  }
  const suffix = hostname.slice(hostname.lastIndexOf(".") + 1);
  return /^[a-z]/.test(suffix) && !PRIVATE_SUFFIXES.has(suffix);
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

/** Sends icons to the server one at a time, and each once per run of the app. */
export class IconRegistrar {
  private readonly servers = new Map<string, { supported: Promise<boolean>; until: number }>();
  private readonly seen = new Set<string>();
  private readonly attempts = new Map<string, number>();
  private refused: { key: string; until: number } | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly loadImage: (url: string) => Promise<string | null>) {}

  /** Whether the icons server is a kyanet/bitwarden-icon-server; each server is asked once. */
  supports(iconsUrl: unknown): Promise<boolean> {
    const url = parseIconsUrl(iconsUrl);
    if (url == null) {
      return Promise.resolve(false);
    }
    let server = this.servers.get(url);
    if (server == null || Date.now() >= server.until) {
      const asked = { supported: Promise.resolve(false), until: Infinity };
      asked.supported = this.discover(url).catch(() => {
        // Not known yet, for example because the network is down.
        log.debug("[kyanet] The icons server could not be asked about registration");
        asked.until = Date.now() + DISCOVERY_RETRY_MS;
        return false;
      });
      this.servers.set(url, (server = asked));
    }
    return server.supported;
  }

  private async discover(url: string): Promise<boolean> {
    const response = await fetch(url + DISCOVERY_PATH, {
      redirect: "error",
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    });
    if (response.status >= 500) {
      throw new Error("server error");
    }
    const answer = response.ok ? await response.json().catch((): null => null) : null;
    const supported = answer?.service === "kyanet/bitwarden-icon-server" && answer.version === 1;
    log.debug(`[kyanet] Icon registration: ${supported ? "supported" : "not supported"}`);
    return supported;
  }

  register(request: unknown): Promise<void> {
    const icon = parseRegistration(request);
    if (icon == null) {
      return Promise.resolve();
    }
    const id = `${icon.iconsUrl} ${icon.hostname} ${icon.custom}`;
    if (this.seen.has(id) || !this.canSend(icon)) {
      return Promise.resolve();
    }
    this.seen.add(id);
    this.queue = this.queue.then(async () => {
      const isDone = await this.send(icon).catch((error) => {
        log.debug(`[kyanet] Icon not registered: ${error instanceof Error ? error.name : "error"}`);
        return false;
      });
      const attempts = (this.attempts.get(id) ?? 0) + 1;
      this.attempts.set(id, attempts);
      if (!isDone && attempts < MAX_ATTEMPTS) {
        this.seen.delete(id); // Sent again the next time the icon is shown.
      }
    });
    return this.queue;
  }

  /** The key to use, or `null` when there is none or the server has just refused it. */
  private usableKey(icon: IconRegistration): string | null {
    const isRefused = this.refused?.key === icon.key && Date.now() < (this.refused?.until ?? 0);
    return isRefused ? null : icon.key;
  }

  /** Without a key, the server only takes a favicon that it can find by itself. */
  private canSend(icon: IconRegistration): boolean {
    return this.usableKey(icon) != null || (!icon.custom && icon.foundAt != null);
  }

  /** Returns whether the server gave its final answer, so the icon need not be sent again. */
  private async send(icon: IconRegistration): Promise<boolean> {
    if (!(await this.supports(icon.iconsUrl)) || !this.canSend(icon)) {
      return false;
    }
    const key = this.usableKey(icon);
    let status: number;
    if (key != null) {
      const dataUri = isFetchableIconUrl(icon.image)
        ? await this.loadImage(icon.image)
        : icon.image;
      const image = decodeImageDataUri(dataUri ?? "");
      if (image == null) {
        log.debug("[kyanet] Icon not registered: not a small image");
        return true;
      }
      status = await this.put(icon, `?kind=${icon.custom ? "custom" : "auto"}`, image, {
        authorization: `Bearer ${key}`,
        "content-type": "application/octet-stream",
      });
    } else {
      status = await this.put(icon, "", JSON.stringify({ icon: icon.foundAt }), {
        "content-type": "application/json",
      });
    }

    if (key != null && status === 401) {
      this.refused = { key, until: Date.now() + REFUSED_KEY_MS };
      log.warn("[kyanet] The icons server refused the key in the vault");
      return this.canSend(icon) ? this.send(icon) : false;
    }
    return status < 500 && status !== 401 && status !== 429;
  }

  private async put(
    icon: IconRegistration,
    query: string,
    body: string | Uint8Array<ArrayBuffer>,
    headers: Record<string, string>,
  ): Promise<number> {
    const response = await fetch(`${icon.iconsUrl}/_register/${icon.hostname}${query}`, {
      method: "PUT",
      headers,
      body,
      // Never carry the key over to another address.
      redirect: "error",
      signal: AbortSignal.timeout(REGISTER_TIMEOUT_MS),
    });
    log.debug(`[kyanet] Icon registration: status ${response.status}`);
    return response.status;
  }
}

const registrar = new IconRegistrar(fetchIcon);

ipcMain.handle(KYANET_SUPPORTS_REGISTRATION_CHANNEL, (event, iconsUrl: unknown) =>
  isFromApp(event) ? registrar.supports(iconsUrl) : false,
);

ipcMain.handle(KYANET_REGISTER_ICON_CHANNEL, (event, request: unknown) => {
  if (isFromApp(event)) {
    void registrar.register(request);
  }
});
