import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { footnoteMarkerHtml } from "../footnotes";
import { compileBook } from "./compile";
import { buildEpubSpec, exportEpub } from "./epub";
import { defaultPublishOptions } from "./types";

const HARNESS = process.env.EPUB_HARNESS ?? "/tmp/opencode/epub-parity/target/debug/epub-parity";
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
        content: `<p>First claim${footnoteMarkerHtml("fn-a")} and second claim${footnoteMarkerHtml("fn-b")}.</p>`,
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
        content: "<p>Alpha beta gamma.</p>",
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

type Package = Record<string, string>;

function read(path: string): Package {
  const zip = unzipSync(new Uint8Array(readFileSync(path)));
  const files: Package = {};
  for (const [name, bytes] of Object.entries(zip)) {
    files[name] = strFromU8(bytes as Uint8Array);
  }
  return files;
}

function manifestOf(opf: string) {
  return [...opf.matchAll(/<item [^>]*\/>/g)].map((m) => m[0]);
}

describe("epub native packaging", () => {
  for (const [name, book] of Object.entries(books)) {
    it.skipIf(!ready)(name, async () => {
      mkdirSync(OUTPUT, { recursive: true });
      const options = { ...defaultPublishOptions(), format: "epub" as const };
      const spec = await buildEpubSpec(book, options);
      writeFileSync(`${OUTPUT}/${name}.epub-spec.json`, JSON.stringify(spec, null, 2));
      const nativePath = `${OUTPUT}/${name}.native.epub`;
      try {
        execFileSync(HARNESS, [`${OUTPUT}/${name}.epub-spec.json`, nativePath], { stdio: "pipe" });
      } catch (error) {
        throw new Error(`harness: ${(error as { stderr?: Buffer }).stderr?.toString() ?? error}`);
      }
      const native = read(nativePath);
      const legacyBytes = await (await exportEpub(book, options)).blob.arrayBuffer();
      const legacyPath = `${OUTPUT}/${name}.reference.epub`;
      writeFileSync(legacyPath, new Uint8Array(legacyBytes));
      const legacy = read(legacyPath);

      // Every page the TypeScript writer emits must appear, byte for byte.
      for (const file of Object.keys(legacy).filter((f) => f.startsWith("OEBPS/text/"))) {
        expect(native[file], file).toBe(legacy[file]);
      }

      // The package document must list the same files and reading order.
      const nativeOpf = native["OEBPS/content.opf"];
      const legacyOpf = legacy["OEBPS/content.opf"];
      const ids = (opf: string) =>
        manifestOf(opf)
          .map((item) => /id="([^"]+)"/.exec(item)?.[1] + " " + /href="([^"]+)"/.exec(item)?.[1])
          .sort();
      expect(ids(nativeOpf)).toEqual(ids(legacyOpf));
      const spine = (opf: string) => [...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);
      expect(spine(nativeOpf)).toEqual(spine(legacyOpf));

      // Navigation: the same chapter entries in the same order.
      const navHrefs = (xhtml: string) =>
        [...xhtml.matchAll(/<a href="([^"]+)">([^<]*)<\/a>/g)].map((m) => [m[1], m[2]]);
      expect(navHrefs(native["OEBPS/nav.xhtml"])).toEqual(navHrefs(legacy["OEBPS/nav.xhtml"]));

      expect(native["mimetype"]).toBe("application/epub+zip");
    });
  }
});
