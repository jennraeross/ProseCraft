<script lang="ts">
  import { tick } from "svelte";
  import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "@lucide/svelte";
  import type { CslItem } from "./citations/csl";
  import {
    STYLES,
    type CitationLocale,
    type CitationStyleId
  } from "./citations/styles";
  import {
    defaultPreviewPalette,
    readPreviewPalette,
    type ColorScheme,
    type PreviewPalette
  } from "./color-schemes";
  import { compileBook, estimatedPages } from "./publish/compile";
  import {
    COVER_ACCEPT,
    COVER_DESIGNS,
    COVER_PALETTES,
    imageFileToCoverDataUrl,
    resolveCoverImage
  } from "./publish/cover";
  import { renderExport } from "./publish/export";
  import { buildPreviewHtml } from "./publish/html";
  import {
    BACK_MATTER_PRESETS,
    createMatterPage,
    FRONT_MATTER_PRESETS,
    MATTER_BODY_LIMIT,
    MATTER_PAGE_LIMIT,
    MATTER_TITLE_LIMIT,
    type MatterPage
  } from "./publish/matter";
  import { fitPreviewFrame, paginatePreview } from "./publish/preview-pagination";
  import {
    createCustomStyle,
    MAX_CUSTOM_STYLES,
    normalizeCustomDraft,
    resolveStyleTokens,
    styleSummaries,
    type CustomExportStyle
  } from "./publish/presets";
  import { saveExport } from "./publish/save";
  import { listManuscriptSections } from "./publish/sections";
  import StyleEditorDialog from "./publish/StyleEditorDialog.svelte";
  import { hasRichPlaceholders } from "./rich/model";
  import { prepareBookSectionRichContent } from "./rich/prepare";
  import {
    FORMAT_INFO,
    FORMAT_ORDER,
    SCREENPLAY_FORMAT_ORDER,
    slugifyFilename,
    type ChapterData,
    type CompiledBook,
    type CompiledCover,
    type CoverMode,
    type DocumentData,
    type ExportFormat,
    type PublishOptions,
    type SceneSeparator
  } from "./publish/types";
  import type { MessageKey } from "$lib/i18n/catalog";
  import { formatNumber } from "$lib/i18n/format";
  import { localeState, t } from "$lib/i18n/state.svelte";

  type Props = {
    chapters: ChapterData[];
    documents: DocumentData[];
    projectName: string;
    authorName: string;
    options: PublishOptions;
    theme: "light" | "dark";
    colorScheme: ColorScheme;
    citations?: CslItem[];
    citationsCount?: number;
    onOptionsChange: (options: PublishOptions) => void;
    beforeExport: () => Promise<void>;
    onOpenSources?: () => void;
  };

  let {
    chapters,
    documents,
    projectName,
    authorName,
    options,
    theme,
    colorScheme,
    citations = [],
    citationsCount = citations.length,
    onOptionsChange,
    beforeExport,
    onOpenSources
  }: Props = $props();

  let previewPalette = $state<PreviewPalette>(
    typeof document === "undefined" ? defaultPreviewPalette : readPreviewPalette()
  );
  let exporting = $state(false);
  let styleDraft = $state<CustomExportStyle | null>(null);
  let styleDraftIsNew = $state(false);
  let styleDraftDeleteArmed = $state(false);
  let frontMatterPreset = $state(FRONT_MATTER_PRESETS[0].label);
  let backMatterPreset = $state(BACK_MATTER_PRESETS[0].label);
  let coverImageInput = $state<HTMLInputElement>();
  let coverAsset = $state<CompiledCover | null>(null);
  let coverBusy = $state(false);
  let coverError = $state("");
  let coverRequest = 0;
  let previewFrame = $state<HTMLIFrameElement>();
  let previewNav = $state<HTMLElement>();
  let previewSectionId = $state("");
  let status = $state<{ tone: "idle" | "success" | "error"; message: string }>({
    tone: "idle",
    message: ""
  });

  const separatorOptions: Array<{ value: SceneSeparator; label?: string; labelKey?: MessageKey }> = [
    { value: "hash", label: "#" },
    { value: "asterisks", label: "* * *" },
    { value: "line", labelKey: "separator.rule" },
    { value: "blank", labelKey: "separator.blank" },
    { value: "none", labelKey: "separator.none" }
  ];

  const FORMAT_KEYS: Record<ExportFormat, { label: MessageKey; description: MessageKey }> = {
    pdf: { label: "format.pdf.label", description: "format.pdf.description" },
    epub: { label: "format.epub.label", description: "format.epub.description" },
    docx: { label: "format.docx.label", description: "format.docx.description" },
    markdown: { label: "format.markdown.label", description: "format.markdown.description" },
    html: { label: "format.html.label", description: "format.html.description" },
    text: { label: "format.text.label", description: "format.text.description" },
    fountain: { label: "format.fountain.label", description: "format.fountain.description" },
    "screenplay-pdf": {
      label: "format.screenplayPdf.label",
      description: "format.screenplayPdf.description"
    }
  };

  const PRESET_KEYS: Record<string, { label: MessageKey; detail: MessageKey }> = {
    manuscript: { label: "preset.manuscript.label", detail: "preset.manuscript.detail" },
    classic: { label: "preset.classic.label", detail: "preset.classic.detail" },
    modern: { label: "preset.modern.label", detail: "preset.modern.detail" },
    ebook: { label: "preset.ebook.label", detail: "preset.ebook.detail" }
  };

  const COVER_DESIGN_KEYS: Record<string, { label: MessageKey; detail: MessageKey }> = {
    classic: { label: "coverDesign.classic.label", detail: "coverDesign.classic.detail" },
    modern: { label: "coverDesign.modern.label", detail: "coverDesign.modern.detail" },
    minimal: { label: "coverDesign.minimal.label", detail: "coverDesign.minimal.detail" },
    bold: { label: "coverDesign.bold.label", detail: "coverDesign.bold.detail" }
  };

  const COVER_PALETTE_KEYS: Record<string, MessageKey> = {
    ink: "coverPalette.ink",
    sage: "coverPalette.sage",
    clay: "coverPalette.clay",
    ocean: "coverPalette.ocean",
    plum: "coverPalette.plum"
  };

  function formatLabel(format: ExportFormat): string {
    return t(FORMAT_KEYS[format].label);
  }

  function formatDescription(format: ExportFormat): string {
    return t(FORMAT_KEYS[format].description);
  }

  function styleLabel(entry: { id: string; label: string; custom: boolean }): string {
    const keys = PRESET_KEYS[entry.id];
    return entry.custom || !keys ? entry.label : t(keys.label);
  }

  function styleDetail(entry: { id: string; detail: string; custom: boolean }): string {
    const keys = PRESET_KEYS[entry.id];
    return entry.custom || !keys ? entry.detail : t(keys.detail);
  }

  function designLabel(design: { id: string; label: string }): string {
    const keys = COVER_DESIGN_KEYS[design.id];
    return keys ? t(keys.label) : design.label;
  }

  function designDetail(design: { id: string; detail: string }): string {
    const keys = COVER_DESIGN_KEYS[design.id];
    return keys ? t(keys.detail) : design.detail;
  }

  function paletteLabel(palette: { id: string; label: string }): string {
    const key = COVER_PALETTE_KEYS[palette.id];
    return key ? t(key) : palette.label;
  }

  let compiled = $derived(compileBook({
    title: projectName,
    author: authorName,
    subtitle: options.subtitle,
    copyright: options.copyright,
    dedication: options.dedication,
    frontMatter: options.frontMatter,
    backMatter: options.backMatter,
    chapters,
    documents,
    footnotesRestartPerChapter: options.footnotesRestartPerChapter,
    citations,
    citationStyle: options.citationStyle,
    citationLocale: options.citationLocale,
    includeBibliography: options.includeBibliography
  }));
  let hasScreenplayDocuments = $derived(documents.some((document) => document.format === "screenplay"));
  let formatEntries = $derived(
    hasScreenplayDocuments ? [...FORMAT_ORDER, ...SCREENPLAY_FORMAT_ORDER] : FORMAT_ORDER
  );
  let styleEntries = $derived(styleSummaries(options.customStyles));
  let selectedStyle = $derived(resolveStyleTokens(options.style, options.customStyles));
  let selectedStyleName = $derived.by(() => {
    const entry = styleEntries.find((item) => item.id === options.style);
    return entry ? styleLabel(entry) : selectedStyle.label;
  });
  let canAddStyle = $derived(options.customStyles.length < MAX_CUSTOM_STYLES);
  let canAddFrontMatter = $derived(options.frontMatter.length < MATTER_PAGE_LIMIT);
  let canAddBackMatter = $derived(options.backMatter.length < MATTER_PAGE_LIMIT);
  let styleExistingLabels = $derived(
    styleEntries
      .filter((entry) => entry.id !== styleDraft?.id)
      .map((entry) => entry.label)
  );
  let previewOptions = $derived.by(() => {
    if (!styleDraft) return options;
    const draft = normalizeCustomDraft(styleDraft);
    const customStyles = options.customStyles.some((style) => style.id === draft.id)
      ? options.customStyles.map((style) => style.id === draft.id ? draft : style)
      : [...options.customStyles, draft];
    return { ...options, style: draft.id, customStyles };
  });
  let previewStyle = $derived(resolveStyleTokens(previewOptions.style, previewOptions.customStyles));
  let previewStyleName = $derived.by(() => {
    const entry = styleEntries.find((item) => item.id === previewOptions.style);
    return entry ? styleLabel(entry) : previewStyle.label;
  });
  let previewBook = $derived(coverAsset ? { ...compiled, cover: coverAsset } : compiled);
  let preparedPreviewBook = $state<CompiledBook | null>(null);
  let richPreparing = $state(false);
  let richPreviewRequest = 0;
  let coverDesign = $derived(
    COVER_DESIGNS.find((design) => design.id === options.cover.design) ?? COVER_DESIGNS[0]
  );
  let coverSummary = $derived(
    options.cover.mode === "none"
      ? t("publish.coverNone")
      : coverBusy
        ? t("publish.preparing")
        : options.cover.mode === "image"
          ? t("publish.coverImage")
          : designLabel(coverDesign)
  );
  let previewSections = $derived(listManuscriptSections(previewBook, options));
  let activePreviewSection = $derived(
    previewSections.find((section) => section.id === previewSectionId) ?? previewSections[0] ?? null
  );
  let previewSectionIndex = $derived(
    activePreviewSection
      ? previewSections.findIndex((section) => section.id === activePreviewSection.id)
      : -1
  );
  let previewGroups = $derived([
    {
      id: "front",
      label: t("publish.groupFront"),
      sections: previewSections.filter((section) => section.group === "front")
    },
    {
      id: "chapters",
      label: t("publish.groupChapters"),
      sections: previewSections.filter((section) => section.group === "chapters")
    },
    {
      id: "back",
      label: t("publish.groupBack"),
      sections: previewSections.filter((section) => section.group === "back")
    }
  ].filter((group) => group.sections.length > 0));
  let hasPreviewableContent = $derived(
    compiled.chapters.length > 0
    || compiled.frontMatter.length > 0
    || compiled.backMatter.length > 0
  );
  let paginatedPreview = $derived(options.format === "pdf" || options.format === "docx");
  let previewHtml = $derived(buildPreviewHtml(preparedPreviewBook ?? previewBook, previewOptions, {
    dark: theme === "dark",
    paginated: paginatedPreview,
    palette: previewPalette,
    section: activePreviewSection
  }));
  let frontMatterPageEstimate = $derived(
    (previewSections.some((section) => section.kind === "cover")
      && (options.format === "pdf" || options.format === "docx")
      ? 1
      : 0)
    + (options.includeTitlePage ? 1 : 0)
    + (options.includeCopyrightPage && compiled.copyright ? 1 : 0)
    + (compiled.dedication ? 1 : 0)
    + (options.includeTableOfContents && compiled.chapters.length > 0
      ? Math.max(1, Math.ceil(compiled.chapters.length / 24))
      : 0)
    + compiled.frontMatter.length
  );
  let backMatterPageEstimate = $derived(
    compiled.backMatter.length + (previewSections.some((section) => section.kind === "bibliography") ? 1 : 0)
  );
  let pageEstimate = $derived.by(() => {
    const bodyPages = estimatedPages(compiled.words, previewStyle.wordsPerPage);
    return bodyPages === null ? null : bodyPages + frontMatterPageEstimate + backMatterPageEstimate;
  });
  let filename = $derived(`${slugifyFilename(projectName)}.${FORMAT_INFO[options.format].extension}`);
  let canExport = $derived(compiled.scenes > 0 && !exporting);

  $effect(() => {
    const activeTheme = theme;
    const activeScheme = colorScheme;
    if (!activeTheme || !activeScheme) return;
    previewPalette = readPreviewPalette();
  });

  $effect(() => {
    const request = ++coverRequest;
    const currentOptions = previewOptions;
    const book = compiled;
    let cancelled = false;

    if (currentOptions.cover.mode === "none") {
      coverAsset = null;
      coverBusy = false;
      coverError = "";
      return () => {
        cancelled = true;
      };
    }

    coverBusy = true;
    resolveCoverImage(book, currentOptions)
      .then((asset) => {
        if (cancelled || request !== coverRequest) return;
        coverAsset = asset;
        coverError = "";
      })
      .catch((error) => {
        if (cancelled || request !== coverRequest) return;
        coverAsset = null;
        coverError = error instanceof Error ? error.message : t("publish.coverErrorPrepare");
      })
      .finally(() => {
        if (!cancelled && request === coverRequest) coverBusy = false;
      });

    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const book = previewBook;
    const section = activePreviewSection;
    const style = previewStyle;
    const palette = previewPalette;
    const request = ++richPreviewRequest;
    const needsRich = book.chapters.some((chapter) =>
      chapter.scenes.some((scene) => hasRichPlaceholders(scene.html))
    );
    if (!needsRich) {
      preparedPreviewBook = book;
      richPreparing = false;
      return;
    }

    richPreparing = true;
    const timer = setTimeout(() => {
      prepareBookSectionRichContent(book, section, {
        mode: "svg",
        bodySizePt: style.bodySizePt,
        color: palette.ink
      })
        .then((prepared) => {
          if (request !== richPreviewRequest) return;
          preparedPreviewBook = prepared;
        })
        .catch((error) => {
          console.error("Could not render equations or diagrams for the preview.", error);
          if (request === richPreviewRequest) preparedPreviewBook = book;
        })
        .finally(() => {
          if (request === richPreviewRequest) richPreparing = false;
        });
    }, 140);

    return () => clearTimeout(timer);
  });

  $effect(() => {
    const frame = previewFrame;
    if (!frame) return;
    const observer = new ResizeObserver(() => fitPreviewFrame(frame));
    observer.observe(frame);
    return () => observer.disconnect();
  });

  $effect(() => {
    const activeId = activePreviewSection?.id;
    const nav = previewNav;
    if (!activeId || !nav) return;
    tick().then(() => {
      if (previewNav !== nav) return;
      const items = Array.from(nav.querySelectorAll<HTMLElement>("[data-preview-section]"));
      const item = items.find((entry) => entry.dataset.previewSection === activeId);
      item?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  });

  async function handlePreviewFrameLoad() {
    const frame = previewFrame;
    const doc = frame?.contentDocument;
    if (!frame || !doc) return;
    await doc.fonts?.ready;
    if (previewFrame !== frame || frame.contentDocument !== doc) return;
    paginatePreview(doc);
    wirePreviewContents(doc);
    fitPreviewFrame(frame);
  }

  function selectPreviewSection(id: string) {
    previewSectionId = id;
  }

  function movePreviewSection(offset: number) {
    const next = previewSections[previewSectionIndex + offset];
    if (next) previewSectionId = next.id;
  }

  /**
   * Makes the Contents page jump between chapters without reloading the whole
   * book. The preview sandbox enables scripts so these handlers can run; its
   * srcdoc is generated entirely from escaped book content.
   */
  function wirePreviewContents(doc: Document) {
    for (const anchor of Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href^="#chapter-"]'))) {
      anchor.addEventListener("click", (event) => {
        const href = anchor.getAttribute("href");
        if (!href) return;
        const anchorId = href.slice(1);
        const section = previewSections.find((entry) =>
          entry.kind === "chapter"
          && entry.chapterId
          && `chapter-${entry.chapterId}` === anchorId
        );
        if (!section) return;
        event.preventDefault();
        previewSectionId = section.id;
      });
    }
  }

  function update<K extends keyof PublishOptions>(key: K, value: PublishOptions[K]) {
    onOptionsChange({ ...options, [key]: value });
  }

  function updateText(key: "subtitle" | "copyright" | "dedication", value: string) {
    onOptionsChange({ ...options, [key]: value });
  }

  function updateCover(patch: Partial<PublishOptions["cover"]>) {
    onOptionsChange({ ...options, cover: { ...options.cover, ...patch } });
  }

  function setCoverMode(mode: CoverMode) {
    coverError = "";
    updateCover({
      mode,
      image: mode === "image" ? options.cover.image : ""
    });
  }

  function removeCoverImage() {
    coverError = "";
    updateCover({ mode: "none", image: "" });
  }

  async function handleCoverFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    coverBusy = true;
    coverError = "";
    try {
      const image = await imageFileToCoverDataUrl(file);
      updateCover({ mode: "image", image });
    } catch (error) {
      coverError = error instanceof Error ? error.message : t("publish.coverErrorImage");
    } finally {
      coverBusy = false;
    }
  }

  function matterPages(placement: "front" | "back"): MatterPage[] {
    return placement === "front" ? options.frontMatter : options.backMatter;
  }

  function setMatterPages(placement: "front" | "back", pages: MatterPage[]) {
    const key = placement === "front" ? "frontMatter" : "backMatter";
    onOptionsChange({ ...options, [key]: pages });
  }

  function addMatterPage(placement: "front" | "back", presetLabel: string) {
    const pages = matterPages(placement);
    if (pages.length >= MATTER_PAGE_LIMIT) return;
    const presets = placement === "front" ? FRONT_MATTER_PRESETS : BACK_MATTER_PRESETS;
    const preset = presets.find((entry) => entry.label === presetLabel) ?? presets[0];
    setMatterPages(placement, [...pages, createMatterPage(preset.title, preset.blank === true)]);
  }

  function updateMatterPage(
    placement: "front" | "back",
    id: string,
    patch: Partial<Pick<MatterPage, "title" | "body">>
  ) {
    setMatterPages(
      placement,
      matterPages(placement).map((page) => page.id === id ? { ...page, ...patch } : page)
    );
  }

  function removeMatterPage(placement: "front" | "back", id: string) {
    setMatterPages(placement, matterPages(placement).filter((page) => page.id !== id));
  }

  function moveMatterPage(placement: "front" | "back", id: string, offset: -1 | 1) {
    const pages = [...matterPages(placement)];
    const index = pages.findIndex((page) => page.id === id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= pages.length) return;
    [pages[index], pages[target]] = [pages[target], pages[index]];
    setMatterPages(placement, pages);
  }

  function startNewStyle() {
    if (!canAddStyle || styleDraft) return;
    styleDraftIsNew = true;
    styleDraftDeleteArmed = false;
    styleDraft = createCustomStyle(options.style, options.customStyles);
  }

  function startEditStyle(id: string, armDelete = false) {
    if (styleDraft) return;
    const style = options.customStyles.find((entry) => entry.id === id);
    if (!style) return;
    styleDraftIsNew = false;
    styleDraftDeleteArmed = armDelete;
    styleDraft = { ...style };
  }

  function updateStyleDraft(draft: CustomExportStyle) {
    styleDraft = draft;
  }

  function saveStyleDraft(draft: CustomExportStyle) {
    const normalized = normalizeCustomDraft(draft);
    const label = normalized.label.trim();
    if (!label) return;
    const duplicate = styleEntries.some((entry) =>
      entry.id !== normalized.id && entry.label.trim().toLowerCase() === label.toLowerCase()
    );
    if (duplicate) return;
    const saved = { ...normalized, label };
    const exists = options.customStyles.some((style) => style.id === saved.id);
    if (!exists && options.customStyles.length >= MAX_CUSTOM_STYLES) return;
    const customStyles = exists
      ? options.customStyles.map((style) => style.id === saved.id ? saved : style)
      : [...options.customStyles, saved];
    onOptionsChange({ ...options, customStyles, style: saved.id });
    closeStyleEditor();
  }

  function deleteStyleDraft() {
    const draft = styleDraft;
    if (!draft || styleDraftIsNew) return;
    const customStyles = options.customStyles.filter((style) => style.id !== draft.id);
    onOptionsChange({
      ...options,
      customStyles,
      style: options.style === draft.id ? "manuscript" : options.style
    });
    closeStyleEditor();
  }

  function closeStyleEditor() {
    styleDraft = null;
    styleDraftDeleteArmed = false;
  }

  async function handleExport() {
    if (!canExport) return;
    const exportOptions = { ...options };
    exporting = true;
    status = { tone: "idle", message: t("publish.preparingManuscript") };
    try {
      await beforeExport();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));

      // Compile again after the active scene has been flushed to the project.
      const book = compileBook({
        title: projectName,
        author: authorName,
        subtitle: exportOptions.subtitle,
        copyright: exportOptions.copyright,
        dedication: exportOptions.dedication,
        frontMatter: exportOptions.frontMatter,
        backMatter: exportOptions.backMatter,
        chapters,
        documents,
        footnotesRestartPerChapter: exportOptions.footnotesRestartPerChapter,
        citations,
        citationStyle: exportOptions.citationStyle,
        citationLocale: exportOptions.citationLocale,
        includeBibliography: exportOptions.includeBibliography
      });
      const payload = await renderExport(book, exportOptions);
      const result = await saveExport(payload);
      if (result.outcome === "cancelled") {
        status = { tone: "idle", message: t("publish.cancelled") };
      } else if (result.outcome === "downloaded") {
        status = { tone: "success", message: t("publish.downloaded", { file: result.filename }) };
      } else {
        status = { tone: "success", message: t("publish.saved", { file: result.filename }) };
      }
    } catch (error) {
      console.error("Could not export the manuscript.", error);
      status = {
        tone: "error",
        message: error instanceof Error ? error.message : t("publish.exportFailed")
      };
    } finally {
      exporting = false;
    }
  }
