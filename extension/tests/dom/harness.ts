import { vi } from "vitest";
import type { PageInfo } from "../../src/page/page-info";
import type { PageMetadata } from "../../src/extractors/types";
import type {
  ActivePageResponse,
  DuplicateCheckResult,
  NotionSchemaResult,
  PageMetadataResponse,
  SavePageResult,
  StatusPayload,
  StatusResponse,
} from "../../src/messages";
import { makeNotionSchema } from "../fixtures/notion";
import optionsHtml from "../../src/options/options.html?raw";
import popupHtml from "../../src/popup/popup.html?raw";

/**
 * Runs the real popup or settings page in happy-dom: the page's own HTML, its
 * own script, and a fake WebExtension API standing in for the browser and the
 * background script. Each load re-imports the script, as opening the popup
 * again does.
 */

export const ARTICLE_URL = "https://blog.example.com/posts/how-x-works";
export const NOTION_PAGE_URL = "https://www.notion.so/How-X-works-0123456789abcdef0123456789abcdef";

type Handler = (message: Record<string, unknown>) => unknown;

export interface FakeBrowser {
  /** storage.local contents. */
  store: Record<string, unknown>;
  /** Background replies by message type; replace one to change a reply. */
  background: Record<string, Handler>;
  /** Every message the page sent, in order. */
  sent: Array<Record<string, unknown>>;
  permissions: {
    granted: Set<string>;
    /** What permissions.request answers. */
    answer: boolean | (() => Promise<boolean>);
    requests: string[][];
  };
  storageFailures: { get: boolean; set: boolean; remove: boolean };
  openOptionsPage: ReturnType<typeof vi.fn>;
  api: unknown;
}

export function healthyStatus(overrides: Partial<StatusPayload> = {}): StatusResponse {
  return {
    ok: true,
    status: {
      backendUrl: "http://localhost:3000",
      backendOrigin: "http://localhost:3000",
      hasToken: true,
      permissionGranted: true,
      health: { ok: true, service: "second-brain-capture-api", version: "0.1.0" },
      healthError: null,
      authenticated: true,
      authError: null,
      ...overrides,
    },
  };
}

export function articlePage(overrides: Partial<PageInfo> = {}): ActivePageResponse {
  return {
    ok: true,
    page: {
      url: ARTICLE_URL,
      title: "How X works | Example Blog",
      hostname: "blog.example.com",
      site: "generic",
      supported: true,
      unsupportedReason: null,
      ...overrides,
    },
  };
}

export function articleMetadata(overrides: Partial<PageMetadata> = {}): PageMetadataResponse {
  return {
    ok: true,
    extractor: "generic",
    snapshotSource: "page",
    metadata: {
      title: "How X Works",
      url: ARTICLE_URL,
      type: "Blog",
      description: "A walk through X.",
      thumbnailUrl: null,
      publication: "Example Blog",
      warning: null,
      ...overrides,
    },
  };
}

export function liveSchema(): NotionSchemaResult {
  return { ok: true, schema: makeNotionSchema() };
}

const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value));

