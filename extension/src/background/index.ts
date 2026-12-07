import {
  apiErrorSchema,
  healthResponseSchema,
  pingResponseSchema,
  type HealthResponse,
} from "@sbc/shared";
import { browser } from "../compat/browser";
import { runInTopFrame } from "../compat/scripting";
import { collectPageSnapshot } from "../extractors/collect-page-snapshot";
import { buildActivePageResponse } from "../page/active-page";
import { buildPageMetadataResponse } from "../page/page-metadata";
import type {
  ActivePageResponse,
  CheckDuplicateRequest,
  DuplicateCheckResult,
  GetActivePageRequest,
  GetNotionSchemaRequest,
  GetPageMetadataRequest,
  GetStatusRequest,
  NotionSchemaResult,
  PageMetadataResponse,
  SavePageRequest,
  SavePageResult,
  StatusPayload,
  StatusResponse,
} from "../messages";
import { backendOriginPattern, backendUrlProblem, getSettings } from "../storage/settings";
import { toErrorMessage } from "../utils/errors";
import { checkDuplicateUrl, requestNotionSchema, savePageToNotion } from "./notion-api";
import { requestYouTubeOEmbed } from "./youtube-oembed";

const FETCH_TIMEOUT_MS = 5_000;

interface JsonResult {
  response: Response;
  body: unknown;
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<JsonResult> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  return { response, body };
}

function errorMessageFromBody(body: unknown): string | null {
  const parsed = apiErrorSchema.safeParse(body);
  return parsed.success ? parsed.data.error.message : null;
}

async function hasHostPermission(originPattern: string): Promise<boolean> {
  try {
    return await browser.permissions.contains({ origins: [originPattern] });
  } catch {
    return false;
  }
}

async function readHealth(
  backendUrl: string,
): Promise<{ health: HealthResponse | null; error: string | null }> {
  try {
    const { response, body } = await fetchJson(`${backendUrl}/health`);
    const parsed = healthResponseSchema.safeParse(body);

    if (response.ok && parsed.success) {
      return { health: parsed.data, error: null };
    }

    return {
      health: null,
      error: `Health check failed (HTTP ${response.status}).`,
    };
  } catch (error) {
    return {
      health: null,
      error: `Could not reach ${backendUrl}: ${toErrorMessage(error)}`,
    };
  }
}

async function readAuthStatus(
  backendUrl: string,
  apiToken: string,
): Promise<{ authenticated: boolean | null; error: string | null }> {
  try {
    const { response, body } = await fetchJson(`${backendUrl}/api/ping`, {
      headers: { "x-api-token": apiToken },
    });

    if (response.ok) {
      const parsed = pingResponseSchema.safeParse(body);
      return parsed.success
        ? { authenticated: true, error: null }
        : {
            authenticated: false,
            error: "The backend returned an unexpected token-check response.",
          };
    }

    if (response.status === 401) {
      return {
        authenticated: false,
        error: "The backend rejected the API token (401).",
      };
    }

    return {
      authenticated: false,
      error:
        errorMessageFromBody(body) ??
        `Token check failed (HTTP ${response.status}).`,
    };
  } catch (error) {
    return {
      authenticated: null,
      error: `Could not check the token: ${toErrorMessage(error)}`,
    };
  }
}

async function getStatus(): Promise<StatusResponse> {
  const settings = await getSettings();

  let backendOrigin: string;
  try {
    backendOrigin = new URL(settings.backendUrl).origin;
  } catch {
    return {
      ok: false,
      error: `The saved backend URL is invalid: ${settings.backendUrl}`,
    };
  }

  // Never send the token to a URL Settings would not accept (for example an
  // http:// address on another computer saved before HTTPS was required).
  const problem = backendUrlProblem(settings.backendUrl);
  if (problem) {
    return { ok: false, error: `The saved backend URL cannot be used. ${problem}` };
  }

  const hasToken = settings.apiToken.length > 0;
  const permissionGranted = await hasHostPermission(
    backendOriginPattern(settings.backendUrl),
  );

  const status: StatusPayload = {
    backendUrl: settings.backendUrl,
    backendOrigin,
    hasToken,
    permissionGranted,
    health: null,
    healthError: null,
    authenticated: null,
    authError: null,
  };

  if (!permissionGranted) {
    status.healthError = `Host access to ${backendOrigin} has not been granted.`;
    if (hasToken) {
      status.authError = "Token check skipped until host access is granted.";
    }
    return { ok: true, status };
  }

  const health = await readHealth(settings.backendUrl);
  status.health = health.health;
  status.healthError = health.error;

  if (!hasToken) {
    status.authError = "No API token saved yet. Open Settings to add one.";
    return { ok: true, status };
  }

  const auth = await readAuthStatus(settings.backendUrl, settings.apiToken);
  status.authenticated = auth.authenticated;
  status.authError = auth.error;

  return { ok: true, status };
}

function isGetStatusRequest(message: unknown): message is GetStatusRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: unknown }).type === "GET_STATUS"
  );
}

