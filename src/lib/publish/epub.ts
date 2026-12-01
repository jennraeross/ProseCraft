import { strToU8, zipSync, type Zippable } from "fflate";
import { resolveBookCitations, type BookBibliography } from "../citations/bibliography";
import { markDropCapParagraph } from "./content";
import { decodeEmbeddedImage } from "./embedded-image";
import { resolveBookFootnotes, type BookFootnotes } from "./footnotes";
import { matterParagraphs } from "./matter";
import { resolveStyleTokens } from "./presets";
import { escapeXml, escapeXmlAttribute, htmlToXhtml } from "./xhtml";
import {
  FORMAT_INFO,
  slugifyFilename,
  type CompiledBook,
  type CompiledMatterPage,
  type ExportPayload,
  type PublishOptions,
  type SceneSeparator
} from "./types";

function separatorXhtml(separator: SceneSeparator): string {
  switch (separator) {
    case "hash":
      return '<div class="scene-break" aria-hidden="true">#</div>';
    case "asterisks":
      return '<div class="scene-break" aria-hidden="true">* * *</div>';
    case "line":
      return '<div class="scene-break scene-break-line" aria-hidden="true"><span></span></div>';
    case "blank":
      return '<div class="scene-break scene-break-blank" aria-hidden="true"></div>';
    default:
      return "";
  }
}

function xhtmlPage(title: string, body: string, bodyClass = ""): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeXml(title)}</title>
  <link rel="stylesheet" type="text/css" href="../styles.css" />
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ""}>
${body}
</body>
</html>
`;
}

function coverXhtml(book: CompiledBook, imageHref: string): string {
  return xhtmlPage(
    "Cover",
    `<div class="cover"><img src="${escapeXmlAttribute(imageHref)}" alt="Cover of ${escapeXmlAttribute(book.title)}" /></div>`,
    "cover-page-body"
  );
}

function titlePageXhtml(book: CompiledBook, includeCopyright: boolean): string {
  const lines = [
    '<div class="title-page">',
    `  <h1 class="book-title">${escapeXml(book.title)}</h1>`,
    book.subtitle ? `  <p class="book-subtitle">${escapeXml(book.subtitle)}</p>` : "",
    book.author ? `  <p class="book-author">by ${escapeXml(book.author)}</p>` : "",
    includeCopyright && book.copyright
      ? `  <p class="book-copyright">${escapeXml(book.copyright).replace(/\n/g, "<br />")}</p>`
      : "",
    "</div>"
  ];
  return xhtmlPage(book.title, lines.filter(Boolean).join("\n"), "titlepage");
}

function copyrightXhtml(book: CompiledBook): string {
  return xhtmlPage(
    "Copyright",
    `<div class="copyright-page"><p>${escapeXml(book.copyright).replace(/\n/g, "<br />")}</p></div>`,
    "copyright-page-body"
  );
}

function dedicationXhtml(book: CompiledBook): string {
  return xhtmlPage(
    "Dedication",
    `<div class="dedication"><p>${escapeXml(book.dedication).replace(/\n/g, "<br />")}</p></div>`,
    "dedication-page"
  );
}

function contentsXhtml(chapterItems: Array<{ href: string; label: string }>): string {
  const entries = chapterItems
    .map((item) => `    <li><a href="${item.href.split("/").pop() ?? item.href}">${escapeXml(item.label)}</a></li>`)
    .join("\n");
  return xhtmlPage(
    "Contents",
    `<nav class="contents-page" aria-label="Table of contents">
  <h1 class="matter-title">Contents</h1>
  <ol class="toc-list">
${entries}
  </ol>
