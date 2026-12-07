import { describe, expect, it, vi } from "vitest";
import type { CreatePageRequest } from "@sbc/shared";
import type { DuplicateCheckResult, SavePageResult } from "../../src/messages";
import {
  buildSaveRequest,
  choiceOptionsFromSchema,
  createSaveController,
  defaultChoices,
  errorHint,
  mergeChoices,
  safeNotionUrl,
  type ChoiceOptions,
  type SaveState,
} from "../../src/popup/save-form";
import { CONTENT_LIBRARY_OPTIONS, makeNotionSchema, selectProperty } from "../fixtures/notion";

const OPTIONS: ChoiceOptions = {
  type: CONTENT_LIBRARY_OPTIONS.Type,
  status: CONTENT_LIBRARY_OPTIONS.Status,
  category: CONTENT_LIBRARY_OPTIONS.Category,
  nextAction: CONTENT_LIBRARY_OPTIONS["Next Action"],
};

const PAGE_URL = "https://www.notion.so/Test-11111111222243338444555555555555";

const validInput = {
  title: "How X works",
  url: "https://example.com/x",
  whySaved: "Useful background.",
  choices: { type: "Blog", status: "Later", category: "Tech", nextAction: "Read & Summarize" },
};

describe("choiceOptionsFromSchema", () => {
  it("reads every dropdown's options from the live schema, in Notion's order", () => {
    expect(choiceOptionsFromSchema(makeNotionSchema())).toEqual({ ok: true, options: OPTIONS });
  });

  it("uses whatever options Notion returns, not a fixed list", () => {
    const result = choiceOptionsFromSchema(
      makeNotionSchema({ Category: selectProperty("Category", ["Science", "Life"]) }),
    );

    expect(result).toMatchObject({ ok: true, options: { category: ["Science", "Life"] } });
  });

  it("never offers Rating", () => {
    const result = choiceOptionsFromSchema(makeNotionSchema());

    expect(Object.keys(result.ok ? result.options : {})).toEqual(["type", "status", "category", "nextAction"]);
  });

  it("accepts Notion status and multi-select properties", () => {
    const result = choiceOptionsFromSchema(
      makeNotionSchema({
        Status: { ...selectProperty("Status", ["Later"]), type: "status" },
        Category: { ...selectProperty("Category", ["Tech"]), type: "multi_select" },
      }),
    );

    expect(result).toMatchObject({ ok: true, options: { status: ["Later"], category: ["Tech"] } });
  });

  it("explains missing, non-choice and empty properties", () => {
    const result = choiceOptionsFromSchema(
      makeNotionSchema({
        Category: null,
        "Next Action": { id: "n", name: "Next Action", type: "rich_text" },
        Status: selectProperty("Status", []),
      }),
    );

    expect(result).toEqual({
      ok: false,
      problems: [
        '"Status" has no options in Notion.',
        'The Content Library has no "Category" property.',
        '"Next Action" is a rich_text property, not a choice.',
      ],
    });
  });
});

describe("defaultChoices", () => {
  it("selects the suggested type and Later when Notion has them", () => {
    expect(defaultChoices(OPTIONS, "Video")).toEqual({
      type: "Video",
      status: "Later",
      category: "",
      nextAction: "",
    });
  });

  it("leaves Type empty when the suggestion is not a live option", () => {
    expect(defaultChoices({ ...OPTIONS, type: ["Paper", "Book"] }, "Video").type).toBe("");
    expect(defaultChoices(OPTIONS, null).type).toBe("");
  });

  it("does not substitute another Status when Later is missing", () => {
    expect(defaultChoices({ ...OPTIONS, status: ["Current", "Done"] }, "Blog").status).toBe("");
  });

  it("never preselects Category or Next Action", () => {
    const defaults = defaultChoices({ ...OPTIONS, category: ["Only"], nextAction: ["Only"] }, "Blog");

    expect(defaults.category).toBe("");
    expect(defaults.nextAction).toBe("");
  });
});

describe("mergeChoices", () => {
  it("keeps still-valid choices and falls back to defaults for the rest", () => {
    const defaults = defaultChoices(OPTIONS, "Blog");

    expect(
      mergeChoices(
        { type: "Book", status: "Removed", category: "Tech", nextAction: "" },
        OPTIONS,
        defaults,
      ),
    ).toEqual({ type: "Book", status: "Later", category: "Tech", nextAction: "" });
  });
});

