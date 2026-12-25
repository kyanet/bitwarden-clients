import { contextBridge, ipcRenderer } from "electron";

/**
 * [kyanet patch] Lets the renderer ask the main process for a website icon as a `data:` URI (see
 * `main/kyanet-icons.main.ts`), and register the icons it shows on the user's icons server when
 * that server accepts them (see `main/kyanet-icon-register.main.ts`). The channel names are
 * repeated here because the preload script can't import main-process code.
 */
contextBridge.exposeInMainWorld("kyanetIcons", {
  fetch: (url: string): Promise<string | null> => ipcRenderer.invoke("kyanet.fetchIcon", url),
  supportsRegistration: (iconsUrl: string): Promise<boolean> =>
    ipcRenderer.invoke("kyanet.supportsIconRegistration", iconsUrl),
  register: (request: unknown): Promise<void> => ipcRenderer.invoke("kyanet.registerIcon", request),
});