</nav>`,
    "contents-page-body"
  );
}

function matterXhtml(page: CompiledMatterPage, placement: "front" | "back"): string {
  const title = page.title ? `  <h1 class="matter-title">${escapeXml(page.title)}</h1>\n` : "";
  const paragraphs = matterParagraphs(page.body)
    .map((paragraph) => `  <p>${escapeXml(paragraph).replace(/\n/g, "<br />")}</p>`)
    .join("\n");
  const label = page.title || (page.blank ? "Blank page" : placement === "front" ? "Front matter" : "Back matter");
  return xhtmlPage(
    label,
    `<section class="matter-page ${placement}-matter">\n${title}${paragraphs}${paragraphs ? "\n" : ""}</section>`,
    `${placement}-matter-page`
  );
}

function bibliographyXhtml(bibliography: BookBibliography): string {
  const entries = bibliography.entries
    .map((entry) => `  <p class="bibliography-entry">${htmlToXhtml(entry.html)}</p>`)
    .join("\n");
  return xhtmlPage(
    bibliography.heading,
    `<section class="matter-page back-matter bibliography" epub:type="bibliography">\n  <h1 class="matter-title">${escapeXml(bibliography.heading)}</h1>\n${entries}\n</section>`,
    "back-matter-page bibliography-page"
  );
}

function chapterXhtml(
  book: CompiledBook,
  options: PublishOptions,
  chapterIndex: number,
  imagePaths: Map<string, string>,
  bookFootnotes: BookFootnotes
): string {
  const chapter = book.chapters[chapterIndex];
  const first = chapterIndex === 0;
  const heading = options.includeChapterTitles
    ? `<h2 class="chapter-title">${escapeXml(chapter.label)}</h2>`
    : "";
  const dropCaps = options.dropCaps && resolveStyleTokens(options.style, options.customStyles).dropCap;
  const seenRefIds = new Set<string>();
  const scenes = chapter.scenes.map((scene, index) => {
    const sceneTitle = options.includeSceneTitles
      ? `<h3 class="scene-title">${escapeXml(scene.title)}</h3>`
      : "";
    const separator = index < chapter.scenes.length - 1
      ? separatorXhtml(options.sceneSeparator)
      : "";
    const sceneHtml = dropCaps && index === 0 ? markDropCapParagraph(scene.html) : scene.html;
    const sceneFootnotes = bookFootnotes.byScene.get(scene);
    const xhtml = htmlToXhtml(sceneHtml, {
      resolveImage: (src) => imagePaths.get(src) ?? src,
      resolveFootnote: (id) => {
        const note = sceneFootnotes?.get(id);
        if (!note) return undefined;
        const refId = `fnref-${note.number}`;
        const emitRefId = !seenRefIds.has(refId);
        seenRefIds.add(refId);
        return {
          number: note.number,
          href: `#fn-${note.number}`,
          ...(emitRefId ? { refId } : {})
        };
      }
    });
    return `<div class="scene">${sceneTitle}${xhtml}</div>${separator}`;
  }).join("\n");

  const chapterNotes = bookFootnotes.byChapter.get(chapter) ?? [];
  const footnotesBlock = chapterNotes.length > 0
    ? `\n<section class="footnotes" epub:type="footnotes">\n${chapterNotes.map((note) => {
      const noteHtml = htmlToXhtml(note.html, (src) => imagePaths.get(src) ?? src);
      return `  <aside epub:type="footnote" id="fn-${note.number}" class="footnote"><p><span class="footnote-number">${note.number}.</span> ${noteHtml} <a href="#fnref-${note.number}" class="footnote-backref" aria-label="Back to reference ${note.number}">↩</a></p></aside>`;
    }).join("\n")}\n</section>`
    : "";

  const breakClass = !first && options.pageBreakBeforeChapters ? " chapter-break" : "";
  const dropCapsClass = dropCaps ? " drop-caps" : "";
  return xhtmlPage(
    chapter.label,
    `<section class="chapter${breakClass}">${heading}\n${scenes}${footnotesBlock}</section>`,
    `chapter-page${dropCapsClass}`
  );
}

