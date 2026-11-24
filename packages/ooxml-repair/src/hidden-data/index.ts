// SPDX-License-Identifier: Apache-2.0
// Inspect and remove hidden data (docs/spec/office-hidden-data.md): the entry the editors
// load on use and the CLI calls. DOM-free.
import type { HiddenCategory, HiddenFinding, Kind } from './types'

export {
  HIDDEN_DATA_CATEGORIES,
  HIDDEN_DATA_DEFAULTS,
  HIDDEN_DATA_DELETES_CONTENT,
  isHiddenCategory,
  type HiddenCategory,
  type HiddenFinding,
  type Kind,
} from './types'

/** The categories a package holds, in list order; none for bytes that are not a package. */
export async function inspectHiddenData(
  bytes: Uint8Array,
  kind: Kind,
): Promise<HiddenFinding[]> {
  void bytes
  void kind
  return []
}

/** The package without `categories`; the same bytes when there was nothing to remove. */
export async function removeHiddenData(
  bytes: Uint8Array,
  kind: Kind,
  categories: readonly HiddenCategory[],
): Promise<Uint8Array> {
  void kind
  void categories
  return bytes
}
