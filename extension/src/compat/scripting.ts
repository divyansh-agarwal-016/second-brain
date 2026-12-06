import { browser } from "./browser";

/**
 * Runs a self-contained function in the top frame of a tab and returns its
 * raw result.
 *
 * - Top frame only: `target` names the tab without `allFrames`/`frameIds`.
 * - Default isolated world: `world` is omitted, so the page's own scripts
 *   cannot see or tamper with the injected function.
 * - Access comes from the `activeTab` grant made when the user opens the
 *   popup; no host permission is needed for the page.
 *
 * Chrome rejects the promise when injection fails. Firefox can instead
 * resolve with an `error` on the frame's result. Both are turned into a
 * thrown error here so callers handle one shape.
 *
 * The result is returned as `unknown`: it was produced inside a web page and
 * must be validated before use.
 */
export async function runInTopFrame(
  tabId: number,
  func: () => unknown,
): Promise<unknown> {
  const results = (await browser.scripting.executeScript({
    target: { tabId },
    func,
  })) as Array<{ frameId?: number; result?: unknown; error?: unknown }> | undefined;

  if (!Array.isArray(results) || results.length === 0) {
    return undefined;
  }

  const topFrame = results.find((entry) => entry.frameId === 0) ?? results[0];

  if (topFrame && "error" in topFrame && topFrame.error !== undefined) {
    const error = topFrame.error;
    throw error instanceof Error
      ? error
      : new Error(typeof error === "string" ? error : "Script injection failed.");
  }

  return topFrame?.result;
}
