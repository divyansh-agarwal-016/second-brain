import type {
  ActivePageResponse,
  GetActivePageRequest,
  GetPageMetadataRequest,
  GetStatusRequest,
  PageMetadataResponse,
  StatusResponse,
} from "../messages";
import { toErrorMessage } from "../utils/errors";
import { browser } from "./browser";

/**
 * Chrome 99+ and Firefox both return a promise from runtime.sendMessage.
 * The background listener still uses sendResponse + `return true`, the
 * portable way to answer asynchronously.
 */
export async function requestStatus(): Promise<StatusResponse> {
  const request: GetStatusRequest = { type: "GET_STATUS" };

  try {
    const response = (await browser.runtime.sendMessage(request)) as
      | StatusResponse
      | undefined;

    if (!response) {
      return {
        ok: false,
        error:
          "The background script did not respond. Reload the extension and try again.",
      };
    }

    return response;
  } catch (error) {
    return {
      ok: false,
      error: `Could not reach the background script: ${toErrorMessage(error)}`,
    };
  }
}

export async function requestActivePage(): Promise<ActivePageResponse> {
  const request: GetActivePageRequest = { type: "GET_ACTIVE_PAGE" };

  try {
    const response = (await browser.runtime.sendMessage(request)) as
      | ActivePageResponse
      | undefined;

    if (!response) {
      return {
        ok: false,
        error: {
          code: "UNKNOWN",
          message:
            "The background script did not respond. Reload the extension and try again.",
        },
      };
    }

    return response;
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "UNKNOWN",
        message: `Could not reach the background script: ${toErrorMessage(error)}`,
      },
    };
  }
}

export async function requestPageMetadata(): Promise<PageMetadataResponse> {
  const request: GetPageMetadataRequest = { type: "GET_PAGE_METADATA" };

  try {
    const response = (await browser.runtime.sendMessage(request)) as
      | PageMetadataResponse
      | undefined;

    if (!response) {
      return {
        ok: false,
        error: {
          code: "UNKNOWN",
          message:
            "The background script did not respond. Reload the extension and try again.",
        },
      };
    }

    return response;
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "UNKNOWN",
        message: `Could not reach the background script: ${toErrorMessage(error)}`,
      },
    };
  }
}
