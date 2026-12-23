import { TestBed } from "@angular/core/testing";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { BulkActionsBarComponent } from "./bulk-actions-bar.component";

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

describe("kyanet clear selection label", () => {
  function clearButtonText(translationLocale: string): string {
    TestBed.configureTestingModule({
      imports: [BulkActionsBarComponent],
      providers: [
        { provide: I18nService, useValue: { translationLocale, t: (id: string) => `[${id}]` } },
      ],
    });
    const fixture = TestBed.createComponent(BulkActionsBarComponent);
    fixture.componentRef.setInput("selectedCount", 3);
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('button[icon="bwi-clear"]').textContent.trim();
  }

  it("says that the selection is cleared in Japanese", () => {
    expect(clearButtonText("ja")).toBe("選択を解除");
  });

  it("keeps the official label in other languages", () => {
    expect(clearButtonText("de")).toBe("[clear]");
  });
});
