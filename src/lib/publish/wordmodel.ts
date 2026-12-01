/**
 * ProseCraft → craft-wordmodel bridge (ADR 0002).
 *
 * Emits the JSON that craft-docx deserializes. The shape is craft-wordmodel's serde
 * form: paragraphs are one flat string with byte-length runs, inline objects sit in
 * the text as U+FFFC, and every field is optional (absent = inherit).
 *
 * This module is deliberately the only place that knows both models. It does not
 * write .docx itself; the Rust side does.
 */
import { resolveBookFootnotes, type ResolvedFootnote } from "./footnotes";
import { blocksFromHtml, inlineRunsFromHtml, type Block, type InlineRun } from "./rich-text";
import { resolveStyleTokens } from "./presets";
import type { CompiledBook, PublishOptions } from "./types";

const OBJ = "\uFFFC";
const PAGE_BREAK = "\u000C";
const encoder = new TextEncoder();
const byteLen = (text: string) => encoder.encode(text).length;

type Props = Record<string, unknown>;

type WMRun = { len: number; props?: Props };

export type WMParagraph = {
  kind: "para";
  text: string;
  runs: WMRun[];
  props?: Props;
  objects?: unknown[];
  section?: Props;
};

export type WMWordModel = {
  body: WMParagraph[];
  lastSection: Props;
  parts: Record<string, { kind: "footnote" | "header" | "footer"; blocks: WMParagraph[] }>;
  styles: {
    defaultChr: Props;
    defaultPara: Props;
    styles: Props[];
  };
  core: Props;
};

function runProps(run: InlineRun): Props {
  const props: Props = {};
  if (run.bold) props.bold = true;
  if (run.italic) props.italic = true;
  if (run.underline) props.underline = "single";
  if (run.strike) props.strike = true;
  if (run.link) props.link = run.link;
  return props;
}

const sameProps = (a: Props, b: Props) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Flattens inline runs into a paragraph: text with U+FFFC for objects, byte-length
 * runs in the same order, and the object list in text order.
 */
export function paragraphFromRuns(runs: InlineRun[], notes?: ReadonlyMap<string, ResolvedFootnote>): WMParagraph {
  let text = "";
  let pending: WMRun | null = null;
  const out: WMRun[] = [];
  const objects: unknown[] = [];

  const add = (value: string, props: Props) => {
    text += value;
    const len = byteLen(value);
    if (pending && sameProps(pending.props ?? {}, props)) {
      pending.len += len;
    } else {
      if (pending) out.push(pending);
      pending = len > 0 ? { len, props } : null;
    }
  };

  for (const run of runs) {
    if (run.footnoteId) {
      const note = notes?.get(run.footnoteId);
      if (note) {
        objects.push({ type: "noteRef", kind: "footnote", id: note.index });
        // The object is one character in the paragraph's text; its run carries no formatting.
        text += OBJ;
        if (pending) out.push(pending);
        pending = { len: byteLen(OBJ), props: {} };
        out.push(pending);
        pending = null;
      }
      continue;
    }
    if (run.lineBreak) {
      add("\n", {});
      continue;
    }
    if (run.image) {
      // Inline images come with the media pass; keep the alt text visible until then.
      add(run.image.alt ? `[${run.image.alt}]` : "[image]", { italic: true });
      continue;
    }
    add(run.text, runProps(run));
  }
  if (pending) out.push(pending);

  return { kind: "para", text, runs: out, ...(objects.length > 0 ? { objects } : {}) };
}

function rune(text: string): WMParagraph {
  return paragraphFromRuns([{ text } as InlineRun]);
}

/** One node in the wordmodel: a scene block becomes a paragraph with its ProseCraft style. */
function blockToParagraph(block: Block, notes?: ReadonlyMap<string, ResolvedFootnote>): WMParagraph | null {
  if (block.kind === "image") return null;
  if (block.kind === "heading") {
    const para = paragraphFromRuns(block.runs, notes);
    para.props = { style: block.level === 1 ? "SceneHeading1" : block.level === 2 ? "SceneHeading2" : "SceneHeading3" };
    return para;
  }
  if (block.kind === "quote") {
    const para = paragraphFromRuns(block.runs, notes);
    para.props = { style: "Quote" };
    return para;
  }
  if (block.kind === "list") {
    const para = paragraphFromRuns([{ text: `${block.marker} ` } as InlineRun, ...block.runs], notes);
    para.props = { style: "ListParagraph" };
    return para;
  }
  const para = paragraphFromRuns(block.runs, notes);
  para.props = { style: block.eyebrow ? "Eyebrow" : "BodyText" };
  return para;
}

function style(props: {
  id: string;
  name: string;
  basedOn: string;
  next: string;
  chr?: Props;
  para?: Props;
}): Props {
  return {
    id: props.id,
    name: props.name,
    kind: "paragraph",
    basedOn: props.basedOn,
    next: props.next,
    linked: null,
    para: props.para ?? {},
    chr: props.chr ?? {},
    priority: 1,
    quick: true,
    hidden: false,
    builtin: false,
    table: null
  };
}

