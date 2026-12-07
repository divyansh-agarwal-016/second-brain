import type { CreatePageRequest } from "@sbc/shared";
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

const NO_BACKGROUND_REPLY =
  "The background script did not respond. Reload the extension and try again.";

export async function requestNotionSchema(): Promise<NotionSchemaResult> {
  const request: GetNotionSchemaRequest = { type: "GET_NOTION_SCHEMA" };

  try {
    const response = (await browser.runtime.sendMessage(request)) as
      | NotionSchemaResult
      | undefined;

    return (
      response ?? {
        ok: false,
        error: { code: "UNEXPECTED_RESPONSE", message: NO_BACKGROUND_REPLY },
      }
    );
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "UNEXPECTED_RESPONSE",
        message: `Could not reach the background script: ${toErrorMessage(error)}`,
      },
    };
  }
}

/**
 * A missing or failed reply is a failed check, never "no duplicate". The
 * check is read-only, so nothing can have been created.
 */
export async function requestDuplicateCheck(url: string): Promise<DuplicateCheckResult> {
  const request: CheckDuplicateRequest = { type: "CHECK_DUPLICATE", url };

  try {
    const response = (await browser.runtime.sendMessage(request)) as
      | DuplicateCheckResult
      | undefined;
    return (
      response ?? {
        ok: false,
        error: { code: "UNEXPECTED_RESPONSE", message: NO_BACKGROUND_REPLY },
      }
    );
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "UNEXPECTED_RESPONSE",
        message: `Could not reach the background script: ${toErrorMessage(error)}`,
      },
    };
  }
}

/**
 * A missing or failed reply is reported as unconfirmed: the background may
 * have sent the save before the channel closed.
 */
export async function requestSavePage(page: CreatePageRequest): Promise<SavePageResult> {
  const request: SavePageRequest = { type: "SAVE_PAGE", page };
  const unconfirmed = (detail: string): SavePageResult => ({
    ok: false,
    uncertain: true,
    error: {
      code: "UNEXPECTED_RESPONSE",
      message: `${detail} The save could not be confirmed: check the Content Library in Notion before saving again.`,
    },
  });

  try {
    const response = (await browser.runtime.sendMessage(request)) as
      | SavePageResult
      | undefined;
    return response ?? unconfirmed("The background script did not respond.");
  } catch (error) {
    return unconfirmed(`Could not reach the background script: ${toErrorMessage(error)}.`);
  }
}
