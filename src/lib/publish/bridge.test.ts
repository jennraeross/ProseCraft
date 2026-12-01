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

type RunShape = { text: string; bold: boolean; italic: boolean; caps: boolean; color: string | null; size: string | null };
type ParaShape = { style: string | null; align: string | null; spacing: string | null; section: string | null; runs: RunShape[] };

/** The parts of the package that must match, with attribute order and ids ignored. */
function shape(docx: Uint8Array) {
  const parts = unzipSync(docx);
  const xml = strFromU8(parts["word/document.xml"]);
  const paragraphs: ParaShape[] = [];
  for (const raw of xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []) {
    const style = /<w:pStyle w:val="([^"]+)"/.exec(raw)?.[1] ?? null;
    const align = /<w:jc w:val="([^"]+)"/.exec(raw)?.[1] ?? null;
    const spacing = /<w:spacing([^/]*)\/>/.exec(raw)?.[1]
      ? [.../<w:spacing([^/]*)\/>/.exec(raw)![1].matchAll(/(\w+)="([^"]*)"/g)].map((m) => `${m[1]}=${m[2]}`).sort().join(" ")
      : null;
    const section = /<w:vAlign w:val="([^"]+)"/.exec(raw)?.[1] ?? null;
    const runs: RunShape[] = [];
    for (const run of raw.match(/<w:r>[\s\S]*?<\/w:r>/g) ?? []) {
      const text = [...run.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
      if (!text) continue;
      runs.push({
        text,
        bold: /<w:b\/>/.test(run),
        italic: /<w:i\/>/.test(run),
        caps: /<w:caps\/>/.test(run),
        color: /<w:color w:val="([^"]+)"/.exec(run)?.[1] ?? null,
        size: /<w:sz w:val="(\d+)"/.exec(run)?.[1] ?? null
      });
    }
    paragraphs.push({ style, align, spacing, section, runs });
  }

  const notes = parts["word/footnotes.xml"]
    ? [...strFromU8(parts["word/footnotes.xml"]).matchAll(/<w:footnote[ >][\s\S]*?<\/w:footnote>/g)].map((m) =>
        [...m[0].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join("")
      )
    : [];

  const header = parts["word/header1.xml"]
    ? [...strFromU8(parts["word/header1.xml"]).matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("")
    : null;
  const footerHasPageField = parts["word/footer1.xml"]
    ? /<w:instrText[^>]*>\s*PAGE\s*<\/w:instrText>/.test(strFromU8(parts["word/footer1.xml"]))
    : false;

  // Separator/continuation entries carry no text; a document with no notes has no part at all.
  return { paragraphs, notes: notes.filter((note) => note.length > 0), header, footerHasPageField };
}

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
      expect(shape(new Uint8Array(readFileSync(rustDocx)))).toEqual(shape(reference));
    });
  }
});
