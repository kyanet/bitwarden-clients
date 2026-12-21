import { contextBridge, ipcRenderer } from "electron";

/**
 * [kyanet patch] Lets the renderer ask the main process for a website icon as a `data:` URI. See
 * `main/kyanet-icons.main.ts`. The channel name is repeated here because the preload script can't
 * import main-process code.
 */
contextBridge.exposeInMainWorld("kyanetIcons", {
  fetch: (url: string): Promise<string | null> => ipcRenderer.invoke("kyanet.fetchIcon", url),
});