function isGetActivePageRequest(
  message: unknown,
): message is GetActivePageRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: unknown }).type === "GET_ACTIVE_PAGE"
  );
}

function isGetPageMetadataRequest(
  message: unknown,
): message is GetPageMetadataRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: unknown }).type === "GET_PAGE_METADATA"
  );
}

function isGetNotionSchemaRequest(message: unknown): message is GetNotionSchemaRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: unknown }).type === "GET_NOTION_SCHEMA"
  );
}

function isCheckDuplicateRequest(message: unknown): message is CheckDuplicateRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: unknown }).type === "CHECK_DUPLICATE" &&
    "url" in message
  );
}

function isSavePageRequest(message: unknown): message is SavePageRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: unknown }).type === "SAVE_PAGE" &&
    "page" in message
  );
}

/**
 * Saves in progress, keyed by their exact content. A second identical request
 * while the first is pending (a double click, or two open popups) shares the
 * first one's result instead of creating a second page.
 */
const savesInFlight = new Map<string, Promise<SavePageResult>>();

function savePage(page: unknown): Promise<SavePageResult> {
  const key = JSON.stringify(page);
  const pending = savesInFlight.get(key);
  if (pending) {
    return pending;
  }

  const save = getSettings()
    .then((settings) => savePageToNotion(settings, page))
    .finally(() => savesInFlight.delete(key));
  savesInFlight.set(key, save);
  return save;
}

async function getPageMetadataResponse(): Promise<PageMetadataResponse> {
  try {
    const [tab] = await browser.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });

    return await buildPageMetadataResponse(tab, {
      collectSnapshot: (tabId) => runInTopFrame(tabId, collectPageSnapshot),
      fetchYouTubeOEmbed: async (videoUrl) =>
        requestYouTubeOEmbed(await getSettings(), videoUrl),
    });
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "UNKNOWN",
        message: `Could not read the active page: ${toErrorMessage(error)}`,
      },
    };
  }
}

async function getActivePageResponse(): Promise<ActivePageResponse> {
  try {
    const tabs = await browser.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });

    return buildActivePageResponse(tabs[0]);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "UNKNOWN",
        message: `Could not read the active tab: ${toErrorMessage(error)}`,
      },
    };
  }
}

/**
 * Only the extension's own pages (the popup and settings page) may ask the
 * background to read tabs or call the backend. The extension registers no
 * content scripts, but a message from any other context (a script injected
 * into a web page, another extension) is ignored rather than trusted.
 */
function isFromExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return (
    sender.id === browser.runtime.id &&
    typeof sender.url === "string" &&
    sender.url.startsWith(browser.runtime.getURL(""))
  );
}

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!isFromExtensionPage(sender)) {
    return false;
  }

  if (isGetNotionSchemaRequest(message)) {
    void getSettings()
      .then((settings) => requestNotionSchema(settings))
      .then((response) => sendResponse(response))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: { code: "UNEXPECTED_RESPONSE", message: toErrorMessage(error) },
        } satisfies NotionSchemaResult),
      );

    return true;
  }

  if (isCheckDuplicateRequest(message)) {
    void getSettings()
      .then((settings) => checkDuplicateUrl(settings, message.url))
      .then((response) => sendResponse(response))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: { code: "UNEXPECTED_RESPONSE", message: toErrorMessage(error) },
        } satisfies DuplicateCheckResult),
      );

    return true;
  }

  if (isSavePageRequest(message)) {
    void savePage(message.page)
      .then((response) => sendResponse(response))
      .catch((error: unknown) =>
        // An unexpected failure here may have happened after the request was
        // sent, so the outcome is treated as unconfirmed.
        sendResponse({
          ok: false,
          uncertain: true,
          error: {
            code: "UNEXPECTED_RESPONSE",
            message: `The save could not be confirmed (${toErrorMessage(error)}). Check the Content Library in Notion before saving again.`,
          },
        } satisfies SavePageResult),
      );

    return true;
  }

  if (isGetPageMetadataRequest(message)) {
    void getPageMetadataResponse()
      .then((response) => sendResponse(response))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: {
            code: "UNKNOWN",
            message: toErrorMessage(error),
          },
        } satisfies PageMetadataResponse),
      );

    return true;
  }

  if (isGetActivePageRequest(message)) {
    void getActivePageResponse()
      .then((response) => sendResponse(response))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: {
            code: "UNKNOWN",
            message: toErrorMessage(error),
          },
        } satisfies ActivePageResponse),
      );

    return true;
  }

  if (!isGetStatusRequest(message)) {
    return false;
  }

  void getStatus()
    .then((response) => sendResponse(response))
    .catch((error: unknown) =>
      sendResponse({
        ok: false,
        error: toErrorMessage(error),
      } satisfies StatusResponse),
    );

  // Keep the message channel open for the asynchronous sendResponse call.
  // Chrome does not reliably accept a returned promise here.
  return true;
});