describe("buildSaveRequest", () => {
  it("builds exactly the shared request payload", () => {
    expect(buildSaveRequest(validInput, OPTIONS)).toEqual({
      ok: true,
      request: {
        title: "How X works",
        url: "https://example.com/x",
        type: "Blog",
        status: "Later",
        category: "Tech",
        nextAction: "Read & Summarize",
        whySaved: "Useful background.",
      },
    });
  });

  it("trims text and omits a blank Why Saved?", () => {
    const result = buildSaveRequest(
      { ...validInput, title: "  How   X works ", url: " https://example.com/x ", whySaved: "   " },
      OPTIONS,
    );

    expect(result.ok && result.request).toEqual({
      title: "How X works",
      url: "https://example.com/x",
      type: "Blog",
      status: "Later",
      category: "Tech",
      nextAction: "Read & Summarize",
    });
  });

  it("never includes Rating", () => {
    const result = buildSaveRequest(validInput, OPTIONS);

    expect(result.ok && Object.keys(result.request)).not.toContain("rating");
  });

  it("requires every choice", () => {
    const result = buildSaveRequest(
      { ...validInput, choices: { type: "", status: "", category: "", nextAction: "" } },
      OPTIONS,
    );

    expect(result).toEqual({
      ok: false,
      errors: {
        type: "Choose a Type.",
        status: "Choose a Status.",
        category: "Choose a Category.",
        nextAction: "Choose a Next Action.",
      },
    });
  });

  it("rejects a choice that is not a live option", () => {
    const result = buildSaveRequest(
      { ...validInput, choices: { ...validInput.choices, category: "Science" } },
      OPTIONS,
    );

    expect(result).toEqual({
      ok: false,
      errors: { category: '"Science" is not a Category option in Notion.' },
    });
  });

  it("checks the edited title and URL", () => {
    const result = buildSaveRequest({ ...validInput, title: " ", url: "example.com/x" }, OPTIONS);

    expect(result).toEqual({
      ok: false,
      errors: { title: "Enter a title.", url: "Enter a complete http:// or https:// URL." },
    });
  });

  it("limits Why Saved? to Notion's 2000 characters", () => {
    expect(buildSaveRequest({ ...validInput, whySaved: "x".repeat(2000) }, OPTIONS).ok).toBe(true);
    expect(buildSaveRequest({ ...validInput, whySaved: "x".repeat(2001) }, OPTIONS)).toMatchObject({
      ok: false,
      errors: { whySaved: "Keep this under 2000 characters." },
    });
  });
});

describe("safeNotionUrl", () => {
  it.each([
    PAGE_URL,
    "https://notion.so/abc",
    "https://myteam.notion.site/Page-abc",
    // The default port, written out, is the same address.
    "https://www.notion.so:443/abc",
  ])("accepts %s", (url) => {
    expect(safeNotionUrl(url)).toBe(new URL(url).href);
  });

  it.each([
    "http://www.notion.so/abc",
    "https://notion.so.evil.example/abc",
    "https://evilnotion.so/abc",
    "javascript:alert(1)",
    "not a url",
    // Audit B13: credentials and custom ports.
    "https://user:pass@www.notion.so/abc",
    "https://evil.example@www.notion.so/abc",
    "https://www.notion.so:8443/abc",
  ])("rejects %s", (url) => {
    expect(safeNotionUrl(url)).toBeNull();
  });
});

describe("errorHint", () => {
  it("adds nothing when the message already points to Settings (audit B6: no repetition)", () => {
    expect(errorHint("UNAUTHORIZED")).toBeNull();
    expect(errorHint("NOT_CONFIGURED")).toBeNull();
    expect(errorHint("UNAUTHORIZED", "reloadOptions")).toBeNull();
    expect(errorHint("NOT_CONFIGURED", "reloadOptions")).toBeNull();
  });

  it("suggests reloading options after an unknown option", () => {
    expect(errorHint("UNKNOWN_OPTION")).toMatch(/Reload the options/);
  });

  it("names Save to Notion after a failed save", () => {
    expect(errorHint("NOTION_ERROR")).toBe("Choose Save to Notion to try again.");
    expect(errorHint("UNEXPECTED_RESPONSE")).toBe("Choose Save to Notion to try again.");
    expect(errorHint("RATE_LIMITED")).toBe("Wait a moment, then choose Save to Notion again.");
    // The message already says to check the Content Library before saving again.
    expect(errorHint("BACKEND_UNAVAILABLE")).toBeNull();
  });

  it("names Reload options, never Save, when the options failed to load (audit B6)", () => {
    for (const code of ["NOTION_ERROR", "UNEXPECTED_RESPONSE", "RATE_LIMITED", "BACKEND_UNAVAILABLE"] as const) {
      const hint = errorHint(code, "reloadOptions");
      expect(hint).toMatch(/Reload options/);
      expect(hint).not.toMatch(/Save/);
    }
  });
});

