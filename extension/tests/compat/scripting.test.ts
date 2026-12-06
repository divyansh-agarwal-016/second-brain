import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  executeScript: vi.fn(),
}));

vi.mock("../../src/compat/browser", () => ({
  browser: { scripting: { executeScript: fake.executeScript } },
}));

const { runInTopFrame } = await import("../../src/compat/scripting");

const collector = () => ({ url: "https://example.com/" });

beforeEach(() => {
  fake.executeScript.mockReset();
});

describe("runInTopFrame", () => {
  it("injects into the tab's top frame in the default isolated world", async () => {
    fake.executeScript.mockResolvedValue([{ frameId: 0, result: "ok" }]);

    await runInTopFrame(5, collector);

    expect(fake.executeScript).toHaveBeenCalledExactlyOnceWith({
      target: { tabId: 5 },
      func: collector,
    });
    const [injection] = fake.executeScript.mock.calls[0]!;
    expect(injection).not.toHaveProperty("world");
    expect(injection.target).not.toHaveProperty("allFrames");
    expect(injection.target).not.toHaveProperty("frameIds");
  });

  it("returns the top frame's result", async () => {
    fake.executeScript.mockResolvedValue([
      { frameId: 3, result: "child" },
      { frameId: 0, result: { url: "https://example.com/" } },
    ]);

    expect(await runInTopFrame(5, collector)).toEqual({ url: "https://example.com/" });
  });

  it.each([
    ["an empty array", []],
    ["undefined", undefined],
  ])("returns undefined when the browser returns %s", async (_label, value) => {
    fake.executeScript.mockResolvedValue(value);
    expect(await runInTopFrame(5, collector)).toBeUndefined();
  });

  it("returns undefined when the frame has no result", async () => {
    fake.executeScript.mockResolvedValue([{ frameId: 0 }]);
    expect(await runInTopFrame(5, collector)).toBeUndefined();
  });

  it("rethrows a rejected injection (Chrome restricted pages)", async () => {
    fake.executeScript.mockRejectedValue(new Error("Cannot access a chrome:// URL"));
    await expect(runInTopFrame(5, collector)).rejects.toThrow("Cannot access a chrome:// URL");
  });

  it("throws a per-frame error result (Firefox)", async () => {
    fake.executeScript.mockResolvedValue([
      { frameId: 0, error: new Error("Missing host permission for the tab") },
    ]);
    await expect(runInTopFrame(5, collector)).rejects.toThrow("Missing host permission");
  });

  it("throws a non-Error per-frame error", async () => {
    fake.executeScript.mockResolvedValue([{ frameId: 0, error: "denied" }]);
    await expect(runInTopFrame(5, collector)).rejects.toThrow("denied");
  });
});
