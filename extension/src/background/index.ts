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
  GetActivePageRequest,
  GetPageMetadataRequest,
  GetStatusRequest,
  PageMetadataResponse,
  StatusPayload,
  StatusResponse,
} from "../messages";
import { backendOriginPattern, getSettings } from "../storage/settings";
import { toErrorMessage } from "../utils/errors";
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

browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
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
