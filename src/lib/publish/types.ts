import type { CslItem } from "../citations/csl";
import type { FormattedBibliographyEntry } from "../citations/format";
import { STYLES, type CitationLocale, type CitationStyleId } from "../citations/styles";
import { isEmbeddedImageSrc } from "../sanitize";
import type { DocumentMeta } from "../story-meta";
import { normalizeMatterPages, type MatterPage } from "./matter";
import {
  BUILTIN_STYLE_IDS,
  normalizeCustomStyles,
  type BuiltinStyleId,
  type CustomExportStyle
} from "./presets";

export const SPACE_NAMES = ["Wiki"] as const;
export type SpaceName = (typeof SPACE_NAMES)[number];

export type LabelColor = "grey" | "amber" | "green" | "blue" | "orange" | "purple" | "red" | "pink";
export type LabelDef = { id: string; name: string; color: LabelColor };

export type ChapterData = { id: string; title: string; expanded: boolean; summary?: string; trashed?: boolean; labelId?: string };
export type BinderFolder = { id: string; title: string; parentId: string | null };
export type NoteFolder = BinderFolder;
export type ResearchFolder = BinderFolder;

export type ResearchFile = {
  id: string;
  kind: "file";
  folderId: string | null;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  storageKey: string;
  addedAt: number;
};

export type ResearchLink = {
  id: string;
  kind: "link";
  folderId: string | null;
  title: string;
  url: string;
  description?: string;
  addedAt: number;
};

export type ResearchItem = ResearchFile | ResearchLink;

/**
 * Structured profile stored on character documents.
 *
 * Every field is a free-form string (rather than a number or enum) so writers
 * can capture things like "early 40s", "she/they", or "a small village in the
 * north" without fighting a strict form. The character's name lives on
 * `DocumentData.title`, so it appears in the sidebar, Storyboard sources, and
 * the title heading; `DocumentData.content` holds free-form notes.
 */
export type CharacterSheet = {
  role: string;
  age: string;
  gender: string;
  pronouns: string;
  ethnicity: string;
  occupation: string;
  appearance: string;
  voice: string;
  personality: string;
  background: string;
  motivations: string;
  flaws: string;
  hobbies: string;
  relationships: string;
};

/**
 * Structured profile stored on place documents. As with {@link CharacterSheet},
 * every field is free-form text and the location's name lives on
 * `DocumentData.title`; `DocumentData.content` holds free-form notes.
 */
export type PlaceSheet = {
  type: string;
  region: string;
  climate: string;
  population: string;
  government: string;
  economy: string;
  appearance: string;
  atmosphere: string;
  landmarks: string;
  history: string;
  culture: string;
  inhabitants: string;
  significance: string;
  dangers: string;
};

/** Definition of a footnote attached to a document. */
export type FootnoteDef = {
  id: string;
  html: string;
};

export type DocumentData = {
  id: string;
  title: string;
  content: string;
  markdownSource?: string;
  chapterId?: string;
  space?: SpaceName;
  /** Writing mode; absent means prose. */
  format?: "prose" | "screenplay";
  folderId?: string;
  trashed?: boolean;
  trashedWithChapterId?: string;
  /** Id of a project label (see `ProjectData.labels`). */
  labelId?: string;
  /** Footnotes referenced in `content`, stored as sanitized inline HTML. */
  footnotes?: FootnoteDef[];
  /**
   * Legacy structured profiles from the former Characters and Places spaces.
   * They are converted into page content by the Wiki migration and are never
   * written by the current editor.
   */
  character?: CharacterSheet;
  place?: PlaceSheet;
  /**
   * Optional story metadata (page kind, aliases, relations, sheet values).
   * It is never read by the export formats.
   */
  meta?: DocumentMeta;
};

export type ExportFormat = "pdf" | "epub" | "docx" | "markdown" | "html" | "text" | "fountain" | "screenplay-pdf";
/** Built-in style identifiers. Custom styles use string IDs from `customStyles`. */
export type StylePreset = BuiltinStyleId;
export type SceneSeparator = "blank" | "asterisks" | "hash" | "line" | "none";

export const COVER_MODE_IDS = ["none", "image", "generated"] as const;
export type CoverMode = (typeof COVER_MODE_IDS)[number];

export const COVER_DESIGN_IDS = ["classic", "modern", "minimal", "bold"] as const;
export type CoverDesign = (typeof COVER_DESIGN_IDS)[number];

