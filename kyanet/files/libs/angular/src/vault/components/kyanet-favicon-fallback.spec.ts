import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import { getFaviconFallbacks, retryWithFaviconFallback } from "./kyanet-favicon-fallback";

function createLogin(uri: string): CipherView {
  const cipher = new CipherView();
  cipher.type = CipherType.Login;
  cipher.login = new LoginView();
  const loginUri = new LoginUriView();
  loginUri.uri = uri;
  cipher.login.uris = [loginUri];
  return cipher;
}

describe("getFaviconFallbacks (kyanet patch)", () => {
  it("looks in the login page's folder and each folder above it", () => {
    expect(getFaviconFallbacks(createLogin("https://biz.example.co.jp/web/id/login"))).toEqual([
      "https://biz.example.co.jp/web/id/favicon.ico",
      "https://biz.example.co.jp/web/favicon.ico",
      "https://biz.example.co.jp/favicon.ico",
    ]);
  });

  it("treats a path ending with a slash as a folder", () => {
    expect(getFaviconFallbacks(createLogin("https://example.com/app/"))).toEqual([
      "https://example.com/app/favicon.ico",
      "https://example.com/favicon.ico",
    ]);
  });

  it("ignores the query and fragment", () => {
    expect(getFaviconFallbacks(createLogin("https://example.com/a/login?next=/b/c#x"))).toEqual([
      "https://example.com/a/favicon.ico",
      "https://example.com/favicon.ico",
    ]);
  });

  it("keeps a port", () => {
    expect(getFaviconFallbacks(createLogin("https://nas.example:8443/ui/login"))).toEqual([
      "https://nas.example:8443/ui/favicon.ico",
      "https://nas.example:8443/favicon.ico",
    ]);
  });

  it("looks at most 4 folders up", () => {
    expect(getFaviconFallbacks(createLogin("https://example.com/1/2/3/4/5/6/login"))).toEqual([
      "https://example.com/1/2/3/4/favicon.ico",
      "https://example.com/1/2/3/favicon.ico",
      "https://example.com/1/2/favicon.ico",
      "https://example.com/1/favicon.ico",
      "https://example.com/favicon.ico",
    ]);
  });

  it.each(["androidapp://com.example.app", "example.com", "https://example.onion/login", ""])(
    "has no fallbacks for %p",
    (uri) => {
      expect(getFaviconFallbacks(createLogin(uri))).toEqual([]);
    },
  );
});

describe("retryWithFaviconFallback (kyanet patch)", () => {
  const errorOn = (image: HTMLImageElement) => ({ target: image }) as unknown as Event;

  it("tries each fallback in turn, then gives up", () => {
    const cipher = createLogin("https://example.com/web/login");
    const image = document.createElement("img");

    expect(retryWithFaviconFallback(errorOn(image), cipher)).toBe(true);
    expect(image.src).toBe("https://example.com/web/favicon.ico");
    expect(retryWithFaviconFallback(errorOn(image), cipher)).toBe(true);
    expect(image.src).toBe("https://example.com/favicon.ico");
    expect(retryWithFaviconFallback(errorOn(image), cipher)).toBe(false);
  });

  it("starts over when the image is reused for another cipher", () => {
    const image = document.createElement("img");
    retryWithFaviconFallback(errorOn(image), createLogin("https://example.com/web/login"));

    expect(
      retryWithFaviconFallback(errorOn(image), createLogin("https://other.example/login")),
    ).toBe(true);
    expect(image.src).toBe("https://other.example/favicon.ico");
  });

  it("does nothing for a login without a website", () => {
    const image = document.createElement("img");
    expect(retryWithFaviconFallback(errorOn(image), createLogin("androidapp://com.example"))).toBe(
      false,
    );
  });
});