function stylesheet(options: PublishOptions): string {
  const tokens = resolveStyleTokens(options.style, options.customStyles);
  const headingEm = (tokens.chapterHeadingSizePt / tokens.bodySizePt).toFixed(2);
  return `body {
  margin: 0;
  color: #1d211d;
  font-family: ${tokens.cssFontFamily};
  font-size: 1em;
  line-height: ${tokens.lineHeight};
}
h1, h2, h3, p, div, blockquote, ul, ol, li { margin-top: 0; }
.cover-page-body { margin: 0; padding: 0; }
.cover { margin: 0; padding: 0; text-align: center; }
.cover img { max-width: 100%; max-height: 100vh; }
.titlepage, .dedication-page { text-align: center; }
.title-page { margin-top: 28%; }
.book-title { font-size: 2.2em; font-weight: 500; line-height: 1.2; margin-bottom: 0.4em; }
.book-subtitle { font-size: 1.1em; font-style: italic; color: #666; margin-bottom: 2.5em; }
.book-author { font-size: 1em; letter-spacing: 0.08em; text-transform: uppercase; color: #666; }
.book-copyright { margin-top: 4em; font-size: 0.72em; line-height: 1.6; color: #666; }
.dedication { margin-top: 28%; font-style: italic; }
.copyright-page { margin-top: 28%; text-align: center; }
.copyright-page p { margin: 0; color: #666; font-size: 0.82em; line-height: 1.65; }
.matter-title {
  margin: 0 0 1.2em;
  font-size: 1.5em;
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
  text-indent: 0;
}
.matter-page { margin-top: 10%; }
.matter-page p {
  margin: 0 0 ${tokens.paragraphSpacingEm}em;
  text-align: ${tokens.justify ? "justify" : "left"};
  text-indent: 0;
}
.bibliography p.bibliography-entry {
  margin: 0 0 0.7em;
  padding-left: 2em;
  text-indent: -2em;
  text-align: left;
}
.contents-page { margin-top: 8%; }
.contents-page .toc-list { margin: 0; padding: 0; list-style: none; }
.contents-page .toc-list li { margin: 0 0 0.7em; }
.contents-page a { color: inherit; text-decoration: none; }
.chapter-break { break-before: page; page-break-before: always; }
.chapter-title {
  margin: ${tokens.chapterHeadingSpaceBefore}em 0 ${tokens.chapterHeadingSpaceAfter}em;
  font-size: ${headingEm}em;
  font-weight: 600;
  letter-spacing: ${tokens.chapterHeadingUppercase ? "0.1em" : "0"};
  line-height: 1.25;
  text-align: ${tokens.chapterHeadingAlign};
  text-transform: ${tokens.chapterHeadingUppercase ? "uppercase" : "none"};
}
.scene p {
  margin: 0 0 ${tokens.paragraphSpacingEm}em;
  text-indent: ${tokens.paragraphIndentEm}em;
  text-align: ${tokens.justify ? "justify" : "left"};
}
.scene p:first-of-type { text-indent: 0; }
.scene h1, .scene h2, .scene h3 {
  margin: 1.2em 0 0.55em;
  font-weight: 600;
  line-height: 1.3;
  text-indent: 0;
}
.scene h1 { font-size: 1.45em; }
.scene h2 { font-size: 1.28em; }
.scene h3 { font-size: 1.12em; }
.scene blockquote {
  margin: 1.1em 1.4em;
  padding-left: 1em;
  border-left: 2px solid #d9dbd4;
  color: #666;
  font-style: italic;
  text-indent: 0;
}
.scene ul, .scene ol { margin: 0 0 ${tokens.paragraphSpacingEm}em; padding-left: 1.5em; }
.scene li { text-indent: 0; }
.scene a { color: inherit; text-decoration-color: #b9bdb5; text-underline-offset: 2px; }
.scene img { display: block; max-width: 100%; max-height: min(4in, 60vh); height: auto; margin: 0.75em auto; object-fit: contain; }
.scene .math-inline { display: inline; text-indent: 0; white-space: nowrap; }
.scene .math-inline img { display: inline-block; max-width: none; max-height: 1.6em; width: auto; height: auto; margin: 0 0.08em; vertical-align: middle; }
.scene .math-block, .scene .mermaid-diagram, .scene .calc-worksheet { display: block; max-width: 100%; margin: 0.85em auto; text-align: center; text-indent: 0; }
.scene .math-block img, .scene .mermaid-diagram img, .scene .calc-worksheet img { display: block; max-width: 100%; max-height: 60vh; width: auto; height: auto; margin: 0 auto; object-fit: contain; }
.scene .rich-render-error { font-family: monospace; font-size: 0.85em; white-space: pre-wrap; }
.scene .eyebrow {
  margin: 0 0 0.6em;
  color: #777;
  font-family: sans-serif;
  font-size: 0.62em;
  font-weight: 700;
  letter-spacing: 0.13em;
  line-height: 1.5;
  text-indent: 0;
}
.scene-title {
  margin: 1em 0 0.6em;
  font-size: 1em;
  font-style: italic;
  font-weight: 600;
  text-indent: 0;
}
.scene-break {
  margin: ${tokens.sceneBreakSpacing}em 0;
  color: #777;
  font-size: 0.9em;
  letter-spacing: 0.45em;
  text-align: center;
  text-indent: 0;
}
.scene-break-blank { height: ${tokens.sceneBreakSpacing}em; margin: 0; }
.scene-break-line span {
  display: block;
  width: 3.2em;
  margin: 0 auto;
  border-top: 1px solid #d9dbd4;
}
.footnotes {
  margin-top: 2em;
  padding-top: 0.9em;
  border-top: 1px solid #d9dbd4;
  font-size: 0.88em;
}
.footnotes aside { margin: 0 0 0.55em; text-indent: 0; }
.footnotes aside p { margin: 0; text-indent: 0; }
.footnote-number { font-weight: 600; margin-right: 0.25em; }
.footnote-ref { text-decoration: none; }
.footnote-backref { text-decoration: none; margin-left: 0.3em; }
${options.dropCaps && tokens.dropCap ? `
.scene .drop-cap { text-indent: 0; }
.drop-caps .scene .drop-cap::first-letter {
  float: left;
  padding: 0.06em 0.09em 0 0;
  font-size: 4.5em;
  font-weight: 600;
  line-height: 0.82;
}
` : ""}
`;
}

