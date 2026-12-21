import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  UriMatchStrategy,
  UriMatchStrategySetting,
} from "@bitwarden/common/models/domain/domain-service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { ToastService } from "@bitwarden/components";

import { AutofillOptionsViewComponent } from "./autofill-options-view.component";

describe("AutofillOptionsViewComponent (kyanet patch)", () => {
  let fixture: ComponentFixture<AutofillOptionsViewComponent>;

  const getRows = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll("[data-testid='autofill-view-list']"),
    ) as HTMLElement[];

  const getByTestId = (testId: string, parent: HTMLElement = fixture.nativeElement) =>
    parent.querySelector(`[data-testid='${testId}']`) as HTMLInputElement | null;

  async function setUp(locale: string) {
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(false));

    await TestBed.configureTestingModule({
      imports: [AutofillOptionsViewComponent],
      providers: [
        { provide: ConfigService, useValue: configService },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: AccountService, useValue: mock<AccountService>({ activeAccount$: of(null) }) },
        { provide: ToastService, useValue: mock<ToastService>() },
        {
          provide: I18nService,
          useValue: { t: (...keys: string[]) => keys.join(" "), translationLocale: locale },
        },
      ],
    }).compileComponents();
  }

  function render(uris: string[], match?: UriMatchStrategySetting) {
    fixture = TestBed.createComponent(AutofillOptionsViewComponent);
    fixture.componentRef.setInput(
      "loginUris",
      uris.map((uri) => Object.assign(new LoginUriView(), { uri, match })),
    );
    fixture.detectChanges();
  }

  describe("in English", () => {
    beforeEach(async () => await setUp("en"));

    it("shows the full URI, so URIs that differ only by path can be told apart", () => {
      render(["https://example.com/login", "https://example.com/register"]);

      const [first, second] = getRows();
      expect(getByTestId("login-website", first)?.value).toBe("https://example.com/login");
      expect(getByTestId("login-website", second)?.value).toBe("https://example.com/register");
    });

    it("shows the full URI whatever the match detection is", () => {
      render(["https://example.com/login"], UriMatchStrategy.Domain);

      expect(getByTestId("login-website")?.value).toBe("https://example.com/login");
    });

    it("labels a website URI as a website", () => {
      render(["https://example.com"]);

      expect(getRows()[0].textContent).toContain("website");
    });

    it("labels an Android app URI as an Android app", () => {
      render(["androidapp://com.example.app"]);

      expect(getRows()[0].textContent).toContain("Android app");
      expect(getRows()[0].querySelector("bit-label")?.textContent).not.toContain("website");
      expect(getByTestId("login-website")?.value).toBe("androidapp://com.example.app");
    });

    it("labels an iOS app URI as an iOS app", () => {
      render(["iosapp://com.example.app"]);

      expect(getRows()[0].textContent).toContain("iOS app");
    });

    it("never shows the data of a desktop app pairing URI", () => {
      render(["desktopapp://autotype?version=1.0.0&data=secret-data"]);

      const values = Array.from(fixture.nativeElement.querySelectorAll("input")).map(
        (input) => (input as HTMLInputElement).value,
      );
      expect(values.join(" ")).not.toContain("secret-data");
    });
  });

  describe("in Japanese", () => {
    beforeEach(async () => await setUp("ja"));

    it("labels an Android app URI in Japanese", () => {
      render(["androidapp://com.example.app"]);

      expect(getRows()[0].textContent).toContain("Android アプリ");
    });
  });
});
