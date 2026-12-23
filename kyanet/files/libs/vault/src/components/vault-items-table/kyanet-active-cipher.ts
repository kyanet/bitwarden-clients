import { DestroyRef, Signal, computed, inject, signal, untracked } from "@angular/core";

/**
 * [kyanet patch] The item open in the side panel, so that the vault items table can highlight its
 * row. Upstream highlights a row only while the pointer is over it.
 */
type OpenCipher = { id?: string | null } | null | undefined;

/** The open item, as the page that opens items holds it. */
const openCipherSource = signal<Signal<OpenCipher> | null>(null);

/** An open item not to highlight: the one shown when a new or cloned item began to be edited. */
const hiddenCipher = signal<OpenCipher>(null);

function activeCipherId(): string | null {
  const cipher = openCipherSource()?.();
  if (cipher == null || cipher === hiddenCipher()) {
    return null;
  }
  return cipher.id ?? null;
}

/**
 * Whether the item is the one open in the side panel. Takes any row: the table's rows are
 * `CipherViewLike`, whose SDK form types its ID differently from `CipherView`.
 */
export function kyanetIsActiveCipher(cipher: { id?: unknown }): boolean {
  const id = activeCipherId();
  return id != null && cipher.id === id;
}

/**
 * Follows the item open in the side panel. Call it from the page that opens items, in an injection
 * context; the highlight goes away when that page is destroyed. Returns the open item's ID.
 */
export function kyanetTrackActiveCipher(openCipher: Signal<OpenCipher>): Signal<string | null> {
  openCipherSource.set(openCipher);
  hiddenCipher.set(null);
  inject(DestroyRef).onDestroy(() => {
    if (untracked(openCipherSource) === openCipher) {
      openCipherSource.set(null);
    }
  });
  return computed(activeCipherId);
}

/**
 * Highlights no row while a new or cloned item, which has no row yet, is being edited. The
 * highlight comes back as soon as the page shows another item.
 */
export function kyanetShowNoActiveCipher(): void {
  hiddenCipher.set(untracked(() => openCipherSource()?.()) ?? null);
}
