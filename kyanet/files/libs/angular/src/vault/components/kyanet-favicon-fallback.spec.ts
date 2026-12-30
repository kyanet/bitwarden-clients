import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { FieldType } from "@bitwarden/common/vault/enums/field-type.enum";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import {
  getFaviconFallbacks,
  getIconCandidates,
  retryWithFaviconFallback,
} from "./kyanet-favicon-fallback";

function withIconField(cipher: CipherView, value: string): CipherView {
  const field = new FieldView();
  field.name = "icon";
  field.value = value;
  field.type = FieldType.Text;
  cipher.fields = [field];
  return cipher;
}

function createLogin(...uris: string[]): CipherView {
  const cipher = new CipherView();
  cipher.type = CipherType.Login;
  cipher.login = new LoginView();
  cipher.login.uris = uris.map((uri) => Object.assign(new LoginUriView(), { uri }));
  return cipher;
}

describe("getFaviconFallbacks (kyanet patch)", () => {
  it("looks in the login page's folder and each folder above it", () => {
    expect(getFaviconFallbacks(createLogin("https://biz.example.co.jp/web/id/login"))).toEqual([
      "https://biz.example.co.jp/web/id/favicon.ico",
      "https://biz.example.co.jp/web/favicon.ico",
      "https://biz.example.co.jp/favicon.ico",
      "https://example.co.jp/favicon.ico",
      "https://www.example.co.jp/favicon.ico",
    ]);
  });

  it("then tries the registrable domain and its www for a subdomain", () => {
    expect(getFaviconFallbacks(createLogin("https://auth.example.com/"))).toEqual([
      "https://auth.example.com/favicon.ico",
      "https://example.com/favicon.ico",
      "https://www.example.com/favicon.ico",
    ]);
  });

  it("does not repeat the login's own host", () => {
    expect(getFaviconFallbacks(createLogin("https://www.example.com/login"))).toEqual([
      "https://www.example.com/favicon.ico",
      "https://example.com/favicon.ico",
    ]);
  });

  it("does not guess a domain for an IP address", () => {
    expect(getFaviconFallbacks(createLogin("https://192.168.1.10/admin/login"))).toEqual([
      "https://192.168.1.10/admin/favicon.ico",
      "https://192.168.1.10/favicon.ico",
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

  it.each(["example.com", "https://example.onion/login", "androidapp://example", ""])(
    "has no fallbacks for %p",
    (uri) => {
      expect(getFaviconFallbacks(createLogin(uri))).toEqual([]);
    },
  );
});

describe("getFaviconFallbacks for apps (kyanet patch)", () => {
  it("looks at the root of the website guessed from an Android app's ID", () => {
    expect(getFaviconFallbacks(createLogin("androidapp://jp.co.example.web21sp"))).toEqual([
      "https://example.co.jp/favicon.ico",
      "https://www.example.co.jp/favicon.ico",
    ]);
  });
});

describe("getFaviconFallbacks for logins with several URIs (kyanet patch)", () => {
  it("tries every website in order, then the apps, without repeating a URL", () => {
    const cipher = createLogin(
      "androidapp://com.example.app",
      "https://a.example/login",
      "https://a.example/other",
      "https://b.example/",
    );
    expect(getFaviconFallbacks(cipher)).toEqual([
      "https://a.example/favicon.ico",
      "https://b.example/favicon.ico",
      "https://example.com/favicon.ico",
      "https://www.example.com/favicon.ico",
    ]);
  });

  it("stops at the fifth URI", () => {
    const uris = [1, 2, 3, 4, 5, 6].map((i) => `https://site${i}.example/`);
    expect(getFaviconFallbacks(createLogin(...uris))).toHaveLength(5);
  });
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
    expect(retryWithFaviconFallback(errorOn(image), createLogin("androidapp://example"))).toBe(
      false,
    );
  });
});

describe("getIconCandidates (kyanet patch)", () => {
  it("tries the icon field's image first, then the favicon fallbacks", () => {
    const cipher = withIconField(
      createLogin("https://example.com/web/login"),
      "https://example.com/web/favicon.ico",
    );
    expect(getIconCandidates(cipher)).toEqual([
      "https://example.com/web/favicon.ico",
      "https://example.com/favicon.ico",
    ]);
  });

  it("leaves out an icon field that names a site", () => {
    const cipher = withIconField(createLogin("https://example.com/login"), "example.org");
    expect(getIconCandidates(cipher)).toEqual(["https://example.com/favicon.ico"]);
  });
});

describe("retryWithFaviconFallback in the desktop app (kyanet patch)", () => {
  const errorOn = (image: HTMLImageElement) => ({ target: image }) as unknown as Event;
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  let fetchIcon: jest.Mock;

  beforeEach(() => {
    fetchIcon = jest.fn();
    (globalThis as any).kyanetIcons = { fetch: fetchIcon };
  });

  afterEach(() => {
    delete (globalThis as any).kyanetIcons;
  });

  it("shows the first candidate that the main process could fetch", async () => {
    fetchIcon.mockImplementation(async (url: string) =>
      url === "https://example.com/web/favicon.ico" ? "data:image/x-icon;base64,AQID" : null,
    );
    const image = document.createElement("img");

    expect(
      retryWithFaviconFallback(errorOn(image), createLogin("https://example.com/web/id/login")),
    ).toBe(true);
    await flush();

    expect(fetchIcon.mock.calls.map(([url]) => url)).toEqual([
      "https://example.com/web/id/favicon.ico",
      "https://example.com/web/favicon.ico",
    ]);
    expect(image.src).toBe("data:image/x-icon;base64,AQID");
  });

  it("fires the error again when nothing could be fetched, then gives up", async () => {
    fetchIcon.mockResolvedValue(null);
    const cipher = createLogin("https://example.com/login");
    const image = document.createElement("img");
    const onError = jest.fn(() => retryWithFaviconFallback(errorOn(image), cipher));
    image.addEventListener("error", onError);

    expect(retryWithFaviconFallback(errorOn(image), cipher)).toBe(true);
    await flush();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveReturnedWith(false);
  });

  it("ignores repeated errors while fetching", () => {
    fetchIcon.mockReturnValue(new Promise(() => {}));
    const cipher = createLogin("https://example.com/login");
    const image = document.createElement("img");

    retryWithFaviconFallback(errorOn(image), cipher);
    expect(retryWithFaviconFallback(errorOn(image), cipher)).toBe(true);
    expect(fetchIcon).toHaveBeenCalledTimes(1);
  });

  it("does not use anything but an image data URI", async () => {
    fetchIcon.mockResolvedValue("javascript:alert(1)");
    const image = document.createElement("img");

    retryWithFaviconFallback(errorOn(image), createLogin("https://example.com/login"));
    await flush();

    expect(image.src).not.toContain("javascript");
  });
});
