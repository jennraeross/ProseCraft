/**
 * Native EPUB packaging (ADR 0002): the pages stay TypeScript and craft-epub
 * writes the container, package document, navigation and NCX.
 *
 * Off until the parity job in CI is green; the TypeScript packager stays as the
 * browser fallback.
 */
import { buildEpubSpec } from "./epub";
import type { CompiledBook, PublishOptions } from "./types";

export const NATIVE_EPUB_ENABLED = false;

export async function nativeEpubSpec(book: CompiledBook, options: PublishOptions): Promise<string> {
  return JSON.stringify(await buildEpubSpec(book, options));
}
