// SPDX-License-Identifier: Apache-2.0
/**
 * The files the Add files dialog takes, by kind, in the order the empty state lists them
 * (docs/spec/editors.md, PDF ribbon and adding pages). Pure and free of the `@/` alias, so the
 * conversion table's generator (tools/gen-conversions.ts) reads it too.
 */
import { DECODED_PICTURE_EXTENSIONS } from '../../engine/convert/pictures';

export type SourceKind = 'pdf' | 'image' | 'word' | 'excel' | 'powerpoint' | 'html' | 'markdown';

/** Extensions per kind, in the order the empty state lists the kinds. */
export const SOURCE_EXTENSIONS: Record<SourceKind, readonly string[]> = {
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', ...DECODED_PICTURE_EXTENSIONS],
  word: ['docx', 'docm', 'doc', 'odt', 'rtf'],
  excel: ['xlsx', 'xlsm', 'xls', 'ods', 'csv'],
  powerpoint: ['pptx', 'pptm', 'ppsx', 'ppt', 'odp'],
  html: ['html', 'htm'],
  markdown: ['md', 'markdown'],
};
export const SOURCE_KINDS = Object.keys(SOURCE_EXTENSIONS) as SourceKind[];
/** What the file picker offers: every supported extension. */
export const ALL_EXTENSIONS = SOURCE_KINDS.flatMap((kind) => SOURCE_EXTENSIONS[kind]);