export function createFakeBrowser(): FakeBrowser {
  const fake: FakeBrowser = {
    store: {},
    sent: [],
    background: {
      GET_STATUS: () => healthyStatus(),
      GET_ACTIVE_PAGE: () => articlePage(),
      GET_PAGE_METADATA: () => articleMetadata(),
      GET_NOTION_SCHEMA: () => liveSchema(),
      CHECK_DUPLICATE: (): DuplicateCheckResult => ({ ok: true, duplicate: null }),
      SAVE_PAGE: (): SavePageResult => ({ ok: true, page: { id: "page-1", url: NOTION_PAGE_URL } }),
    },
    permissions: { granted: new Set(), answer: true, requests: [] },
    storageFailures: { get: false, set: false, remove: false },
    openOptionsPage: vi.fn(async () => undefined),
    api: null,
  };

  const keysOf = (keys: unknown): string[] =>
    keys == null ? Object.keys(fake.store) : Array.isArray(keys) ? keys : [String(keys)];

  fake.api = {
    runtime: {
      id: "test-extension",
      sendMessage: async (message: Record<string, unknown>) => {
        fake.sent.push(clone(message));
        const handler = fake.background[String(message.type)];
        if (!handler) throw new Error(`No background handler for ${String(message.type)}`);
        return clone(await handler(message));
      },
      openOptionsPage: fake.openOptionsPage,
    },
    storage: {
      local: {
        get: async (keys?: unknown) => {
          if (fake.storageFailures.get) throw new Error("storage unavailable");
          const result: Record<string, unknown> = {};
          for (const key of keysOf(keys)) {
            if (key in fake.store) result[key] = clone(fake.store[key]);
          }
          return result;
        },
        set: async (items: Record<string, unknown>) => {
          if (fake.storageFailures.set) throw new Error("storage is full");
          Object.assign(fake.store, clone(items));
        },
        remove: async (keys: string | string[]) => {
          if (fake.storageFailures.remove) throw new Error("storage unavailable");
          for (const key of Array.isArray(keys) ? keys : [keys]) delete fake.store[key];
        },
      },
    },
    permissions: {
      contains: async ({ origins = [] }: { origins?: string[] }) =>
        origins.every((origin) => fake.permissions.granted.has(origin)),
      request: async ({ origins = [] }: { origins?: string[] }) => {
        fake.permissions.requests.push([...origins]);
        const answer = fake.permissions.answer;
        const granted = typeof answer === "function" ? await answer() : answer;
        if (granted) for (const origin of origins) fake.permissions.granted.add(origin);
        return granted;
      },
    },
  };

  return fake;
}

/** A promise the test resolves, to hold a background reply mid-flight. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let systemDark = false;
const systemListeners = new Set<() => void>();

/** Switches the operating system's colour scheme, as the media query reports it. */
export function setSystemDark(dark: boolean): void {
  systemDark = dark;
  for (const listener of systemListeners) listener();
}

function installMatchMedia(): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    get matches() {
      return query.includes("dark") ? systemDark : false;
    },
    addEventListener: (_type: string, listener: () => void) => systemListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => systemListeners.delete(listener),
  }));
}

function loadMarkup(source: string): void {
  // Scripts are imported by the test; stylesheets are not needed. Both are
  // removed before parsing, so nothing is fetched.
  const html = source
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*>/gi, "");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.title = parsed.title;
  document.documentElement.removeAttribute("data-theme");
  document.body.innerHTML = parsed.body.innerHTML;
}

/** Lets pending promise callbacks and timers run until the page settles. */
export async function settle(rounds = 10): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

export interface PageOptions {
  /** A localStorage theme cache, as an earlier popup would have left it. */
  cachedTheme?: string;
}

async function openPage(
  fake: FakeBrowser,
  html: string,
  load: () => Promise<unknown>,
  options: PageOptions,
): Promise<void> {
  vi.resetModules();
  systemListeners.clear();
  installMatchMedia();
  vi.stubGlobal("chrome", fake.api);
  localStorage.clear();
  if (options.cachedTheme) localStorage.setItem("sbc-theme", options.cachedTheme);
  loadMarkup(html);
  await load();
  await settle();
}

export function openPopup(fake: FakeBrowser, options: PageOptions = {}): Promise<void> {
  return openPage(fake, popupHtml, () => import("../../src/popup/popup"), options);
}

export function openSettings(fake: FakeBrowser, options: PageOptions = {}): Promise<void> {
  return openPage(fake, optionsHtml, () => import("../../src/options/options"), options);
}

export function resetEnvironment(): void {
  systemDark = false;
  systemListeners.clear();
  vi.unstubAllGlobals();
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`No element #${id}`);
  return element as T;
}

export const text = (id: string): string => byId(id).textContent?.replace(/\s+/g, " ").trim() ?? "";

/** Chooses an option as the user would: sets the value and fires change. */
export function choose(id: string, value: string): void {
  const select = byId<HTMLSelectElement>(id);
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

export function type(id: string, value: string): void {
  const input = byId<HTMLInputElement | HTMLTextAreaElement>(id);
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function click(id: string): void {
  byId(id).click();
}

/** Submits a form as pressing its submit button does. */
export function submit(formId: string): void {
  byId<HTMLFormElement>(formId).requestSubmit();
}

export const optionsOf = (id: string): string[] =>
  [...byId<HTMLSelectElement>(id).options].map((option) => option.value);

export const sentOfType = (fake: FakeBrowser, type: string) =>
  fake.sent.filter((message) => message.type === type);
