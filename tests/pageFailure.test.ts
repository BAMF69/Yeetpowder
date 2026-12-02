import { describe, expect, it } from "vitest";
import { isExtensionFailure } from "../src/core/pageFailure";

const chromeSource = "chrome-extension://nkbihfbeogaeaoehlefnkodbefgpgknn/scripts/inpage.js:9:5361";
const gameSource = "https://yeetpowder.example/assets/index.js:21:32";

describe("browser extension failures", () => {
  it.each([
    `i: Failed to connect to MetaMask\n    at Object.connect (${chromeSource})`,
    `Error: Failed to connect\n    at async ${chromeSource}`,
    `connect@moz-extension://abcd/inpage.js:9:8\nstart@${gameSource}`,
    `@safari-web-extension://abcd/inpage.js:9:8`,
  ])("recognizes an extension as the first stack source in %s", (stack) => {
    expect(isExtensionFailure({ stack })).toBe(true);
  });

  it("uses the error event filename when the stack is missing", () => {
    expect(isExtensionFailure(undefined, chromeSource)).toBe(true);
  });

  it("keeps a game failure with an extension caller or conflicting source", () => {
    const gameFailure = { stack: `Error\n    at start (${gameSource})\n    at call (${chromeSource})` };
    expect(isExtensionFailure(gameFailure)).toBe(false);
    expect(isExtensionFailure(gameFailure, chromeSource)).toBe(false);
    expect(isExtensionFailure({ stack: `at ${chromeSource}` }, gameSource)).toBe(false);
    expect(isExtensionFailure({ stack: `at ${gameSource}?source=${chromeSource}` })).toBe(false);
  });

  it("keeps unattributed failures and ignores frame-shaped text in an error message", () => {
    expect(isExtensionFailure(`Failed to connect to MetaMask at ${chromeSource}`)).toBe(false);
    expect(isExtensionFailure({ stack: `at <anonymous>\n    at ${chromeSource}` })).toBe(false);
    const reason = new Error(`Example frame\n    at ${chromeSource}`);
    reason.stack = `${reason}\n    at ${gameSource}`;
    expect(isExtensionFailure(reason)).toBe(false);
  });
});
