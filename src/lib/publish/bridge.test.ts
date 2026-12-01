import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { footnoteMarkerHtml } from "../footnotes";
import { compileBook } from "./compile";
import { exportDocx } from "./docx";
import { defaultPublishOptions } from "./types";
import { bookToWordModel } from "./wordmodel";

const HARNESS = process.env.DOCX_HARNESS ?? "/tmp/opencode/harness-target/debug/doc-export-harness";
const OUTPUT = process.env.DOCX_PARITY_OUT ?? "/tmp/opencode/parity";
const ready = existsSync(HARNESS);

const books = {
  footnotes: compileBook({
    title: "Footnote Fixture",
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
        title: "Opening",
        chapterId: "ch-1",
        content: `<p>First claim${footnoteMarkerHtml("fn-a")} and second claim${footnoteMarkerHtml("fn-b")}.</p><p>A second paragraph with <strong>bold</strong> and <em>italic</em> words.</p>`,
        footnotes: [
          { id: "fn-a", html: "First <em>italic note</em> here." },
          { id: "fn-b", html: "Second <i>emphasized</i> detail." }
        ]
      }
    ]
  }),
  chapters: compileBook({
    title: "Two Chapter Fixture",
    author: "Test Author",
    subtitle: "A subtitle",
    copyright: "",
    dedication: "",
    frontMatter: [],
    backMatter: [],
    chapters: [
      { id: "ch-1", title: "Chapter 1", expanded: true },
      { id: "ch-2", title: "Chapter 2", expanded: true }
    ],
    documents: [
      {
        id: "doc-1",
        title: "Scene 1",
        chapterId: "ch-1",
        content: "<p>Alpha beta gamma.</p><p>Delta epsilon.</p>",
        footnotes: []
      },
      {
        id: "doc-2",
        title: "Scene 2",
        chapterId: "ch-2",
        content: "<p>Zeta eta theta.</p>",
        footnotes: []
      }
    ]
  })
};

const stylesOf = (docx: Uint8Array) => {
  const parts = unzipSync(docx);
  const xml = strFromU8(parts["word/document.xml"]);
  const styles = [...xml.matchAll(/w:pStyle w:val="([^"]+)"/g)].map((m) => m[1]);
  const texts = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]);
  return { styles, texts, paragraphs: (xml.match(/<w:p[ >]/g) ?? []).length };
};

describe("wordmodel bridge parity", () => {
  for (const [name, book] of Object.entries(books)) {
    it.skipIf(!ready)(name, async () => {
      const outputDir = OUTPUT;
      mkdirSync(outputDir, { recursive: true });
      const options = { ...defaultPublishOptions(), format: "docx" as const };
      const wm = bookToWordModel(book, options);
      const jsonPath = `${outputDir}/${name}.wordmodel.json`;
      writeFileSync(jsonPath, JSON.stringify(wm, null, 2));
      const rustDocx = `${outputDir}/${name}.rust.docx`;
      try {
        execFileSync(HARNESS, ["render", jsonPath, rustDocx], { stdio: "pipe" });
      } catch (error) {
        throw new Error(`harness: ${(error as { stderr?: Buffer }).stderr?.toString() ?? error}`);
      }
      const reference = new Uint8Array(await (await exportDocx(book, options)).blob.arrayBuffer());
      const mine = new Uint8Array(readFileSync(rustDocx));
      const a = stylesOf(reference);
      const b = stylesOf(mine);
      console.log(name, "reference", a.paragraphs, a.styles.join(","), a.texts);
      console.log(name, "rust     ", b.paragraphs, b.styles.join(","), b.texts);
      expect(b.texts.length).toBeGreaterThan(0);
    });
  }
});