export function bookToWordModel(book: CompiledBook, options: PublishOptions): WMWordModel {
  const tokens = resolveStyleTokens(options.style, options.customStyles);
  const notes = resolveBookFootnotes(book, options);
  const body: WMParagraph[] = [];

  const section = (extra: Props = {}): Props => ({
    start: "nextPage",
    pageW: tokens.page.widthPt,
    pageH: tokens.page.heightPt,
    landscape: false,
    marginTop: tokens.page.marginTopPt,
    marginBottom: tokens.page.marginBottomPt,
    marginLeft: tokens.page.marginLeftPt,
    marginRight: tokens.page.marginRightPt,
    header: 36,
    footer: 36,
    gutter: 0,
    ...extra
  });

  if (options.includeTitlePage && book.title) {
    const title = rune(book.title);
    title.props = { align: "center", spaceBefore: 120, spaceAfter: 12 };
    title.runs = [{ len: byteLen(book.title), props: { bold: true, size: 28 } }];
    body.push(title);

    if (book.subtitle) {
      const subtitle = rune(book.subtitle);
      subtitle.props = { align: "center", spaceAfter: 24 };
      subtitle.runs = [{ len: byteLen(book.subtitle), props: { italic: true, size: 13, color: "666666" } }];
      body.push(subtitle);
    }

    if (book.author) {
      const author = rune(`by ${book.author}`);
      author.props = { align: "center", spaceBefore: 36 };
      author.section = section({ valign: "center" });
      author.runs = [{ len: byteLen(author.text), props: { caps: true, size: 12, color: "666666" } }];
      body.push(author);
    }
  }

  book.chapters.forEach((chapter, chapterIndex) => {
    if (options.includeChapterTitles) {
      const title = rune(chapter.label);
      title.props = {
        style: "ChapterTitle",
        ...(chapterIndex > 0 && options.pageBreakBeforeChapters ? { pageBreakBefore: true } : {})
      };
      body.push(title);
    } else if (chapterIndex > 0 && options.pageBreakBeforeChapters) {
      body.push({ kind: "para", text: PAGE_BREAK, runs: [{ len: byteLen(PAGE_BREAK) }] });
    }

    for (const scene of chapter.scenes) {
      if (options.includeSceneTitles && scene.title) {
        const heading = rune(scene.title);
        heading.props = { style: "SceneTitle" };
        body.push(heading);
      }
      const sceneNotes = notes.byScene.get(scene);
      for (const block of blocksFromHtml(scene.html)) {
        const para = blockToParagraph(block, sceneNotes);
        if (para) body.push(para);
      }
    }
  });


  const parts: WMWordModel["parts"] = {};
  for (const note of notes.all) {
    const notePara = paragraphFromRuns(inlineRunsFromHtml(note.html));
    notePara.props = { style: "BodyText" };
    parts[String(note.index)] = { kind: "footnote", blocks: [notePara] };
  }

  let nextPartId = notes.all.length + 1;
  let headers: Props = { default: null, first: null, even: null };
  let footers: Props = { default: null, first: null, even: null };

  if (tokens.runningHeader) {
    const text = book.author ? `${book.author} / ${book.title}` : book.title;
    const line = rune(text);
    line.props = { align: "center" };
    line.runs = [{ len: byteLen(text), props: { caps: true, size: 9, color: "777777" } }];
    const id = nextPartId++;
    parts[String(id)] = { kind: "header", blocks: [line] };
    headers = { default: id, first: null, even: null };
  }
  if (tokens.pageNumbers) {
    const line: WMParagraph = { kind: "para", text: OBJ, runs: [{ len: byteLen(OBJ) }], props: { align: "center" }, objects: [{ type: "field", instr: " PAGE ", result: "1" }] };
    line.runs = [{ len: byteLen(OBJ), props: { size: 9, color: "777777" } }];
    const id = nextPartId++;
    parts[String(id)] = { kind: "footer", blocks: [line] };
    footers = { default: id, first: null, even: null };
  }

  // The body section is the document's final one: it belongs in lastSection, not on a
  // paragraph (a paragraph's section is an intermediate break, like the title page's).
  const bodySection = section({ headers, footers });

  const styles: WMWordModel["styles"] = {
    defaultChr: { font: tokens.docxFont, size: tokens.bodySizePt },
    defaultPara: { spaceAfter: tokens.paragraphSpacingEm * tokens.bodySizePt, lineSpacing: { rule: "multiple", value: tokens.lineHeight } },
    styles: [
      style({
        id: "BodyText",
        name: "Body Text",
        basedOn: "Normal",
        next: "BodyText",
        chr: { font: tokens.docxFont, size: tokens.bodySizePt },
        para: {
          align: tokens.justify ? "justify" : "left",
          indentFirst: tokens.paragraphIndentEm * tokens.bodySizePt
        }
      }),
      style({
        id: "ChapterTitle",
        name: "Chapter Title",
        basedOn: "Normal",
        next: "BodyText",
        chr: {
          font: tokens.docxFont,
          size: tokens.chapterHeadingSizePt,
          bold: true,
          ...(tokens.chapterHeadingUppercase ? { caps: true } : {})
        },
        para: {
          align: tokens.chapterHeadingAlign === "center" ? "center" : "left",
          outlineLevel: 0,
          spaceBefore: tokens.chapterHeadingSpaceBefore * tokens.chapterHeadingSizePt,
          spaceAfter: tokens.chapterHeadingSpaceAfter * tokens.chapterHeadingSizePt,
          keepNext: true
        }
      })
    ]
  };

  return {
    body,
    lastSection: bodySection,
    parts,
    styles,
    core: { title: book.title, creator: book.author || "", description: book.subtitle || "" }
  };
}
