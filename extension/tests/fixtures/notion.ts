import type { NotionSchema } from "../../src/messages";

/**
 * The Content Library schema as read from Notion on 6 December 2026 (the
 * pre-deployment audit's read-only check). Keep these option lists in step
 * with the real database; tests that need an option Notion does not have
 * should add it locally.
 */
export const CONTENT_LIBRARY_OPTIONS = {
  Type: ["Video", "Podcast", "Blog", "Book", "Course"],
  Status: ["Later", "Current", "Done"],
  Category: ["Tech", "Non-Tech"],
  "Next Action": [
    "Read & Summarize",
    "Implement/Build Project",
    "Watch & Summarize",
    "Notes in Obsidian",
    "Listen & Summarize",
  ],
  Rating: ["⭐⭐⭐⭐", "⭐⭐⭐", "⭐⭐", "⭐"],
};

const select = (name: string, options: string[]) => ({
  id: name.toLowerCase(),
  name,
  type: "select",
  options: options.map((option, index) => ({ id: `${name}-${index}`, name: option, color: "default" })),
});

export function makeNotionSchema(
  overrides: Partial<Record<string, NotionSchema["properties"][number] | null>> = {},
): NotionSchema {
  const properties: Record<string, NotionSchema["properties"][number] | null> = {
    Title: { id: "title", name: "Title", type: "title" },
    Link: { id: "link", name: "Link", type: "url" },
    Type: select("Type", CONTENT_LIBRARY_OPTIONS.Type),
    Status: select("Status", CONTENT_LIBRARY_OPTIONS.Status),
    Category: select("Category", CONTENT_LIBRARY_OPTIONS.Category),
    "Next Action": select("Next Action", CONTENT_LIBRARY_OPTIONS["Next Action"]),
    "Why Saved?": { id: "why", name: "Why Saved?", type: "rich_text" },
    Rating: select("Rating", CONTENT_LIBRARY_OPTIONS.Rating),
    ...overrides,
  };

  return {
    notionVersion: "2026-12-01",
    database: { id: "0f1e2d3c-4b5a-4697-8877-665544332211", title: "Content Library" },
    dataSource: { id: "5a4bf359-6d2d-8363-83d4-07c8d520290a", name: "Content Library" },
    properties: Object.values(properties).filter(
      (property): property is NotionSchema["properties"][number] => property !== null,
    ),
    contract: { valid: true, checks: [] },
  };
}

export { select as selectProperty };
