import { app, BrowserWindow } from "electron";

/**
 * [kyanet patch] Marks the app as the kyanet fork: in every window's title bar, and in
 * "About Bitwarden" (`KYANET_FORK_NOTE`, appended by menu.about.ts).
 */

export const KYANET_FORK_REPOSITORY = "https://github.com/kyanet/bitwarden-clients";

/** The window title suffix. */
export const KYANET_TITLE_SUFFIX = " (kyanet/bitwarden-clients fork)";

/** Appended to the "About Bitwarden" details. */
export const KYANET_FORK_NOTE =
  "\n\nUnofficial kyanet patched build, a fork of bitwarden/clients.\n" +
  "Not affiliated with or endorsed by Bitwarden, Inc.\n" +
  KYANET_FORK_REPOSITORY;

/** Returns the window title with the fork suffix, added once. */
export function kyanetWindowTitle(title: string): string {
  return title.endsWith(KYANET_TITLE_SUFFIX) ? title : title + KYANET_TITLE_SUFFIX;
}

function markWindow(window: BrowserWindow): void {
  window.setTitle(kyanetWindowTitle(window.getTitle()));
  window.on("page-title-updated", (event, title) => {
    event.preventDefault();
    window.setTitle(kyanetWindowTitle(title));
  });
}

app.on("browser-window-created", (_event, window) => markWindow(window));
