/**
 * Native DOCX export (ADR 0002): the frontend maps the book to craft-wordmodel
 * JSON and the Rust side writes the package with craft-docx.
 *
 * The flag stays off until the parity job in CI is green; flipping it makes the
 * native writer the default on desktop, with the TypeScript writer as the
 * fallback in a browser and for any format other than DOCX.
 */
import type { CompiledBook, PublishOptions } from "./types";
import { bookToWordModel } from "./wordmodel";

export const NATIVE_DOCX_ENABLED = false;

/** The wire payload: a schema version around the model, so a mismatch fails loudly. */
export function nativeDocxDocument(book: CompiledBook, options: PublishOptions): string {
  return JSON.stringify({ schemaVersion: 1, document: bookToWordModel(book, options) });
}
