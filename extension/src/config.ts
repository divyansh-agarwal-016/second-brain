/**
 * Values fixed when the extension is built (see scripts/build.mjs).
 *
 * A development build talks to http://localhost:3000 by default. A production
 * build must be given the hosted API URL (SBC_API_URL), which becomes the
 * default here and the only host permission in the manifest, so it contains
 * no localhost address. The user can still change the URL in Settings.
 */

declare const __SBC_BUILD_MODE__: "development" | "production";
declare const __SBC_DEFAULT_BACKEND_URL__: string;

export const BUILD_MODE: "development" | "production" = __SBC_BUILD_MODE__;

export const DEFAULT_BACKEND_URL: string = __SBC_DEFAULT_BACKEND_URL__;
