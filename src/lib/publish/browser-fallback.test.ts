import { describe, expect, it } from "vitest";
import { compileBook } from "./compile";
import { renderExport } from "./export";
import { defaultPublishOptions } from "./types";

/**
 * The Rust writer only exists inside the desktop shell. A browser build has to
 * keep exporting DOCX and EPUB with the TypeScript writers, so these tests pin
 * the fallback: outside Tauri, renderExport must hand back a real Blob and no
 * native payload.
 */
const book = compileBook({
  title: "Browser fallback",
  author: "Test Author",
  subtitle: "",
  copyright: "",
  dedication: "",
  frontMatter: [],
  backMatter: [],
  chapters: [{ id: "ch-1", title: "Chapter 1", expanded: true }],
  documents: [
    {
      id: "doc-1",
      title: "Scene",
      chapterId: "ch-1",
      content: "<p>Alpha beta.</p>",
      footnotes: []
    }
  ]
});

describe("browser export fallback", () => {
  for (const format of ["docx", "epub"] as const) {
    it(`${format} stays on the TypeScript writer outside Tauri`, async () => {
      const payload = await renderExport(book, { ...defaultPublishOptions(), format });
      expect(payload).not.toHaveProperty("nativeDocx");
      expect(payload).not.toHaveProperty("nativeEpub");
      expect(payload.blob.size).toBeGreaterThan(1000);
      expect(payload.extension).toBe(format);
    });
  }
});