</script>

<section class="publish-view" aria-label={t("publish.aria")}>
  <div class="publish-grid">
    <aside class="publish-controls">
      <header class="publish-heading">
        <span class="publish-eyebrow">{t("publish.eyebrow")}</span>
        <h1>{t("publish.title")}</h1>
        <p>{t("publish.intro")}</p>
      </header>

      <div class="publish-summary" aria-label={t("publish.summaryAria")}>
        <div><strong>{compiled.chapters.length}</strong><span>{t("publish.chapters")}</span></div>
        <div><strong>{compiled.scenes}</strong><span>{t("publish.scenes")}</span></div>
        <div><strong>{formatNumber(compiled.words, localeState.locale)}</strong><span>{t("publish.words")}</span></div>
        <div><strong>{pageEstimate === null ? "—" : formatNumber(pageEstimate, localeState.locale)}</strong><span>{pageEstimate === null ? t("publish.reflowable") : t("publish.pages")}</span></div>
      </div>

      <section class="publish-section">
        <div class="section-heading">
          <h2>{t("publish.format")}</h2>
          <span>{FORMAT_INFO[options.format].extension.toUpperCase()}</span>
        </div>
        <div class="format-grid">
          {#each formatEntries as format (format)}
            <button
              type="button"
              class="format-card"
              class:selected={options.format === format}
              aria-pressed={options.format === format}
              onclick={() => update("format", format)}
            >
              <span class="format-name">{formatLabel(format)}</span>
              <span class="format-ext">.{FORMAT_INFO[format].extension}</span>
              <span class="format-description">{formatDescription(format)}</span>
            </button>
          {/each}
        </div>
      </section>

      <section class="publish-section">
        <div class="section-heading">
          <h2>{t("publish.style")}</h2>
          <span>{selectedStyleName}</span>
        </div>
        <div class="style-list">
          {#each styleEntries as entry (entry.id)}
            <div class="style-card" class:selected={options.style === entry.id} class:custom={entry.custom}>
              <button
                type="button"
                class="style-select"
                aria-pressed={options.style === entry.id}
                onclick={() => update("style", entry.id)}
              >
                <span class="style-name">
                  <span class="style-label">{styleLabel(entry)}</span>
                  {#if entry.custom}<span class="style-badge">{t("publish.custom")}</span>{/if}
                </span>
                <span class="style-detail">{styleDetail(entry)}</span>
              </button>
              {#if entry.custom}
                <div class="style-actions">
                  <button
                    type="button"
                    class="style-action"
                    title={t("publish.editStyleAria", { name: entry.label })}
                    aria-label={t("publish.editStyleAria", { name: entry.label })}
                    onclick={() => startEditStyle(entry.id)}
                  ><Pencil size={13} aria-hidden="true" /></button>
                  <button
                    type="button"
                    class="style-action style-action-delete"
                    title={t("publish.deleteStyleAria", { name: entry.label })}
                    aria-label={t("publish.deleteStyleAria", { name: entry.label })}
                    onclick={() => startEditStyle(entry.id, true)}
                  ><Trash2 size={13} aria-hidden="true" /></button>
                </div>
              {/if}
            </div>
          {/each}
        </div>
        <button type="button" class="new-style-button" disabled={!canAddStyle} onclick={startNewStyle}>
          <Plus size={14} aria-hidden="true" /> {t("publish.newStyle")}
        </button>
        <p class="style-hint">
          {#if canAddStyle}
            {t("publish.styleHint")}
          {:else}
            {t("publish.styleLimit", { max: MAX_CUSTOM_STYLES })}
          {/if}
        </p>
      </section>

      <section class="publish-section">
        <div class="section-heading">
          <h2>{t("publish.cover")}</h2>
          <span>{coverSummary}</span>
        </div>
        <div class="cover-mode-tabs" role="group" aria-label={t("publish.coverAria")}>
          <button
            type="button"
            class:selected={options.cover.mode === "none"}
            aria-pressed={options.cover.mode === "none"}
            onclick={() => setCoverMode("none")}
          >{t("publish.coverNone")}</button>
          <button
            type="button"
            class:selected={options.cover.mode === "image"}
            aria-pressed={options.cover.mode === "image"}
            onclick={() => setCoverMode("image")}
          >{t("publish.coverImage")}</button>
          <button
            type="button"
            class:selected={options.cover.mode === "generated"}
            aria-pressed={options.cover.mode === "generated"}
            onclick={() => setCoverMode("generated")}
          >{t("publish.coverGenerated")}</button>
        </div>

        {#if options.cover.mode === "image"}
          <div class="cover-image-panel">
            <div class="cover-thumb" class:empty={!coverAsset}>
              {#if coverAsset}
                <img src={coverAsset.dataUrl} alt={t("publish.coverPreviewAlt")} />
              {:else}
                <span>{t("publish.coverNoImage")}</span>
              {/if}
            </div>
            <div class="cover-image-copy">
              <div class="cover-action-row">
                <button
                  type="button"
                  class="cover-action"
                  onclick={() => coverImageInput?.click()}
                >{options.cover.image ? t("publish.coverReplace") : t("publish.coverChoose")}</button>
                {#if options.cover.image}
                  <button
                    type="button"
                    class="cover-action cover-action-quiet"
                    onclick={removeCoverImage}
                  >{t("publish.coverRemove")}</button>
                {/if}
              </div>
              <p>{t("publish.coverFormats")}</p>
            </div>
          </div>
          <input
            bind:this={coverImageInput}
            class="cover-file-input"
            type="file"
            accept={COVER_ACCEPT}
            onchange={handleCoverFile}
          />
        {:else if options.cover.mode === "generated"}
          <div class="cover-generated-panel">
            <div class="cover-thumb" class:empty={!coverAsset}>
              {#if coverAsset}
                <img src={coverAsset.dataUrl} alt={t("publish.generatedPreviewAlt")} />
              {:else}
                <span>{t("publish.generating")}</span>
              {/if}
            </div>
            <div class="cover-generated-copy">
              <div class="cover-design-list">
                {#each COVER_DESIGNS as design (design.id)}
                  <button
                    type="button"
                    class="cover-design"
                    class:selected={options.cover.design === design.id}
                    aria-pressed={options.cover.design === design.id}
                    title={designDetail(design)}
                    onclick={() => updateCover({ design: design.id })}
                  >
                    <span class="cover-design-name">{designLabel(design)}</span>
                    <span class="cover-design-detail">{designDetail(design)}</span>
                  </button>
                {/each}
              </div>
              <div class="cover-palette-row" aria-label={t("publish.coverPalette")}>
                {#each COVER_PALETTES as palette (palette.id)}
                  <button
                    type="button"
                    class="cover-palette"
                    class:selected={options.cover.palette === palette.id}
                    style={`--swatch:${palette.background};--swatch-ink:${palette.ink}`}
                    aria-label={t("publish.paletteAria", { name: paletteLabel(palette) })}
                    aria-pressed={options.cover.palette === palette.id}
                    title={paletteLabel(palette)}
                    onclick={() => updateCover({ palette: palette.id })}
                  ></button>
                {/each}
              </div>
            </div>
          </div>
          <p class="cover-hint">{t("publish.coverAutoHint")}</p>
        {/if}
        {#if coverError}
          <p class="cover-error" role="alert">{coverError}</p>
        {/if}
        <p class="cover-hint">{t("publish.coverExportHint")}</p>
      </section>

      <section class="publish-section">
        <div class="section-heading"><h2>{t("publish.manuscript")}</h2></div>
        <div class="option-list">
          <label class="option-row">
            <input
              type="checkbox"
              checked={options.includeChapterTitles}
              onchange={(event) => update("includeChapterTitles", (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>
              <strong>{t("publish.chapterHeadings")}</strong>
              <small>{t("publish.chapterHeadingsHint")}</small>
            </span>
          </label>
          <label class="option-row">
            <input
              type="checkbox"
              checked={options.includeSceneTitles}
              onchange={(event) => update("includeSceneTitles", (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>
              <strong>{t("publish.sceneTitles")}</strong>
              <small>{t("publish.sceneTitlesHint")}</small>
            </span>
          </label>
          <label class="option-row">
            <input
              type="checkbox"
              checked={options.pageBreakBeforeChapters}
              onchange={(event) => update("pageBreakBeforeChapters", (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>
              <strong>{t("publish.pageBreak")}</strong>
              <small>{t("publish.pageBreakHint")}</small>
            </span>
          </label>
          <label class="option-row">
            <input
              type="checkbox"
              checked={options.dropCaps}
              onchange={(event) => update("dropCaps", (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>
              <strong>{t("publish.dropCaps")}</strong>
              <small>{t("publish.dropCapsHint")}</small>
            </span>
          </label>
          <label class="option-row option-row-select">
            <span>
              <strong>{t("publish.sceneSeparator")}</strong>
              <small>{t("publish.sceneSeparatorHint")}</small>
            </span>
            <select
              value={options.sceneSeparator}
              onchange={(event) => update("sceneSeparator", (event.currentTarget as HTMLSelectElement).value as SceneSeparator)}
            >
              {#each separatorOptions as separator (separator.value)}
                <option value={separator.value}>{separator.labelKey ? t(separator.labelKey) : separator.label}</option>
              {/each}
            </select>
          </label>
        </div>
      </section>

      <section class="publish-section">
        <div class="section-heading">
          <h2>{t("publish.citations")}</h2>
          <span>{t("publish.sourcesCount", { count: citationsCount })}</span>
        </div>
        <div class="option-list">
          <label class="option-row option-row-select">
            <span>
              <strong>{t("publish.citationStyle")}</strong>
              <small>{t("publish.citationStyleHint")}</small>
            </span>
            <select
              aria-label={t("publish.citationStyle")}
              value={options.citationStyle ?? "apa7"}
              onchange={(event) => update("citationStyle", (event.currentTarget as HTMLSelectElement).value as CitationStyleId)}
            >
              {#each STYLES as citationStyle (citationStyle.id)}
                <option value={citationStyle.id}>{citationStyle.label}</option>
              {/each}
            </select>
          </label>
          <label class="option-row option-row-select">
            <span>
              <strong>{t("publish.citationLanguage")}</strong>
              <small>{t("publish.citationLanguageHint")}</small>
            </span>
            <select
              aria-label={t("publish.citationLanguage")}
              value={options.citationLocale ?? "en"}
              onchange={(event) => update("citationLocale", (event.currentTarget as HTMLSelectElement).value as CitationLocale)}
            >
              <option value="en">English</option>
              <option value="de">Deutsch</option>
            </select>
          </label>
          <label class="option-row">
            <input
              type="checkbox"
              checked={options.includeBibliography ?? true}
              onchange={(event) => update("includeBibliography", (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>
              <strong>{t("publish.includeBibliography")}</strong>
              <small>{t("publish.includeBibliographyHint")}</small>
            </span>
          </label>
          {#if onOpenSources}
            <button type="button" class="new-style-button" onclick={onOpenSources}>
              {t("toolbar.sources")}
            </button>
          {/if}
        </div>
      </section>

      <details class="publish-section details-section">
        <summary>
          <span>{t("publish.frontMatter")}</span>
          <span class="details-hint">{t("publish.frontMatterHint")}</span>
        </summary>
        <div class="details-body">
          <label class="option-row">
            <input
              type="checkbox"
              checked={options.includeTitlePage}
              onchange={(event) => update("includeTitlePage", (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>
              <strong>{t("publish.titlePage")}</strong>
              <small>{t("publish.titlePageHint")}</small>
            </span>
          </label>
          <label class="text-field">
            <span>{t("publish.subtitle")}</span>
            <input
              type="text"
              value={options.subtitle}
              data-undo-key="publish-subtitle"
              maxlength="200"
              placeholder={t("publish.subtitlePlaceholder")}
              oninput={(event) => updateText("subtitle", (event.currentTarget as HTMLInputElement).value)}
            />
          </label>
          <label class="text-field">
            <span>{t("publish.copyright")}</span>
            <textarea
              value={options.copyright}
              data-undo-key="publish-copyright"
              maxlength="500"
              rows="2"
              placeholder={t("publish.copyrightPlaceholder")}
              oninput={(event) => updateText("copyright", (event.currentTarget as HTMLTextAreaElement).value)}
            ></textarea>
          </label>
          <label class="option-row">
            <input
              type="checkbox"
              checked={options.includeCopyrightPage}
              onchange={(event) => update("includeCopyrightPage", (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>
              <strong>{t("publish.copyrightPage")}</strong>
              <small>{t("publish.copyrightPageHint")}</small>
            </span>
          </label>
          <label class="text-field">
            <span>{t("publish.dedication")}</span>
            <textarea
              value={options.dedication}
              data-undo-key="publish-dedication"
              maxlength="1000"
              rows="2"
              placeholder={t("publish.dedicationPlaceholder")}
              oninput={(event) => updateText("dedication", (event.currentTarget as HTMLTextAreaElement).value)}
            ></textarea>
          </label>
          <label class="option-row">
            <input
              type="checkbox"
              checked={options.includeTableOfContents}
              onchange={(event) => update("includeTableOfContents", (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>
              <strong>{t("publish.toc")}</strong>
              <small>{t("publish.tocHint")}</small>
            </span>
          </label>
          <div class="matter-editor">
            <div class="matter-editor-heading">
              <strong>{t("publish.additionalPages")}</strong>
              <span>{options.frontMatter.length}/{MATTER_PAGE_LIMIT}</span>
            </div>
            <div class="matter-add-row">
              <select bind:value={frontMatterPreset}>
                {#each FRONT_MATTER_PRESETS as preset (preset.label)}
                  <option value={preset.label}>{preset.label}</option>
                {/each}
              </select>
              <button
                type="button"
                disabled={!canAddFrontMatter}
                onclick={() => addMatterPage("front", frontMatterPreset)}
              >{t("publish.addPage")}</button>
            </div>
            {#each options.frontMatter as page, index (page.id)}
              <div class="matter-page-card">
                <div class="matter-page-toolbar">
                  <input
                    class="matter-page-title"
                    type="text"
                    value={page.title}
                    data-undo-key={`matter-title:${page.id}`}
                    maxlength={MATTER_TITLE_LIMIT}
                    placeholder={page.blank && !page.title ? t("publish.blankPage") : t("publish.pageTitlePlaceholder")}
                    aria-label={t("publish.frontMatterTitleAria")}
                    oninput={(event) => updateMatterPage("front", page.id, { title: (event.currentTarget as HTMLInputElement).value })}
                  />
                  <button
                    type="button"
                    title={t("publish.movePageUp")}
                    aria-label={t("publish.moveUpAria", { name: page.title || t("publish.frontMatterPage") })}
                    disabled={index === 0}
                    onclick={() => moveMatterPage("front", page.id, -1)}
                  ><ArrowUp size={14} aria-hidden="true" /></button>
                  <button
                    type="button"
                    title={t("publish.movePageDown")}
                    aria-label={t("publish.moveDownAria", { name: page.title || t("publish.frontMatterPage") })}
                    disabled={index === options.frontMatter.length - 1}
                    onclick={() => moveMatterPage("front", page.id, 1)}
                  ><ArrowDown size={14} aria-hidden="true" /></button>
                  <button
                    type="button"
                    class="matter-page-remove"
                    title={t("publish.removePage")}
                    aria-label={t("publish.removePageAria", { name: page.title || t("publish.frontMatterPage") })}
                    onclick={() => removeMatterPage("front", page.id)}
                  ><Trash2 size={14} aria-hidden="true" /></button>
                </div>
                <textarea
                  value={page.body}
                  data-undo-key={`matter-body:${page.id}`}
                  maxlength={MATTER_BODY_LIMIT}
                  rows="3"
                  placeholder={t("publish.pageText")}
                  aria-label={t("publish.textAria", { name: page.title || t("publish.frontMatter") })}
                  oninput={(event) => updateMatterPage("front", page.id, { body: (event.currentTarget as HTMLTextAreaElement).value })}
                ></textarea>
              </div>
            {/each}
          </div>
        </div>
      </details>

      <details class="publish-section details-section">
        <summary>
          <span>{t("publish.backMatter")}</span>
          <span class="details-hint">{t("publish.backMatterHint")}</span>
        </summary>
        <div class="details-body">
          <div class="matter-editor">
            <div class="matter-editor-heading">
              <strong>{t("publish.additionalPages")}</strong>
              <span>{options.backMatter.length}/{MATTER_PAGE_LIMIT}</span>
            </div>
            <div class="matter-add-row">
              <select bind:value={backMatterPreset}>
                {#each BACK_MATTER_PRESETS as preset (preset.label)}
                  <option value={preset.label}>{preset.label}</option>
                {/each}
              </select>
              <button
                type="button"
                disabled={!canAddBackMatter}
                onclick={() => addMatterPage("back", backMatterPreset)}
              >{t("publish.addPage")}</button>
            </div>
            {#each options.backMatter as page, index (page.id)}
              <div class="matter-page-card">
                <div class="matter-page-toolbar">
                  <input
                    class="matter-page-title"
                    type="text"
                    value={page.title}
                    data-undo-key={`matter-title:${page.id}`}
                    maxlength={MATTER_TITLE_LIMIT}
                    placeholder={page.blank && !page.title ? t("publish.blankPage") : t("publish.pageTitlePlaceholder")}
                    aria-label={t("publish.backMatterTitleAria")}
                    oninput={(event) => updateMatterPage("back", page.id, { title: (event.currentTarget as HTMLInputElement).value })}
                  />
                  <button
                    type="button"
                    title={t("publish.movePageUp")}
                    aria-label={t("publish.moveUpAria", { name: page.title || t("publish.backMatterPage") })}
                    disabled={index === 0}
                    onclick={() => moveMatterPage("back", page.id, -1)}
                  ><ArrowUp size={14} aria-hidden="true" /></button>
                  <button
                    type="button"
                    title={t("publish.movePageDown")}
                    aria-label={t("publish.moveDownAria", { name: page.title || t("publish.backMatterPage") })}
                    disabled={index === options.backMatter.length - 1}
                    onclick={() => moveMatterPage("back", page.id, 1)}
                  ><ArrowDown size={14} aria-hidden="true" /></button>
                  <button
                    type="button"
                    class="matter-page-remove"
                    title={t("publish.removePage")}
                    aria-label={t("publish.removePageAria", { name: page.title || t("publish.backMatterPage") })}
                    onclick={() => removeMatterPage("back", page.id)}
                  ><Trash2 size={14} aria-hidden="true" /></button>
                </div>
                <textarea
                  value={page.body}
                  data-undo-key={`matter-body:${page.id}`}
                  maxlength={MATTER_BODY_LIMIT}
                  rows="3"
                  placeholder={t("publish.pageText")}
                  aria-label={t("publish.textAria", { name: page.title || t("publish.backMatter") })}
                  oninput={(event) => updateMatterPage("back", page.id, { body: (event.currentTarget as HTMLTextAreaElement).value })}
                ></textarea>
              </div>
            {/each}
          </div>
        </div>
      </details>

      <div class="export-panel">
        <div class="filename-row">
          <span>{t("publish.file")}</span>
          <code>{filename}</code>
        </div>
        <button class="export-manuscript" type="button" disabled={!canExport} onclick={handleExport}>
          {exporting ? t("publish.preparing") : t("publish.export", { format: formatLabel(options.format) })}
        </button>
        {#if status.message}
          <p class="export-status" class:success={status.tone === "success"} class:error={status.tone === "error"} role="status">
            {status.message}
          </p>
        {/if}
      </div>
    </aside>

    <section class="publish-preview" aria-label={t("publish.previewAria")}>
      <header class="preview-header">
        <div>
          <span class="publish-eyebrow">{t("publish.livePreview")}</span>
          <h2>{projectName || t("common.untitled")}</h2>
        </div>
        <span class="preview-badge">{previewStyleName} · {formatLabel(options.format)}</span>
      </header>
      {#if !hasPreviewableContent || !activePreviewSection}
        <div class="publish-empty">
          <strong>{t("publish.emptyTitle")}</strong>
          <p>{t("publish.emptyBody")}</p>
        </div>
      {:else}
        <div class="preview-workspace">
          <nav class="preview-nav" aria-label={t("publish.navigator")} bind:this={previewNav}>
            <div class="preview-nav-head">
              <span>{t("publish.navigate")}</span>
              <div class="preview-nav-steps">
                <button
                  type="button"
                  aria-label={t("publish.previousSection")}
                  title={t("publish.previousSection")}
                  disabled={previewSectionIndex <= 0}
                  onclick={() => movePreviewSection(-1)}
                ><ChevronLeft size={15} aria-hidden="true" /></button>
                <span>{previewSectionIndex + 1} / {previewSections.length}</span>
                <button
                  type="button"
                  aria-label={t("publish.nextSection")}
                  title={t("publish.nextSection")}
                  disabled={previewSectionIndex >= previewSections.length - 1}
                  onclick={() => movePreviewSection(1)}
                ><ChevronRight size={15} aria-hidden="true" /></button>
              </div>
            </div>
            <div class="preview-nav-groups">
              {#each previewGroups as group (group.id)}
                <section class="preview-nav-group" aria-labelledby={`preview-nav-${group.id}`}>
                  <h3 id={`preview-nav-${group.id}`}>{group.label}</h3>
                  <div class="preview-nav-items">
                    {#each group.sections as section, index (section.id)}
                      <button
                        type="button"
                        class="preview-nav-item"
                        class:active={activePreviewSection.id === section.id}
                        aria-current={activePreviewSection.id === section.id ? "page" : undefined}
                        data-preview-section={section.id}
                        title={section.label}
                        onclick={() => selectPreviewSection(section.id)}
                      >
                        {#if group.id === "chapters"}
                          <span class="preview-nav-number">{String(index + 1).padStart(2, "0")}</span>
                        {/if}
                        <span class="preview-nav-label">{section.label}</span>
                      </button>
                    {/each}
                  </div>
                </section>
              {/each}
            </div>
          </nav>
          <div class="preview-stage">
            <iframe
              class="preview-frame"
              class:dark={theme === "dark"}
              title={t("publish.previewFrame", { section: activePreviewSection.label })}
              sandbox="allow-same-origin allow-scripts"
              bind:this={previewFrame}
              onload={handlePreviewFrameLoad}
              srcdoc={previewHtml}
            ></iframe>
          </div>
        </div>
        <p class="preview-caption">
          {#if paginatedPreview}
            {t("publish.paginated", { section: activePreviewSection.label })}
          {:else}
            {t("publish.previewing", { section: activePreviewSection.label })}
          {/if}
          {t("publish.sectionOf", { current: previewSectionIndex + 1, total: previewSections.length })}
          {#if richPreparing}{t("publish.rendering")}{/if}
          {#if pageEstimate !== null}{t("publish.estimated", { count: pageEstimate })}{/if}
        </p>
      {/if}
    </section>
  </div>
</section>

{#if styleDraft}
  <StyleEditorDialog
    initial={styleDraft}
    isNew={styleDraftIsNew}
    existingLabels={styleExistingLabels}
    deleteArmed={styleDraftDeleteArmed}
    onChange={updateStyleDraft}
    onSave={saveStyleDraft}
    onCancel={closeStyleEditor}
    onDelete={deleteStyleDraft}
  />
{/if}

<style>
  .publish-view {
    width: min(100%, 1120px);
    flex: 1;
    min-width: 0;
    container-type: inline-size;
  }
  .publish-grid {
    display: grid;
    grid-template-columns: minmax(300px, 380px) minmax(0, 1fr);
    gap: 22px;
    align-items: start;
  }
  .publish-controls {
    min-width: 0;
    padding: 18px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface);
  }
  .publish-heading { padding: 1px 2px 15px; border-bottom: 1px solid var(--border-soft); }
  .publish-eyebrow { color: var(--eyebrow); font-size: 8px; font-weight: 700; letter-spacing: 1.2px; }
  .publish-heading h1 { margin: 7px 0 6px; color: var(--text-heading); font-family: var(--interface-font); font-size: 23px; font-weight: 500; letter-spacing: -.35px; }
  .publish-heading p { margin: 0; color: var(--text-muted); font-size: 10px; line-height: 1.55; }
  .publish-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; padding: 14px 0 15px; border-bottom: 1px solid var(--border-soft); }
  .publish-summary div { display: flex; min-width: 0; flex-direction: column; gap: 2px; }
  .publish-summary strong { overflow: hidden; color: var(--text-heading); font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; text-overflow: ellipsis; }
  .publish-summary span { color: var(--text-muted); font-size: 8px; letter-spacing: .25px; text-transform: uppercase; }
  .publish-section { padding: 15px 0; border-bottom: 1px solid var(--border-soft); }
  .section-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 9px; }
  .section-heading h2 { margin: 0; color: var(--text-heading); font-size: 10px; font-weight: 650; letter-spacing: .55px; text-transform: uppercase; }
  .section-heading > span { color: var(--text-muted); font-size: 8px; text-transform: uppercase; letter-spacing: .5px; }
  .format-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
  .format-card { display: flex; min-width: 0; flex-direction: column; gap: 2px; padding: 9px 10px; border: 1px solid var(--border-control); border-radius: 7px; background: var(--control-bg); color: var(--text-primary); cursor: pointer; text-align: left; transition: border-color .12s, background .12s, box-shadow .12s; }
  .format-card:hover { border-color: var(--accent-soft); background: var(--control-hover); }
  .format-card.selected { border-color: var(--accent); background: var(--selected-bg); box-shadow: 0 0 0 1px var(--accent-ring); }
  .format-name { color: var(--text-heading); font-size: 11px; font-weight: 600; }
  .format-ext { color: var(--eyebrow); font-family: ui-monospace, monospace; font-size: 8px; }
  .format-description { overflow: hidden; color: var(--text-muted); font-size: 8px; line-height: 1.35; text-overflow: ellipsis; }
  .style-list { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
  .style-card { position: relative; display: flex; min-width: 0; flex-direction: column; border: 1px solid var(--border-control); border-radius: 7px; background: var(--control-bg); color: var(--text-primary); transition: border-color .12s, background .12s, box-shadow .12s; }
  .style-card:hover { border-color: var(--accent-soft); background: var(--control-hover); }
  .style-card.selected { border-color: var(--accent); background: var(--selected-bg); box-shadow: 0 0 0 1px var(--accent-ring); }
  .style-select { display: flex; width: 100%; min-width: 0; flex-direction: column; gap: 3px; padding: 9px 10px; border: 0; border-radius: inherit; background: transparent; color: inherit; cursor: pointer; text-align: left; }
  .style-card.custom .style-select { padding-right: 48px; }
  .style-actions { position: absolute; top: 6px; right: 6px; display: flex; gap: 2px; }
  .style-action { width: 19px; height: 19px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--text-muted); cursor: pointer; font-size: 12px; line-height: 1; }
  .style-action:hover { background: var(--surface-raised); color: var(--text-heading); }
  .style-action-delete:hover { color: var(--danger); }
  .style-name { display: flex; align-items: center; gap: 4px; min-width: 0; color: var(--text-heading); font-family: var(--interface-font); font-size: 12px; font-weight: 600; }
  .style-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .style-badge { flex: 0 0 auto; padding: 1px 3px; border-radius: 2px; background: var(--accent); color: var(--accent-contrast); font-family: ui-sans-serif, sans-serif; font-size: 6px; font-weight: 700; letter-spacing: .35px; text-transform: uppercase; }
  .style-detail { color: var(--text-muted); font-size: 8px; line-height: 1.35; }
  .new-style-button { width: 100%; height: 29px; margin-top: 8px; border: 1px dashed var(--border-control); border-radius: 6px; background: transparent; color: var(--text-secondary); cursor: pointer; font-family: inherit; font-size: 9px; font-weight: 550; transition: border-color .12s, background .12s, color .12s; }
  .new-style-button:hover:not(:disabled) { border-color: var(--accent-soft); background: var(--control-hover); color: var(--text-heading); }
  .new-style-button:disabled { cursor: default; opacity: .45; }
  .style-hint { margin: 6px 0 0; color: var(--text-muted); font-size: 8px; line-height: 1.4; }
  .cover-mode-tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; padding: 3px; border: 1px solid var(--border-control); border-radius: 6px; background: var(--control-bg); }
  .cover-mode-tabs button { height: 25px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--text-secondary); cursor: pointer; font-family: inherit; font-size: 9px; font-weight: 550; }
  .cover-mode-tabs button:hover { background: var(--control-hover); color: var(--text-heading); }
  .cover-mode-tabs button.selected { background: var(--selected-bg); color: var(--text-heading); box-shadow: 0 0 0 1px var(--accent-ring); }
  .cover-image-panel, .cover-generated-panel { display: flex; align-items: flex-start; gap: 10px; margin-top: 9px; }
  .cover-thumb { display: flex; width: 64px; height: 96px; flex: 0 0 auto; align-items: center; justify-content: center; overflow: hidden; border: 1px solid var(--border-control); border-radius: 4px; background: var(--surface-raised); color: var(--text-muted); font-size: 8px; line-height: 1.35; text-align: center; }
  .cover-thumb.empty { border-style: dashed; }
  .cover-thumb img { display: block; width: 100%; height: 100%; background: #fff; object-fit: contain; }
  .cover-image-copy, .cover-generated-copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 6px; }
  .cover-action-row { display: flex; flex-wrap: wrap; gap: 4px; }
  .cover-action { height: 26px; padding: 0 8px; border: 1px solid var(--border-control); border-radius: 5px; background: var(--control-bg); color: var(--text-secondary); cursor: pointer; font-family: inherit; font-size: 9px; font-weight: 550; }
  .cover-action:hover { border-color: var(--accent-soft); background: var(--control-hover); color: var(--text-heading); }
  .cover-action-quiet { color: var(--text-muted); }
  .cover-image-copy p { margin: 0; color: var(--text-muted); font-size: 8px; line-height: 1.4; }
  .cover-hint { margin: 7px 0 0; color: var(--text-muted); font-size: 8px; line-height: 1.4; }
  .cover-error { margin: 7px 0 0; color: var(--danger); font-size: 8px; line-height: 1.4; }
  .cover-file-input { display: none; }
  .cover-design-list { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
  .cover-design { display: flex; min-width: 0; flex-direction: column; gap: 2px; padding: 6px 7px; border: 1px solid var(--border-control); border-radius: 5px; background: var(--control-bg); color: var(--text-secondary); cursor: pointer; font-family: inherit; text-align: left; }
  .cover-design:hover { border-color: var(--accent-soft); background: var(--control-hover); }
  .cover-design.selected { border-color: var(--accent); background: var(--selected-bg); box-shadow: 0 0 0 1px var(--accent-ring); }
  .cover-design-name { color: var(--text-heading); font-size: 9px; font-weight: 600; }
  .cover-design-detail { overflow: hidden; color: var(--text-muted); font-size: 7px; line-height: 1.35; text-overflow: ellipsis; }
  .cover-palette-row { display: flex; align-items: center; gap: 6px; margin-top: 7px; }
  .cover-palette { position: relative; width: 19px; height: 19px; padding: 0; border: 2px solid transparent; border-radius: 50%; background: var(--swatch); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .22); cursor: pointer; }
  .cover-palette.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent-ring); }
  .cover-mode-tabs button:focus-visible, .cover-design:focus-visible, .cover-action:focus-visible, .cover-palette:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .option-list { display: flex; flex-direction: column; gap: 9px; }
  .option-row { display: flex; align-items: flex-start; gap: 8px; color: var(--text-nav); cursor: pointer; }
  .option-row input { width: 13px; height: 13px; flex: 0 0 auto; margin: 1px 0 0; accent-color: var(--accent-strong); }
  .option-row > span { display: flex; min-width: 0; flex-direction: column; gap: 1px; }
  .option-row strong { color: var(--text-primary); font-size: 10px; font-weight: 550; }
  .option-row small { color: var(--text-muted); font-size: 8px; line-height: 1.4; }
  .option-row-select { align-items: center; justify-content: space-between; gap: 12px; }
  .option-row-select select { width: 105px; height: 27px; flex: 0 0 auto; padding: 0 6px; border: 1px solid var(--border-control); border-radius: 5px; background: var(--control-bg); color: var(--text-primary); font-size: 9px; }
  .details-section { padding-bottom: 12px; }
  .details-section summary { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; color: var(--text-heading); cursor: pointer; font-size: 10px; font-weight: 650; letter-spacing: .55px; text-transform: uppercase; list-style: none; }
  .details-section summary::-webkit-details-marker { display: none; }
  .details-section summary::before { content: "›"; margin-right: 6px; color: var(--text-muted); transition: transform .15s; }
  .details-section[open] summary::before { transform: rotate(90deg); }
  .details-section summary > span:first-child { flex: 1; }
  .details-hint { color: var(--text-muted); font-size: 8px; font-weight: 400; letter-spacing: 0; text-transform: none; }
  .details-body { display: flex; flex-direction: column; gap: 10px; padding-top: 12px; }
  .text-field { display: flex; flex-direction: column; gap: 4px; }
  .text-field > span { color: var(--text-secondary); font-size: 9px; }
  .text-field input, .text-field textarea { width: 100%; padding: 7px 8px; border: 1px solid var(--border-control); border-radius: 5px; outline: none; background: var(--control-bg); color: var(--text-primary); font-family: inherit; font-size: 10px; line-height: 1.45; resize: vertical; }
  .text-field input:focus, .text-field textarea:focus { border-color: var(--accent); }
  .matter-editor { display: flex; flex-direction: column; gap: 7px; padding-top: 2px; }
  .matter-editor-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; color: var(--text-secondary); font-size: 9px; }
  .matter-editor-heading strong { color: var(--text-heading); font-size: 9px; font-weight: 600; }
  .matter-editor-heading span { color: var(--text-muted); font-size: 8px; }
  .matter-add-row { display: flex; gap: 6px; }
  .matter-add-row select { min-width: 0; height: 28px; flex: 1; padding: 0 6px; border: 1px solid var(--border-control); border-radius: 5px; background: var(--control-bg); color: var(--text-primary); font-family: inherit; font-size: 9px; }
  .matter-add-row button { height: 28px; flex: 0 0 auto; padding: 0 9px; border: 1px solid var(--border-control); border-radius: 5px; background: var(--control-bg); color: var(--text-secondary); cursor: pointer; font-family: inherit; font-size: 9px; font-weight: 550; }
  .matter-add-row button:hover:not(:disabled) { border-color: var(--accent-soft); background: var(--control-hover); color: var(--text-heading); }
  .matter-add-row button:disabled { cursor: default; opacity: .45; }
  .matter-page-card { display: flex; flex-direction: column; gap: 5px; padding: 7px; border: 1px solid var(--border-soft); border-radius: 6px; background: var(--surface); }
  .matter-page-toolbar { display: flex; gap: 3px; align-items: center; }
  .matter-page-title { min-width: 0; height: 26px; flex: 1; padding: 0 6px; border: 1px solid var(--border-control); border-radius: 4px; outline: none; background: var(--control-bg); color: var(--text-primary); font-family: inherit; font-size: 9px; font-weight: 550; }
  .matter-page-title:focus { border-color: var(--accent); }
  .matter-page-toolbar button { width: 22px; height: 22px; flex: 0 0 auto; padding: 0; border: 1px solid var(--border-control); border-radius: 4px; background: var(--control-bg); color: var(--text-muted); cursor: pointer; font-size: 10px; line-height: 1; }
  .matter-page-toolbar button:hover:not(:disabled) { border-color: var(--accent-soft); background: var(--control-hover); color: var(--text-heading); }
  .matter-page-toolbar button:disabled { cursor: default; opacity: .35; }
  .matter-page-remove:hover:not(:disabled) { color: var(--danger); }
  .matter-page-card textarea { width: 100%; padding: 6px 7px; border: 1px solid var(--border-control); border-radius: 4px; outline: none; background: var(--control-bg); color: var(--text-primary); font-family: inherit; font-size: 9px; line-height: 1.45; resize: vertical; }
  .matter-page-card textarea:focus { border-color: var(--accent); }
  .export-panel { padding-top: 15px; }
  .filename-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 9px; color: var(--text-muted); font-size: 8px; }
  .filename-row span { flex: 0 0 auto; letter-spacing: .5px; text-transform: uppercase; }
  .filename-row code { overflow: hidden; color: var(--text-secondary); font-family: ui-monospace, monospace; font-size: 8px; text-overflow: ellipsis; white-space: nowrap; }
  .export-manuscript { width: 100%; height: 34px; border: 1px solid transparent; border-radius: 6px; background: var(--accent-strong); color: var(--accent-contrast); cursor: pointer; font-size: 11px; font-weight: 550; transition: background .12s, opacity .12s; }
  .export-manuscript:hover:not(:disabled) { background: var(--accent-strong-hover); }
  .export-manuscript:disabled { cursor: default; opacity: .45; }
  .export-status { margin: 9px 0 0; color: var(--text-muted); font-size: 9px; line-height: 1.45; }
  .export-status.success { color: var(--success); }
  .export-status.error { color: var(--danger); }
  .publish-preview { position: sticky; top: 15px; min-width: 0; min-height: 0; }
  .preview-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 10px; padding: 2px 2px 11px; border-bottom: 1px solid var(--border-soft); }
  .preview-header h2 { margin: 5px 0 0; color: var(--text-heading); font-family: var(--interface-font); font-size: 22px; font-weight: 500; }
  .preview-badge { padding: 4px 7px; border: 1px solid var(--border); border-radius: 4px; background: var(--surface); color: var(--text-muted); font-size: 8px; letter-spacing: .35px; white-space: nowrap; }
  .preview-workspace { display: grid; grid-template-columns: 174px minmax(0, 1fr); gap: 10px; align-items: stretch; }
  .preview-nav { display: flex; min-width: 0; max-height: min(84vh, 900px); max-height: min(84dvh, 900px); flex-direction: column; overflow: hidden; border: 1px solid var(--border); border-radius: 9px; background: var(--surface); }
  .preview-nav-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 9px 8px; border-bottom: 1px solid var(--border-soft); color: var(--text-muted); font-size: 7px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; }
  .preview-nav-steps { display: flex; align-items: center; gap: 3px; letter-spacing: 0; text-transform: none; }
  .preview-nav-steps button { display: grid; width: 19px; height: 19px; place-items: center; padding: 0; border: 1px solid var(--border-control); border-radius: 4px; background: var(--control-bg); color: var(--text-secondary); cursor: pointer; font-size: 10px; line-height: 1; }
  .preview-nav-steps button:hover:not(:disabled) { border-color: var(--accent-soft); background: var(--control-hover); color: var(--text-heading); }
  .preview-nav-steps button:disabled { cursor: default; opacity: .35; }
  .preview-nav-steps > span { min-width: 29px; color: var(--text-muted); font-size: 7px; font-variant-numeric: tabular-nums; text-align: center; }
  .preview-nav-groups { min-height: 0; flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 4px 5px 7px; }
  .preview-nav-group { padding: 6px 1px 1px; }
  .preview-nav-group + .preview-nav-group { margin-top: 4px; border-top: 1px solid var(--border-soft); }
  .preview-nav-group h3 { margin: 0 4px 4px; color: var(--eyebrow); font-size: 7px; font-weight: 700; letter-spacing: .7px; text-transform: uppercase; }
  .preview-nav-items { display: flex; flex-direction: column; gap: 2px; }
  .preview-nav-item { display: flex; width: 100%; min-width: 0; align-items: center; gap: 5px; padding: 6px 7px; border: 1px solid transparent; border-radius: 5px; background: transparent; color: var(--text-secondary); cursor: pointer; font-family: inherit; font-size: 9px; line-height: 1.35; text-align: left; }
  .preview-nav-item:hover { background: var(--control-hover); color: var(--text-heading); }
  .preview-nav-item.active { border-color: var(--accent-soft); background: var(--selected-bg); color: var(--text-heading); }
  .preview-nav-number { flex: 0 0 auto; color: var(--eyebrow); font-family: ui-monospace, monospace; font-size: 7px; font-variant-numeric: tabular-nums; }
  .preview-nav-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .preview-nav-item:focus-visible, .preview-nav-steps button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .preview-stage { min-width: 0; }
  .preview-frame { display: block; width: 100%; height: min(84vh, 900px); height: min(84dvh, 900px); border: 1px solid var(--border); border-radius: 9px; background: var(--page-bg); box-shadow: var(--shadow-preview-frame); }
  .preview-caption { margin: 8px 2px 0; color: var(--text-muted); font-size: 8px; line-height: 1.45; }
  .publish-empty { display: flex; min-height: 320px; flex-direction: column; align-items: center; justify-content: center; padding: 30px; border: 1px dashed var(--border-control); border-radius: 9px; background: var(--surface); color: var(--text-muted); text-align: center; }
  .publish-empty strong { color: var(--text-heading); font-family: var(--interface-font); font-size: 18px; font-weight: 500; }
  .publish-empty p { max-width: 280px; margin: 8px 0 0; font-size: 10px; line-height: 1.55; }

  @container (max-width: 980px) {
    .preview-workspace { grid-template-columns: 1fr; gap: 8px; }
    .preview-nav { max-height: none; }
    .preview-nav-groups { display: flex; gap: 12px; overflow-x: auto; overflow-y: hidden; padding: 5px 6px 7px; }
    .preview-nav-group { flex: 0 0 auto; min-width: 0; padding: 0; }
    .preview-nav-group + .preview-nav-group { margin-top: 0; border-top: 0; border-left: 1px solid var(--border-soft); padding-left: 12px; }
    .preview-nav-group h3 { margin-bottom: 3px; }
    .preview-nav-items { flex-direction: row; gap: 4px; }
    .preview-nav-item { width: auto; max-width: 180px; white-space: nowrap; }
  }
  @container (max-width: 820px) {
    .publish-grid { grid-template-columns: minmax(280px, 320px) minmax(0, 1fr); gap: 14px; }
  }
  @container (max-width: 660px) {
    .publish-grid { grid-template-columns: 1fr; }
    .publish-preview { position: static; }
    .preview-frame { height: 72vh; height: 72dvh; }
  }
  @container (max-width: 380px) {
    .publish-controls { padding: 14px 12px; }
    .format-grid, .style-list, .cover-design-list { grid-template-columns: 1fr; }
    .publish-summary { grid-template-columns: 1fr 1fr; row-gap: 10px; }
  }
</style>
