// SPDX-License-Identifier: Apache-2.0
import type {
  EmbedFontRow,
  EmbedStatus,
  FaceStyle,
  FontEmbedSetting,
  FontUse,
  ReplacedFont,
  StoredFace,
} from '@gladoffice/platform/font-embed'
import {
  canListAllDeviceFonts,
  grantedDeviceFonts,
  normaliseName,
  probeDeviceFonts,
} from '../device'
import { HOSTED, MATH_FAMILY } from '../hosted'
import { replacedFonts, substituteFor } from '../substitution'
import { isGenericFamily } from '../picker'

/**
 * The statuses of a document's families and the list's rows (docs/spec/font-embedding.md,
 * section 3). Usable alone: the open-time substitution notice reads `familyStatus` too.
 */

/** The list's order of statuses. */
const ORDER: readonly EmbedStatus[] = [
  'hosted',
  'stored',
  'device',
  'no-access',
  'no-browser-access',
  'metric-only',
  'missing',
]

/**
 * Office families GladOffice draws with a stand-in (a metric-compatible face or a
 * size-adjusted alias) besides those of `metricCompatible`: we hold none of their bytes.
 */
const OFFICE_STAND_INS =
  /^(aptos|calibri|cambria|segoe ui|consolas|century gothic|verdana|tahoma|georgia|garamond|trebuchet ms|impact|lucida handwriting|berlin sans fb|palatino linotype|book antiqua)\b/

/**
 * An Office family drawn with a stand-in, never embedded under its own name: a
 * metric-compatible face (the substitution notice's `sameWidths`, fonts.md), or one of
 * the stand-ins above. Asked only for a family this device does not hold.
 */
function officeStandIn(family: string): boolean {
  return (
    !!substituteFor(family, { own: () => false })?.sameWidths ||
    OFFICE_STAND_INS.test(normaliseName(family))
  )
}

/** Generic CSS families, emoji fonts and math fonts: never listed, never embedded. */
function unlisted(family: string): boolean {
  const name = family.trim()
  if (!name || isGenericFamily(name) || /^(ui-|-apple-system|blinkmacsystemfont)/i.test(name))
    return true
  if (/emoji|^math$|\bmath\b|^fangsong$/i.test(name)) return true
  return name === MATH_FAMILY || !!HOSTED[name]?.math
}

const sameFamily = (a: string, b: string) => normaliseName(a) === normaliseName(b)

/** Whether the opened file stores faces of `family`. */
const storesFamily = (stored: readonly StoredFace[], family: string) =>
  stored.some((face) => sameFamily(face.family, family))

/**
 * How this device holds `family`: readable (`device`), installed but unreadable here
 * (`no-access` in a Chromium without granted access, `no-browser-access` elsewhere), or
 * not installed (null). Never prompts.
 */
async function deviceStatus(family: string): Promise<EmbedStatus | null> {
  // a granted list names its families: no file is read for a status
  const listed = await grantedDeviceFonts()
  if (listed?.some((font) => sameFamily(font.family, family))) return 'device'
  const [installed] = await probeDeviceFonts([family])
  if (!installed) return null
  return canListAllDeviceFonts() ? 'no-access' : 'no-browser-access'
}

/**
 * Where `family`'s bytes could come from besides the file itself: `hosted`, a readable or
 * unreadable device font, `metric-only` or `missing`.
 */
export async function sourceStatus(family: string): Promise<EmbedStatus> {
  if (unlisted(family)) return 'missing'
  if (HOSTED[family]) return 'hosted'
  const device = await deviceStatus(family)
  if (device) return device
  return officeStandIn(family) ? 'metric-only' : 'missing'
}

/** The status of one family (section 3). */
export async function familyStatus(
  family: string,
  stored: readonly StoredFace[] = [],
): Promise<EmbedStatus> {
  if (!unlisted(family) && storesFamily(stored, family)) return 'stored'
  return sourceStatus(family)
}

/** The list: every family the file names, once, in the order of section 3. */
export async function fontEmbedRows(
  uses: readonly FontUse[],
  stored: readonly StoredFace[] = [],
): Promise<EmbedFontRow[]> {
  const families = new Map<string, { family: string; styles: Set<FaceStyle> }>()
  for (const use of uses) {
    if (unlisted(use.family)) continue
    const key = normaliseName(use.family)
    const entry = families.get(key) ?? { family: use.family.trim(), styles: new Set() }
    families.set(key, entry)
    for (const [style, text] of Object.entries(use.text))
      if (typeof text === 'string') entry.styles.add(style as FaceStyle)
  }
  const rows = await Promise.all(
    [...families.values()].map(async ({ family, styles }): Promise<EmbedFontRow> => {
      const status = await familyStatus(family, stored)
      const selectable = status === 'hosted' || status === 'stored' || status === 'device'
      return {
        family,
        status,
        selectable,
        checked: status === 'hosted' || status === 'stored',
        star: status === 'device',
        styles: (['regular', 'bold', 'italic', 'boldItalic'] as const).filter((s) => styles.has(s)),
      }
    }),
  )
  // a stable sort: the document's order within each status
  return rows.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
}

/**
 * The families the setting chooses, with the rows' spelling: its own list (families the
 * document no longer names drop out), or the default choice, every `hosted` and `stored`
 * family. It reads the choice only: whether anything is embedded is `setting.embed`.
 */
export function chosenFamilies(rows: readonly EmbedFontRow[], setting: FontEmbedSetting): string[] {
  if (setting.families === null) return rows.filter((row) => row.checked).map((row) => row.family)
  const wanted = new Set(setting.families.map(normaliseName))
  return rows.filter((row) => wanted.has(normaliseName(row.family))).map((row) => row.family)
}

/**
 * `replacedFonts` of a document's uses (docs/spec/font-embedding.md, section 10); `standIn`
 * names the face its editor draws instead.
 */
export async function unavailableFonts(
  uses: readonly FontUse[],
  stored: readonly StoredFace[] = [],
  standIn?: (family: string) => string | null | undefined,
): Promise<ReplacedFont[]> {
  return replacedFonts(await fontEmbedRows(uses, stored)).map((font) => ({
    ...font,
    face: standIn?.(font.family) ?? font.face,
  }))
}
