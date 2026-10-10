// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share list-dialog types, marker options and level helpers with Svelte.
import type { Editor } from '@tiptap/core'
import type { CustomNumberingLevel, StyleInfo } from '@gladoffice/docx-engine'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'

export interface ListDialogProps {
  editor?: Editor
  canEdit?: boolean
  returnFocus?: HTMLElement | null
  onClose: () => void
}

export type ListDialogKind = 'bullet' | 'number' | 'multi' | 'value' | 'indents'

export type Suff = NonNullable<CustomNumberingLevel['suff']>
export type Jc = NonNullable<CustomNumberingLevel['lvlJc']>

export const SUFF_OPTIONS: Array<{ value: Suff; labelKey: StringKey }> = [
  { value: 'tab', labelKey: 'ribbonFollowTab' },
  { value: 'space', labelKey: 'ribbonFollowSpace' },
  { value: 'nothing', labelKey: 'ribbonFollowNothing' },
]
export const JC_OPTIONS: Array<{ value: Jc; labelKey: StringKey }> = [
  { value: 'left', labelKey: 'appAlignLeft' },
  { value: 'center', labelKey: 'appAlignCenter' },
  { value: 'right', labelKey: 'appAlignRight' },
]

/** Unicode bullets grouped the way Word's Symbol dialog subsets read */
export const BULLET_SYMBOLS =
  '•◦▪▫■□●○◆◇▶▷►‣⁃‐–—' + '→⇒➢➤➔➜➡✓✔✗✘★☆✦✧✩✪✳' + '❀❈❍❖❤♥♦♣♠☺☀☁☂☎✉✎✑✒' + '†‡§¶°»›◈◉◎⬤⬛⬜⬥'

/** list geometry fields: Word bounds them by the page (0–22") */
export const MAX_LIST_TWIPS = 31680

export interface BulletPicture {
  base64: string
  mime: 'image/png' | 'image/jpeg' | 'image/gif'
}

/** the marker formatting a define dialog owns; pattern, glyph and geometry come from the preset helpers */
export function markerExtras(level: CustomNumberingLevel): Partial<CustomNumberingLevel> {
  const out: Partial<CustomNumberingLevel> = {}
  if (level.font) out.font = level.font
  if (level.szHalfPoints) out.szHalfPoints = level.szHalfPoints
  if (level.color) out.color = level.color
  if (level.bold) out.bold = true
  if (level.italic) out.italic = true
  if (level.lvlJc && level.lvlJc !== 'left') out.lvlJc = level.lvlJc
  return out
}

export function padLevels(levels: CustomNumberingLevel[]): CustomNumberingLevel[] {
  const out = [...levels]
  while (out.length < 9)
    out.push({
      numFmt: 'decimal',
      lvlText: `%${out.length + 1}.`,
      indentLeft: 720 * (out.length + 1),
      hanging: 360,
    })
  return out.slice(0, 9)
}

export interface DefineBulletDialogProps extends ListDialogProps {
  ilvl?: number
  onApply: (levels: CustomNumberingLevel[], picture: BulletPicture | null) => void
}
export interface DefineNumberFormatDialogProps extends ListDialogProps {
  ilvl?: number
  initial?: CustomNumberingLevel
  onApply: (levels: CustomNumberingLevel[]) => void
}
export interface DefineMultilevelDialogProps extends ListDialogProps {
  initial?: CustomNumberingLevel[]
  styles: StyleInfo[]
  onApply: (levels: CustomNumberingLevel[]) => void
}
export interface SetNumberingValueDialogProps extends ListDialogProps {
  numFmt: string
  lvlText: string
  currentValue: number
  canContinue: boolean
  onApply: (mode: 'restart' | 'continue', value: number | undefined) => void
}
export interface AdjustListIndentsDialogProps extends ListDialogProps {
  level: CustomNumberingLevel
  onApply: (patch: Partial<CustomNumberingLevel>) => void
}
