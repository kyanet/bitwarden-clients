jest.mock("electron", () => ({ app: { on: jest.fn() } }));

import { KYANET_FORK_NOTE, kyanetWindowTitle } from "./kyanet-fork.main";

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
});