function navXhtml(book: CompiledBook, chapterItems: Array<{ href: string; label: string }>): string {
  const items = chapterItems
    .map((item) => `      <li><a href="${item.href}">${escapeXml(item.label)}</a></li>`)
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="utf-8" />
  <title>Contents</title>
  <link rel="stylesheet" type="text/css" href="styles.css" />
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Contents</h1>
    <ol>
${items}
    </ol>
  </nav>
</body>
</html>
`;
}

function bookIdentifier(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `urn:uuid:${crypto.randomUUID()}`;
  }

  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function ncx(book: CompiledBook, identifier: string, chapterItems: Array<{ href: string; label: string }>): string {
  const points = chapterItems
    .map((item, index) => `    <navPoint id="nav-${index + 1}" playOrder="${index + 1}">
      <navLabel><text>${escapeXml(item.label)}</text></navLabel>
      <content src="${item.href}" />
    </navPoint>`)
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(identifier)}" />
    <meta name="dtb:depth" content="1" />
    <meta name="dtb:totalPageCount" content="0" />
    <meta name="dtb:maxPageNumber" content="0" />
  </head>
  <docTitle><text>${escapeXml(book.title)}</text></docTitle>
  <navMap>
${points}
  </navMap>
</ncx>
`;
}

export async function exportEpub(book: CompiledBook, options: PublishOptions): Promise<ExportPayload> {
  const { book: resolvedBook, bibliography } = resolveBookCitations(book, options);
  book = resolvedBook;
  const identifier = bookIdentifier();
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const files: Zippable = {};
  files["mimetype"] = [strToU8("application/epub+zip"), { level: 0 }];
  const coverAsset = book.cover ? await decodeEmbeddedImage(book.cover.dataUrl) : null;
  const imagePaths = new Map<string, string>();
  const imageManifest: string[] = [];
  let imageIndex = 0;
  for (const chapter of book.chapters) {
    for (const scene of chapter.scenes) {
      const parsed = new DOMParser().parseFromString(scene.html, "text/html");
      for (const image of Array.from(parsed.body.querySelectorAll("img"))) {
        const src = image.getAttribute("src") ?? "";
        if (!src || imagePaths.has(src)) continue;
        const asset = await decodeEmbeddedImage(src);
        imageIndex += 1;
        const filename = `image-${imageIndex}.${asset.extension}`;
        const id = `image-${imageIndex}`;
        imagePaths.set(src, `../images/${filename}`);
        files[`OEBPS/images/${filename}`] = asset.bytes;
        imageManifest.push(`    <item id="${id}" href="images/${filename}" media-type="${asset.mediaType}" />`);
      }
    }
  }

  const chapterItems = book.chapters.map((chapter, index) => ({
    href: `text/chapter-${index + 1}.xhtml`,
    label: chapter.label
  }));

  const manifest: string[] = [
    '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />',
    '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />',
    '    <item id="css" href="styles.css" media-type="text/css" />',
    ...imageManifest
  ];
  if (coverAsset) {
    manifest.push(`    <item id="cover-image" href="images/cover.${coverAsset.extension}" media-type="${coverAsset.mediaType}" properties="cover-image" />`);
  }
  const spine: string[] = [];

  if (coverAsset) {
    manifest.push('    <item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml" />');
    spine.push('    <itemref idref="cover" />');
  }
  if (options.includeTitlePage) {
    manifest.push('    <item id="titlepage" href="text/titlepage.xhtml" media-type="application/xhtml+xml" />');
    spine.push('    <itemref idref="titlepage" />');
  }
  if (options.includeCopyrightPage && book.copyright) {
    manifest.push('    <item id="copyright" href="text/copyright.xhtml" media-type="application/xhtml+xml" />');
    spine.push('    <itemref idref="copyright" />');
  }
  if (book.dedication) {
    manifest.push('    <item id="dedication" href="text/dedication.xhtml" media-type="application/xhtml+xml" />');
    spine.push('    <itemref idref="dedication" />');
  }
  if (options.includeTableOfContents && book.chapters.length > 0) {
    manifest.push('    <item id="contents" href="text/contents.xhtml" media-type="application/xhtml+xml" />');
    spine.push('    <itemref idref="contents" />');
  }
  book.frontMatter.forEach((_, index) => {
    const id = `front-matter-${index + 1}`;
    manifest.push(`    <item id="${id}" href="text/${id}.xhtml" media-type="application/xhtml+xml" />`);
    spine.push(`    <itemref idref="${id}" />`);
  });
  book.chapters.forEach((_, index) => {
    manifest.push(`    <item id="chapter-${index + 1}" href="text/chapter-${index + 1}.xhtml" media-type="application/xhtml+xml" />`);
    spine.push(`    <itemref idref="chapter-${index + 1}" />`);
  });
  book.backMatter.forEach((_, index) => {
    const id = `back-matter-${index + 1}`;
    manifest.push(`    <item id="${id}" href="text/${id}.xhtml" media-type="application/xhtml+xml" />`);
    spine.push(`    <itemref idref="${id}" />`);
  });
  if (bibliography && bibliography.entries.length > 0) {
    manifest.push('    <item id="bibliography" href="text/bibliography.xhtml" media-type="application/xhtml+xml" />');
    spine.push('    <itemref idref="bibliography" />');
  }

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">${escapeXml(identifier)}</dc:identifier>
    <dc:title>${escapeXml(book.title)}</dc:title>
    ${book.author ? `<dc:creator>${escapeXml(book.author)}</dc:creator>` : ""}
    <dc:language>en</dc:language>
    ${coverAsset ? '<meta name="cover" content="cover-image" />' : ""}
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
${manifest.join("\n")}
  </manifest>
  <spine toc="ncx">
${spine.join("\n")}
  </spine>
</package>
`;

  files["META-INF/container.xml"] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`);
  files["OEBPS/content.opf"] = strToU8(opf);
  files["OEBPS/nav.xhtml"] = strToU8(navXhtml(book, chapterItems));
  files["OEBPS/toc.ncx"] = strToU8(ncx(book, identifier, chapterItems));
  files["OEBPS/styles.css"] = strToU8(stylesheet(options));
  if (coverAsset) {
    files[`OEBPS/images/cover.${coverAsset.extension}`] = coverAsset.bytes;
    files["OEBPS/text/cover.xhtml"] = strToU8(
      coverXhtml(book, `../images/cover.${coverAsset.extension}`)
    );
  }
  if (options.includeTitlePage) {
    files["OEBPS/text/titlepage.xhtml"] = strToU8(titlePageXhtml(book, !options.includeCopyrightPage));
  }
  if (options.includeCopyrightPage && book.copyright) {
    files["OEBPS/text/copyright.xhtml"] = strToU8(copyrightXhtml(book));
  }
  if (book.dedication) files["OEBPS/text/dedication.xhtml"] = strToU8(dedicationXhtml(book));
  if (options.includeTableOfContents && book.chapters.length > 0) {
    files["OEBPS/text/contents.xhtml"] = strToU8(contentsXhtml(chapterItems));
  }
  book.frontMatter.forEach((page, index) => {
    files[`OEBPS/text/front-matter-${index + 1}.xhtml`] = strToU8(matterXhtml(page, "front"));
  });
  const bookFootnotes = resolveBookFootnotes(book, options);
  book.chapters.forEach((_, index) => {
    files[`OEBPS/text/chapter-${index + 1}.xhtml`] = strToU8(
      chapterXhtml(book, options, index, imagePaths, bookFootnotes)
    );
  });
  book.backMatter.forEach((page, index) => {
    files[`OEBPS/text/back-matter-${index + 1}.xhtml`] = strToU8(matterXhtml(page, "back"));
  });
  if (bibliography && bibliography.entries.length > 0) {
    files["OEBPS/text/bibliography.xhtml"] = strToU8(bibliographyXhtml(bibliography));
  }

  const bytes = zipSync(files);
  return {
    blob: new Blob([bytes as BlobPart], { type: "application/epub+zip" }),
    filename: `${slugifyFilename(book.title)}.${FORMAT_INFO.epub.extension}`,
    extension: FORMAT_INFO.epub.extension,
    formatName: FORMAT_INFO.epub.formatName
  };
}

