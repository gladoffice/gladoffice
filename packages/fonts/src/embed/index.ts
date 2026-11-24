// SPDX-License-Identifier: Apache-2.0
/**
 * Font embedding on save (docs/spec/font-embedding.md, section 4): statuses, the list's
 * rows and the faces each format writes. Loaded on use, never in a first open.
 *
 * STUB: the signatures are fixed; the core helper implements them.
 */
import type {
  EmbedFace,
  EmbedFontRow,
  EmbedStatus,
  FontEmbedSetting,
  FontUse,
  KeptFamily,
  StoredFace,
} from '@gladoffice/platform/font-embed'

export * from '@gladoffice/platform/font-embed'

/** The status of one family (section 3). */
export async function familyStatus(
  _family: string,
  _stored: readonly StoredFace[] = [],
): Promise<EmbedStatus> {
  throw new Error('familyStatus: not implemented')
}

/** The list: every family the file names, once, in the order of section 3. */
export async function fontEmbedRows(
  _uses: readonly FontUse[],
  _stored: readonly StoredFace[] = [],
): Promise<EmbedFontRow[]> {
  throw new Error('fontEmbedRows: not implemented')
}

/** The families the setting embeds: its own list, or the default choice of `rows`. */
export function chosenFamilies(_rows: readonly EmbedFontRow[], _setting: FontEmbedSetting): string[] {
  throw new Error('chosenFamilies: not implemented')
}

/** The faces to write for `setting`, and the chosen families that stay names. */
export async function embedFaces(
  _uses: readonly FontUse[],
  _stored: readonly StoredFace[],
  _setting: FontEmbedSetting,
): Promise<{ faces: EmbedFace[]; kept: KeptFamily[] }> {
  throw new Error('embedFaces: not implemented')
}
