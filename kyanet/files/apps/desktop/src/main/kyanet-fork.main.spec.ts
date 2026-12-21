jest.mock("electron", () => ({ app: { on: jest.fn() } }));

import { KYANET_FORK_NOTE, kyanetVersionLabel, kyanetWindowTitle } from "./kyanet-fork.main";

describe("kyanet fork marks", () => {
  it("adds the fork to a window title once", () => {
    expect(kyanetWindowTitle("Bitwarden")).toBe("Bitwarden (kyanet/bitwarden-clients fork)");
    expect(kyanetWindowTitle(kyanetWindowTitle("Bitwarden"))).toBe(
      "Bitwarden (kyanet/bitwarden-clients fork)",
    );
  });

  it("names the fork's repository in About", () => {
    expect(KYANET_FORK_NOTE).toContain("https://github.com/kyanet/bitwarden-clients");
  });

  it("says which build a version is", () => {
    expect(kyanetVersionLabel("2026.11.206")).toBe(
      "2026.11.206 (kyanet build 6 of official 2026.11.2)",
    );
    expect(kyanetVersionLabel("2026.12.1105")).toBe(
      "2026.12.1105 (kyanet build 5 of official 2026.12.11)",
    );
    expect(kyanetVersionLabel("2026.11.2")).toBe("2026.11.2");
  });
});