export const COVER_PALETTE_IDS = ["ink", "sage", "clay", "ocean", "plum"] as const;
export type CoverPalette = (typeof COVER_PALETTE_IDS)[number];

export type CoverOptions = {
  mode: CoverMode;
  /** Embedded data URL for an uploaded cover; empty in generated/none modes. */
  image: string;
  design: CoverDesign;
  palette: CoverPalette;
};

/** Resolved, render-ready cover art. Generated covers are not persisted. */
export type CompiledCover = {
  dataUrl: string;
  width: number;
  height: number;
  mediaType: "image/png" | "image/jpeg" | "image/webp";
  /** Used behind the cover when the page and image aspect ratios differ. */
  background: string;
};

export type PublishOptions = {
  format: ExportFormat;
  /** A built-in style ID or the ID of an entry in `customStyles`. */
  style: string;
  /** Project-owned styles, stored with the rest of the publishing settings. */
  customStyles: CustomExportStyle[];
  cover: CoverOptions;
  includeTitlePage: boolean;
  includeCopyrightPage: boolean;
  includeTableOfContents: boolean;
  includeChapterTitles: boolean;
  includeSceneTitles: boolean;
  pageBreakBeforeChapters: boolean;
  sceneSeparator: SceneSeparator;
  dropCaps: boolean;
  footnotesRestartPerChapter: boolean;
  citationStyle?: CitationStyleId;
  citationLocale?: CitationLocale;
  includeBibliography?: boolean;
  subtitle: string;
  copyright: string;
  dedication: string;
  frontMatter: MatterPage[];
  backMatter: MatterPage[];
};

export type CompiledFootnote = {
  /** Original footnote ID from `DocumentData.footnotes`. */
  id: string;
  /** Sanitized inline HTML of the footnote body. */
  html: string;
  /** 1-based number in manuscript compile order. */
  number: number;
};

export type CompiledScene = {
  id: string;
  sourceId: string;
  title: string;
  html: string;
  text: string;
  words: number;
  footnotes?: CompiledFootnote[];
};

export type CompiledChapter = {
  id: string;
  label: string;
  title: string;
  scenes: CompiledScene[];
  words: number;
};

export type CompiledMatterPage = {
  id: string;
  title: string;
  body: string;
  blank?: boolean;
};

export type CompiledBibliography = {
  heading: string;
  style: CitationStyleId;
  locale: CitationLocale;
  entries: FormattedBibliographyEntry[];
};

export type CompiledBook = {
  title: string;
  subtitle: string;
  author: string;
  copyright: string;
  dedication: string;
  frontMatter: CompiledMatterPage[];
  backMatter: CompiledMatterPage[];
  chapters: CompiledChapter[];
  words: number;
  scenes: number;
  /** Project citation library available at export time. */
  citations?: CslItem[];
  /** Formatted bibliography produced when citations are present and enabled. */
  bibliography?: CompiledBibliography;
  /** Attached at preview/export time; generated covers are never persisted. */
  cover?: CompiledCover;
};

export type ExportPayload = {
  blob: Blob;
  filename: string;
  extension: string;
  formatName: string;
  /** Set when the Rust writer produces the file instead of the Blob (ADR 0002). */
  nativeDocx?: string;
  nativeEpub?: string;
};

export const FORMAT_INFO: Record<ExportFormat, {
  label: string;
  extension: string;
  formatName: string;
  description: string;
}> = {
  pdf: {
    label: "PDF",
    extension: "pdf",
    formatName: "PDF document",
    description: "Print-ready pages for reading or proofing."
  },
  epub: {
    label: "EPUB",
    extension: "epub",
    formatName: "EPUB ebook",
    description: "Reflowable ebook for e-readers and tablets."
  },
  docx: {
    label: "DOCX",
    extension: "docx",
    formatName: "Word document",
    description: "Editable manuscript for Word or Pages."
  },
  markdown: {
    label: "Markdown",
    extension: "md",
    formatName: "Markdown document",
    description: "Plain structured text for writing tools."
  },
  html: {
    label: "HTML",
    extension: "html",
    formatName: "HTML document",
    description: "A styled, self-contained web page."
  },
  text: {
    label: "Plain text",
    extension: "txt",
    formatName: "Plain text document",
    description: "Clean text with no formatting."
  },
  fountain: {
    label: "Fountain",
    extension: "fountain",
    formatName: "Fountain screenplay",
    description: "Plain-text screenplay format for screenwriting apps."
  },
  "screenplay-pdf": {
    label: "Screenplay PDF",
    extension: "pdf",
    formatName: "Screenplay PDF",
    description: "US Letter pages in industry screenplay format."
  }
};