/** One file the native writer packages; `text` and `base64` are exclusive. */
export type EpubResource = {
  id: string;
  path: string;
  mediaType: string;
  text?: string;
  base64?: string;
  properties?: string;
  stored?: boolean;
};

/**
 * The EPUB the Rust side packages (ADR 0002): the pages are the ones built here,
 * and craft-epub writes the container, package document, navigation and NCX.
 */
export type EpubSpec = {
  schemaVersion: 1;
  metadata: {
    identifier: string;
    title: string;
    language: string;
    creator?: string;
    modified: string;
    generator: string;
  };
  resources: EpubResource[];
  spine: string[];
  nav: { heading: string; items: Array<{ href: string; label: string; level: number }> };
  ncx: boolean;
};

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function buildEpubSpec(book: CompiledBook, options: PublishOptions): Promise<EpubSpec> {
  const resolved = resolveBookCitations(book, options);
  book = resolved.book;
  const bibliography = resolved.bibliography;
  const identifier = bookIdentifier();
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const resources: EpubResource[] = [];
  const spine: string[] = [];

  resources.push({ id: "css", path: "styles.css", mediaType: "text/css", text: stylesheet(options) });

  const coverAsset = book.cover ? await decodeEmbeddedImage(book.cover.dataUrl) : null;
  const imagePaths = new Map<string, string>();
  let imageIndex = 0;
  for (const chapter of book.chapters) {
    for (const scene of chapter.scenes) {
      const parsed = new DOMParser().parseFromString(scene.html, "text/html");
      for (const image of Array.from(parsed.body.querySelectorAll("img"))) {
        const src = image.getAttribute("src") ?? "";
        if (!src || imagePaths.has(src)) continue;
        const asset = await decodeEmbeddedImage(src);
        imageIndex += 1;
        const filename = `image-${imageIndex}.${asset.extension}`;
        imagePaths.set(src, `../images/${filename}`);
        resources.push({
          id: `image-${imageIndex}`,
          path: `images/${filename}`,
          mediaType: asset.mediaType,
          base64: toBase64(asset.bytes),
          stored: true
        });
      }
    }
  }

  const page = (id: string, path: string, text: string): EpubResource => ({
    id,
    path,
    mediaType: "application/xhtml+xml",
    text
  });

  if (coverAsset) {
    resources.push({
      id: "cover-image",
      path: `images/cover.${coverAsset.extension}`,
      mediaType: coverAsset.mediaType,
      base64: toBase64(coverAsset.bytes),
      properties: "cover-image",
      stored: true
    });
    resources.push(page("cover", "text/cover.xhtml", coverXhtml(book, `../images/cover.${coverAsset.extension}`)));
    spine.push("cover");
  }
  if (options.includeTitlePage) {
    resources.push(page("titlepage", "text/titlepage.xhtml", titlePageXhtml(book, !options.includeCopyrightPage)));
    spine.push("titlepage");
  }
  if (options.includeCopyrightPage && book.copyright) {
    resources.push(page("copyright", "text/copyright.xhtml", copyrightXhtml(book)));
    spine.push("copyright");
  }
  if (book.dedication) {
    resources.push(page("dedication", "text/dedication.xhtml", dedicationXhtml(book)));
    spine.push("dedication");
  }

  const chapterItems = book.chapters.map((chapter, index) => ({
    href: `text/chapter-${index + 1}.xhtml`,
    label: chapter.label
  }));

  if (options.includeTableOfContents && book.chapters.length > 0) {
    resources.push(page("contents", "text/contents.xhtml", contentsXhtml(chapterItems)));
    spine.push("contents");
  }
  book.frontMatter.forEach((matter, index) => {
    const id = `front-matter-${index + 1}`;
    resources.push(page(id, `text/${id}.xhtml`, matterXhtml(matter, "front")));
    spine.push(id);
  });

  const bookFootnotes = resolveBookFootnotes(book, options);
  book.chapters.forEach((_, index) => {
    const id = `chapter-${index + 1}`;
    resources.push(
      page(id, `text/chapter-${index + 1}.xhtml`, chapterXhtml(book, options, index, imagePaths, bookFootnotes))
    );
    spine.push(id);
  });

  book.backMatter.forEach((matter, index) => {
    const id = `back-matter-${index + 1}`;
    resources.push(page(id, `text/${id}.xhtml`, matterXhtml(matter, "back")));
    spine.push(id);
  });
  if (bibliography && bibliography.entries.length > 0) {
    resources.push(page("bibliography", "text/bibliography.xhtml", bibliographyXhtml(bibliography)));
    spine.push("bibliography");
  }

  return {
    schemaVersion: 1,
    metadata: {
      identifier,
      title: book.title,
      language: "en",
      ...(book.author ? { creator: book.author } : {}),
      modified,
      generator: "ProseCraft"
    },
    resources,
    spine,
    nav: {
      heading: "Contents",
      items: chapterItems.map((item) => ({ href: item.href, label: item.label, level: 1 }))
    },
    ncx: true
  };
}
