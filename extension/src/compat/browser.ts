/**
 * The only module that knows a browser namespace exists.
 *
 * Firefox exposes `browser` (promise-native). Chrome exposes `chrome`, which
 * returns promises for the APIs used here in MV3 (Chrome 114+). The two are
 * API-compatible for this extension's calls, so the rest of the app imports
 * this single object.
 */
type WebExtensionApi = typeof chrome;

const globalScope = globalThis as typeof globalThis & {
  browser?: WebExtensionApi;
  chrome?: WebExtensionApi;
};

const api = globalScope.browser ?? globalScope.chrome;

if (!api) {
  throw new Error("WebExtension APIs are unavailable in this context.");
}

export const browser: WebExtensionApi = api;