export const FORMAT_ORDER: ExportFormat[] = ["pdf", "epub", "docx", "markdown", "html", "text"];
/** Formats that only make sense for projects with screenplay documents. */
export const SCREENPLAY_FORMAT_ORDER: ExportFormat[] = ["fountain", "screenplay-pdf"];

export function defaultPublishOptions(): PublishOptions {
  return {
    format: "pdf",
    style: "manuscript",
    customStyles: [],
    cover: {
      mode: "none",
      image: "",
      design: "classic",
      palette: "ink"
    },
    includeTitlePage: true,
    includeCopyrightPage: false,
    includeTableOfContents: false,
    includeChapterTitles: true,
    includeSceneTitles: false,
    pageBreakBeforeChapters: true,
    sceneSeparator: "hash",
    dropCaps: true,
    footnotesRestartPerChapter: false,
    citationStyle: "apa7",
    citationLocale: "en",
    includeBibliography: true,
    subtitle: "",
    copyright: "",
    dedication: "",
    frontMatter: [],
    backMatter: []
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCover(value: unknown, defaults: CoverOptions): CoverOptions {
  if (!isRecord(value)) return defaults;
  const mode = COVER_MODE_IDS.includes(value.mode as CoverMode)
    ? value.mode as CoverMode
    : defaults.mode;
  const design = COVER_DESIGN_IDS.includes(value.design as CoverDesign)
    ? value.design as CoverDesign
    : defaults.design;
  const palette = COVER_PALETTE_IDS.includes(value.palette as CoverPalette)
    ? value.palette as CoverPalette
    : defaults.palette;
  const image = typeof value.image === "string" && isEmbeddedImageSrc(value.image)
    ? value.image
    : "";
  return {
    mode: mode === "image" && !image ? "none" : mode,
    image: mode === "image" ? image : "",
    design,
    palette
  };
}

export function normalizePublishOptions(value: unknown): PublishOptions {
  const defaults = defaultPublishOptions();
  if (!isRecord(value)) return defaults;
  const formats = [...FORMAT_ORDER, ...SCREENPLAY_FORMAT_ORDER];
  const customStyles = normalizeCustomStyles(value.customStyles);
  const styleIds = new Set<string>([
    ...BUILTIN_STYLE_IDS,
    ...customStyles.map((style) => style.id)
  ]);
  const style = typeof value.style === "string" && styleIds.has(value.style)
    ? value.style
    : defaults.style;
  const separators: SceneSeparator[] = ["blank", "asterisks", "hash", "line", "none"];
  const citationStyleIds = new Set<string>(STYLES.map((entry) => entry.id));
  const citationStyle = typeof value.citationStyle === "string" && citationStyleIds.has(value.citationStyle)
    ? value.citationStyle as CitationStyleId
    : defaults.citationStyle;
  const citationLocale: CitationLocale = value.citationLocale === "de" || value.citationLocale === "en"
    ? value.citationLocale
    : (defaults.citationLocale ?? "en");
  return {
    format: formats.includes(value.format as ExportFormat) ? value.format as ExportFormat : defaults.format,
    style,
    customStyles,
    cover: normalizeCover(value.cover, defaults.cover),
    includeTitlePage: typeof value.includeTitlePage === "boolean" ? value.includeTitlePage : defaults.includeTitlePage,
    includeCopyrightPage: typeof value.includeCopyrightPage === "boolean" ? value.includeCopyrightPage : defaults.includeCopyrightPage,
    includeTableOfContents: typeof value.includeTableOfContents === "boolean" ? value.includeTableOfContents : defaults.includeTableOfContents,
    includeChapterTitles: typeof value.includeChapterTitles === "boolean" ? value.includeChapterTitles : defaults.includeChapterTitles,
    includeSceneTitles: typeof value.includeSceneTitles === "boolean" ? value.includeSceneTitles : defaults.includeSceneTitles,
    pageBreakBeforeChapters: typeof value.pageBreakBeforeChapters === "boolean" ? value.pageBreakBeforeChapters : defaults.pageBreakBeforeChapters,
    sceneSeparator: separators.includes(value.sceneSeparator as SceneSeparator) ? value.sceneSeparator as SceneSeparator : defaults.sceneSeparator,
    dropCaps: typeof value.dropCaps === "boolean" ? value.dropCaps : defaults.dropCaps,
    footnotesRestartPerChapter: typeof value.footnotesRestartPerChapter === "boolean"
      ? value.footnotesRestartPerChapter
      : defaults.footnotesRestartPerChapter,
    citationStyle,
    citationLocale,
    includeBibliography: typeof value.includeBibliography === "boolean"
      ? value.includeBibliography
      : defaults.includeBibliography,
    subtitle: typeof value.subtitle === "string" ? value.subtitle.slice(0, 200) : defaults.subtitle,
    copyright: typeof value.copyright === "string" ? value.copyright.slice(0, 500) : defaults.copyright,
    dedication: typeof value.dedication === "string" ? value.dedication.slice(0, 1000) : defaults.dedication,
    frontMatter: normalizeMatterPages(value.frontMatter),
    backMatter: normalizeMatterPages(value.backMatter)
  };
}

/** Longest allowed value for a single structured-sheet field. */
export const SHEET_FIELD_LIMIT = 8000;

/** Every character-sheet field, in display order. */
export const CHARACTER_FIELD_KEYS = [
  "role",
  "age",
  "gender",
  "pronouns",
  "ethnicity",
  "occupation",
  "appearance",
  "voice",
  "personality",
  "background",
  "motivations",
  "flaws",
  "hobbies",
  "relationships"
] as const satisfies ReadonlyArray<keyof CharacterSheet>;

/** An empty profile for a newly created character. */
export function emptyCharacterSheet(): CharacterSheet {
  return {
    role: "",
    age: "",
    gender: "",
    pronouns: "",
    ethnicity: "",
    occupation: "",
    appearance: "",
    voice: "",
    personality: "",
    background: "",
    motivations: "",
    flaws: "",
    hobbies: "",
    relationships: ""
  };
}

/**
 * Coerces unknown persisted data into a complete character sheet. Missing or
 * non-string fields fall back to "", so partially written or older records load
 * without throwing.
 */
export function normalizeCharacterSheet(value: unknown): CharacterSheet {
  const sheet = emptyCharacterSheet();
  if (!isRecord(value)) return sheet;
  for (const key of CHARACTER_FIELD_KEYS) {
    const field = value[key];
    if (typeof field === "string") sheet[key] = field.slice(0, SHEET_FIELD_LIMIT);
  }
  return sheet;
}

/** Every place-sheet field, in display order. */
export const PLACE_FIELD_KEYS = [
  "type",
  "region",
  "climate",
  "population",
  "government",
  "economy",
  "appearance",
  "atmosphere",
  "landmarks",
  "history",
  "culture",
  "inhabitants",
  "significance",
  "dangers"
] as const satisfies ReadonlyArray<keyof PlaceSheet>;

/** An empty profile for a newly created place. */
export function emptyPlaceSheet(): PlaceSheet {
  return {
    type: "",
    region: "",
    climate: "",
    population: "",
    government: "",
    economy: "",
    appearance: "",
    atmosphere: "",
    landmarks: "",
    history: "",
    culture: "",
    inhabitants: "",
    significance: "",
    dangers: ""
  };
}

/**
 * Coerces unknown persisted data into a complete place sheet. Missing or
 * non-string fields fall back to "", so partially written or older records load
 * without throwing.
 */
export function normalizePlaceSheet(value: unknown): PlaceSheet {
  const sheet = emptyPlaceSheet();
  if (!isRecord(value)) return sheet;
  for (const key of PLACE_FIELD_KEYS) {
    const field = value[key];
    if (typeof field === "string") sheet[key] = field.slice(0, SHEET_FIELD_LIMIT);
  }
  return sheet;
}

export function slugifyFilename(value: string): string {
  const slug = value
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\s-]+/gu, "")
    .trim()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  // Keep the generated name within a safe filesystem component length even
  // for wide scripts such as CJK.
  const clipped = Array.from(slug).slice(0, 60).join("").replace(/-+$/g, "");
  return clipped || "untitled";
}
