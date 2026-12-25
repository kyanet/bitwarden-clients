import { contextBridge, ipcRenderer } from "electron";

/**
 * [kyanet patch] Lets the renderer ask the main process for a website icon as a `data:` URI (see
 * `main/kyanet-icons.main.ts`), and pass on the icon it shows for a hostname, to register it on the
 * user's icons server when one is set up (see `main/kyanet-icon-register.main.ts`). The channel
 * names are repeated here because the preload script can't import main-process code.
 */
contextBridge.exposeInMainWorld("kyanetIcons", {
  fetch: (url: string): Promise<string | null> => ipcRenderer.invoke("kyanet.fetchIcon", url),
  register: (hostname: string, source: string): Promise<void> =>
    ipcRenderer.invoke("kyanet.registerIcon", hostname, source),
});