describe("createSaveController", () => {
  const request: CreatePageRequest = {
    title: "How X works",
    url: "https://example.com/x",
    type: "Blog",
    status: "Later",
    category: "Tech",
    nextAction: "Read & Summarize",
  };

  function setup(results: Array<SavePageResult | Error>) {
    const states: SaveState["kind"][] = [];
    const send = vi.fn(async (_request: CreatePageRequest): Promise<SavePageResult> => {
      const next = results.shift();
      if (!next) throw new Error("No more results");
      if (next instanceof Error) throw next;
      return next;
    });
    const controller = createSaveController(send, (state) => states.push(state.kind));
    return { controller, send, states };
  }

  const saved: SavePageResult = { ok: true, page: { id: "p1", url: PAGE_URL } };

  it("goes from saving to saved and exposes the Notion URL", async () => {
    const { controller, send, states } = setup([saved]);

    await controller.submit(request);

    expect(send).toHaveBeenCalledExactlyOnceWith(request);
    expect(states).toEqual(["saving", "saved"]);
    expect(controller.state).toEqual({ kind: "saved", pageUrl: PAGE_URL });
  });

  it("does not offer a link that is not a Notion URL", async () => {
    const { controller } = setup([{ ok: true, page: { id: "p1", url: "https://evil.example/x" } }]);

    await controller.submit(request);

    expect(controller.state).toEqual({ kind: "saved", pageUrl: null });
  });

  it("ignores a second submit while saving", async () => {
    let finish!: (result: SavePageResult) => void;
    const send = vi.fn(() => new Promise<SavePageResult>((resolve) => (finish = resolve)));
    const controller = createSaveController(send, () => {});

    const first = controller.submit(request);
    expect(controller.canSubmit()).toBe(false);
    await controller.submit(request);
    await controller.submit(request);
    finish(saved);
    await first;

    expect(send).toHaveBeenCalledOnce();
  });

  it("does not resubmit a completed save until reset", async () => {
    const { controller, send } = setup([saved, saved]);

    await controller.submit(request);
    await controller.submit(request);
    expect(send).toHaveBeenCalledOnce();

    controller.reset();
    expect(controller.state.kind).toBe("idle");
    await controller.submit(request);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("allows a deliberate retry after a definite error", async () => {
    const { controller, send } = setup([
      { ok: false, uncertain: false, error: { code: "BACKEND_UNAVAILABLE", message: "Down." } },
      saved,
    ]);

    await controller.submit(request);
    expect(controller.state).toEqual({ kind: "error", code: "BACKEND_UNAVAILABLE", message: "Down." });
    expect(controller.canSubmit()).toBe(true);
    // Nothing is resent automatically.
    expect(send).toHaveBeenCalledOnce();

    await controller.submit(request);
    expect(controller.state.kind).toBe("saved");
  });

  it.each([
    ["UNAUTHORIZED", "The backend rejected the API token."],
    ["VALIDATION", "Invalid page details. url: required."],
    ["UNKNOWN_OPTION", 'Status "In progress" is not an option.'],
    ["NOTION_ERROR", "The integration is not allowed to add pages."],
    ["RATE_LIMITED", "Notion's rate limit was reached."],
  ] as const)("reports a %s error and allows a retry", async (code, message) => {
    const { controller } = setup([{ ok: false, uncertain: false, error: { code, message } }]);

    await controller.submit(request);

    expect(controller.state).toEqual({ kind: "error", code, message });
    expect(controller.canSubmit()).toBe(true);
  });

  it("blocks saving after an unconfirmed outcome until the user resets", async () => {
    const { controller, send } = setup([
      { ok: false, uncertain: true, error: { code: "NOTION_ERROR", message: "Could not be confirmed." } },
      saved,
    ]);

    await controller.submit(request);
    expect(controller.state).toEqual({ kind: "uncertain", message: "Could not be confirmed." });
    expect(controller.canSubmit()).toBe(false);

    await controller.submit(request);
    expect(send).toHaveBeenCalledOnce();

    controller.reset();
    await controller.submit(request);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("treats a failed send as unconfirmed", async () => {
    const { controller } = setup([new Error("Port closed")]);

    await controller.submit(request);

    expect(controller.state.kind).toBe("uncertain");
    expect(controller.canSubmit()).toBe(false);
  });

  it("clears an error on reset", async () => {
    const { controller } = setup([
      { ok: false, uncertain: false, error: { code: "RATE_LIMITED", message: "Slow." } },
    ]);

    await controller.submit(request);
    controller.reset();

    expect(controller.state.kind).toBe("idle");
  });
});

describe("defaultChoices with remembered preferences", () => {
  it("restores remembered Type, Category and Next Action", () => {
    expect(
      defaultChoices(OPTIONS, "Blog", {
        type: "Book",
        category: "Non-Tech",
        nextAction: "Notes in Obsidian",
      }),
    ).toEqual({ type: "Book", status: "Later", category: "Non-Tech", nextAction: "Notes in Obsidian" });
  });

  it("prefers the remembered Type over the extractor's suggestion", () => {
    expect(defaultChoices(OPTIONS, "Video", { type: "Book" }).type).toBe("Book");
  });

  it("falls back to the suggestion when the remembered Type no longer exists", () => {
    expect(defaultChoices(OPTIONS, "Video", { type: "Tutorial" }).type).toBe("Video");
  });

  it("leaves Type empty when neither the preference nor the suggestion exists", () => {
    expect(defaultChoices(OPTIONS, "Shorts", { type: "Tutorial" }).type).toBe("");
  });

  it("ignores obsolete Category and Next Action preferences without substituting", () => {
    const defaults = defaultChoices(OPTIONS, "Blog", { category: "Science", nextAction: "Skim" });

    expect(defaults.category).toBe("");
    expect(defaults.nextAction).toBe("");
  });

  it("keeps Status at Later regardless of anything remembered", () => {
    const remembered = { type: "Blog", status: "Done" } as unknown as Record<string, string>;

    expect(defaultChoices(OPTIONS, "Blog", remembered).status).toBe("Later");
    expect(defaultChoices({ ...OPTIONS, status: ["Current"] }, "Blog", remembered).status).toBe("");
  });

  it("matches option names exactly", () => {
    expect(defaultChoices(OPTIONS, null, { category: "tech" }).category).toBe("");
  });
});

describe("createSaveController with duplicate checking", () => {
  const request: CreatePageRequest = {
    title: "How X works",
    url: "https://example.com/x",
    type: "Blog",
    status: "Later",
    category: "Tech",
    nextAction: "Read & Summarize",
  };
  const EXISTING = { id: "e1", url: PAGE_URL, title: "Already saved" };
  const saved: SavePageResult = { ok: true, page: { id: "p2", url: PAGE_URL } };
  const noDuplicate: DuplicateCheckResult = { ok: true, duplicate: null };
  const duplicate: DuplicateCheckResult = { ok: true, duplicate: EXISTING };

  function setup(checks: Array<DuplicateCheckResult | Error>, saves: SavePageResult[] = [saved]) {
    const states: SaveState[] = [];
    const order: string[] = [];
    const check = vi.fn(async (_url: string): Promise<DuplicateCheckResult> => {
      order.push("check");
      const next = checks.shift();
      if (!next) throw new Error("No more checks");
      if (next instanceof Error) throw next;
      return next;
    });
    const send = vi.fn(async (_request: CreatePageRequest): Promise<SavePageResult> => {
      order.push("save");
      const next = saves.shift();
      if (!next) throw new Error("No more saves");
      return next;
    });
    const controller = createSaveController(send, (state) => states.push(state), check);
    return { controller, check, send, states, order, kinds: () => states.map((s) => s.kind) };
  }

  it("checks for a duplicate before saving", async () => {
    const { controller, check, send, order, kinds } = setup([noDuplicate]);

    await controller.submit(request);

    expect(order).toEqual(["check", "save"]);
    expect(check).toHaveBeenCalledWith(request.url);
    expect(kinds()).toEqual(["checking", "saving", "saved"]);
    expect(send).toHaveBeenCalledWith(request);
  });

  it("never sends allowDuplicate from a normal submit", async () => {
    const { controller, send } = setup([noDuplicate]);

    await controller.submit({ ...request, allowDuplicate: true });

    expect(send.mock.calls[0]![0]).not.toHaveProperty("allowDuplicate");
  });

  it("shows a warning with the existing page and does not save", async () => {
    const { controller, send, states } = setup([duplicate]);

    await controller.submit(request);

    expect(states.at(-1)).toEqual({
      kind: "duplicate",
      existing: { title: "Already saved", pageUrl: PAGE_URL },
    });
    expect(send).not.toHaveBeenCalled();
    expect(controller.canSubmit()).toBe(false);
  });

  it("refuses to offer an unsafe link for Open Existing", async () => {
    for (const url of ["javascript:alert(1)", "https://evil.example/notion.so", "http://www.notion.so/x", "data:text/html,x"]) {
      const { controller } = setup([{ ok: true, duplicate: { ...EXISTING, url } }]);
      await controller.submit(request);
      expect(controller.state).toMatchObject({ kind: "duplicate", existing: { pageUrl: null } });
    }
  });

  it("cannot bypass the warning by submitting again", async () => {
    const { controller, check, send } = setup([duplicate]);

    await controller.submit(request);
    await controller.submit(request);
    await controller.submit({ ...request, allowDuplicate: true });

    expect(check).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
    expect(controller.state.kind).toBe("duplicate");
  });

  it("Save Anyway saves the checked request once, with allowDuplicate: true", async () => {
    const { controller, send, kinds } = setup([duplicate]);

    await controller.submit(request);
    const first = controller.saveAnyway();
    await controller.saveAnyway(); // a double click
    await first;

    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith({ ...request, allowDuplicate: true });
    expect(kinds()).toEqual(["checking", "duplicate", "saving", "saved"]);
  });

  it("Save Anyway does nothing without a duplicate warning", async () => {
    const { controller, send } = setup([noDuplicate]);

    await controller.saveAnyway();
    await controller.submit(request);
    await controller.saveAnyway();

    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]![0]).not.toHaveProperty("allowDuplicate");
  });

  it("Cancel returns to editing and forgets the warned request", async () => {
    const { controller, send } = setup([duplicate, noDuplicate]);

    await controller.submit(request);
    controller.reset();
    expect(controller.state.kind).toBe("idle");

    await controller.saveAnyway();
    expect(send).not.toHaveBeenCalled();

    const edited = { ...request, url: "https://example.com/y" };
    await controller.submit(edited);
    expect(send).toHaveBeenCalledWith(edited);
  });

  it.each([
    ["a failed check", { ok: false, error: { code: "NOTION_ERROR", message: "Could not check for duplicates." } } as DuplicateCheckResult],
    ["an unreachable backend", { ok: false, error: { code: "BACKEND_UNAVAILABLE", message: "Could not reach the backend." } } as DuplicateCheckResult],
    ["a thrown error", new Error("channel closed")],
  ])("does not save after %s, and allows a retry", async (_label, failure) => {
    const { controller, send, states } = setup([failure, noDuplicate]);

    await controller.submit(request);

    expect(send).not.toHaveBeenCalled();
    const state = states.at(-1)!;
    expect(state.kind).toBe("error");
    expect(state.kind === "error" && state.message).toMatch(/Could not check.*nothing was saved/);
    expect(controller.canSubmit()).toBe(true);

    await controller.submit(request);
    expect(send).toHaveBeenCalledOnce();
    expect(controller.state.kind).toBe("saved");
  });

  it("shows the warning when the backend finds a duplicate added since the check", async () => {
    const { controller, send } = setup(
      [noDuplicate],
      [
        { ok: false, uncertain: false, error: { code: "DUPLICATE", message: "Already saved." }, existingPage: EXISTING },
        saved,
      ],
    );

    await controller.submit(request);
    expect(controller.state).toMatchObject({ kind: "duplicate", existing: { title: "Already saved" } });

    await controller.saveAnyway();
    expect(send).toHaveBeenLastCalledWith({ ...request, allowDuplicate: true });
    expect(controller.state.kind).toBe("saved");
  });

  it("ignores submits, Save Anyway and resets while checking", async () => {
    let finish!: (result: DuplicateCheckResult) => void;
    const send = vi.fn(async (): Promise<SavePageResult> => saved);
    const check = vi.fn(() => new Promise<DuplicateCheckResult>((resolve) => (finish = resolve)));
    const controller = createSaveController(send, () => {}, check);

    const first = controller.submit(request);
    expect(controller.state.kind).toBe("checking");
    expect(controller.canSubmit()).toBe(false);
    await controller.submit(request);
    await controller.saveAnyway();
    controller.reset();
    expect(controller.state.kind).toBe("checking");

    finish(noDuplicate);
    await first;
    expect(check).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledOnce();
  });

  it("keeps the unconfirmed state and never resends", async () => {
    const { controller, send } = setup(
      [noDuplicate],
      [{ ok: false, uncertain: true, error: { code: "NOTION_ERROR", message: "Could not be confirmed." } }],
    );

    await controller.submit(request);
    await controller.submit(request);
    await controller.saveAnyway();

    expect(send).toHaveBeenCalledOnce();
    expect(controller.state.kind).toBe("uncertain");
  });

  it("checks again after Enable saving again, so a just-saved page is caught", async () => {
    const { controller, send } = setup([noDuplicate, duplicate]);

    await controller.submit(request);
    controller.reset();
    await controller.submit(request);

    expect(send).toHaveBeenCalledOnce();
    expect(controller.state.kind).toBe("duplicate");
  });
});
