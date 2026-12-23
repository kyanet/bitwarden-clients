import { Component, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import {
  kyanetIsActiveCipher,
  kyanetShowNoActiveCipher,
  kyanetTrackActiveCipher,
} from "./kyanet-active-cipher";

@Component({ selector: "test-vault-page", template: "" })
class TestVaultPageComponent {
  readonly cipher = signal<{ id: string } | null>(null);
  readonly kyanetActiveCipher = kyanetTrackActiveCipher(this.cipher);
}

describe("kyanet active cipher", () => {
  function createPage() {
    return TestBed.createComponent(TestVaultPageComponent);
  }

  it("follows the open item", () => {
    const page = createPage().componentInstance;
    expect(kyanetIsActiveCipher({ id: "a" })).toBe(false);
    expect(page.kyanetActiveCipher()).toBeNull();

    page.cipher.set({ id: "a" });
    expect(kyanetIsActiveCipher({ id: "a" })).toBe(true);
    expect(kyanetIsActiveCipher({ id: "b" })).toBe(false);
    expect(page.kyanetActiveCipher()).toBe("a");

    page.cipher.set({ id: "b" });
    expect(kyanetIsActiveCipher({ id: "a" })).toBe(false);
    expect(kyanetIsActiveCipher({ id: "b" })).toBe(true);

    page.cipher.set(null);
    expect(kyanetIsActiveCipher({ id: "b" })).toBe(false);
  });

  it("never matches an item without an ID", () => {
    createPage().componentInstance.cipher.set({ id: "" });
    expect(kyanetIsActiveCipher({})).toBe(false);
    expect(kyanetIsActiveCipher({ id: null })).toBe(false);
  });

  it("highlights nothing while a new item is edited, until the page shows another item", () => {
    const page = createPage().componentInstance;
    page.cipher.set({ id: "a" });

    kyanetShowNoActiveCipher();
    expect(kyanetIsActiveCipher({ id: "a" })).toBe(false);

    page.cipher.set({ id: "c" });
    expect(kyanetIsActiveCipher({ id: "c" })).toBe(true);

    // The same item opened again is a new object, so it is highlighted again.
    page.cipher.set({ id: "a" });
    expect(kyanetIsActiveCipher({ id: "a" })).toBe(true);
  });

  it("clears the highlight when the page is destroyed", () => {
    const fixture = createPage();
    fixture.componentInstance.cipher.set({ id: "a" });

    fixture.destroy();
    expect(kyanetIsActiveCipher({ id: "a" })).toBe(false);
  });

  it("follows the newest page when one is created before the old one is destroyed", () => {
    const oldPage = createPage();
    const newPage = createPage();
    newPage.componentInstance.cipher.set({ id: "n" });

    oldPage.destroy();
    expect(kyanetIsActiveCipher({ id: "n" })).toBe(true);
  });
});
