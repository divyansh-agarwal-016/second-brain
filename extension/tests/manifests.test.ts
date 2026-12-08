import { describe, expect, it } from "vitest";
import chromeSource from "../manifests/manifest.chrome.json?raw";
import firefoxSource from "../manifests/manifest.firefox.json?raw";

type Manifest = Record<string, unknown> & {
  browser_specific_settings?: { gecko?: Record<string, unknown> };
};

const chrome = JSON.parse(chromeSource) as Manifest;
const firefox = JSON.parse(firefoxSource) as Manifest;

describe("manifests", () => {
  it("declare the same extension in both browsers", () => {
    for (const key of [
      "manifest_version",
      "name",
      "version",
      "description",
      "permissions",
      "host_permissions",
      "optional_host_permissions",
      "action",
      "options_ui",
      "icons",
    ]) {
      expect(firefox[key], key).toEqual(chrome[key]);
    }
  });

  it("request only storage, activeTab and scripting", () => {
    expect(chrome.permissions).toEqual(["storage", "activeTab", "scripting"]);
  });

  // Permanent once uploaded to addons.mozilla.org: never change it.
  it("keep the permanent Firefox add-on ID", () => {
    expect(firefox.browser_specific_settings?.gecko?.id).toBe(
      "second-brain-capture@divyansh-agarwal-016.github.io",
    );
  });

  // Mozilla's categories: browsingActivity = URLs of pages visited; websiteContent
  // = text on the page (the title); authenticationInfo = credentials (the API
  // token sent to the user's backend). These must match docs/store/ disclosures.
  it("declare Firefox data collection matching what Save transmits", () => {
    const gecko = firefox.browser_specific_settings?.gecko;
    expect(gecko?.data_collection_permissions).toEqual({
      required: ["browsingActivity", "websiteContent", "authenticationInfo"],
    });
  });
});
