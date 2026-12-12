// SPDX-License-Identifier: Apache-2.0
// An element's name and type icon, as the Layers panel and the video timeline's rows show them.
import {
  AppWindow,
  Box,
  Braces,
  ChartColumnBig,
  Film,
  Group,
  Image as ImageIcon,
  Minus,
  Shapes,
  Orbit,
  Table,
  Type,
  type IconNode,
} from 'lucide'
import { shapeById } from '../../data/shapes'
import { shownName, t } from '../../i18n'
import type { CanvasElement } from '../../types'
import { isResult } from '../../calc/model'

const ICONS: Record<CanvasElement['type'], IconNode> = {
  text: Type,
  unknown: Shapes,
  image: ImageIcon,
  shape: Shapes,
  line: Minus,
  group: Group,
  table: Table,
  chart: ChartColumnBig,
  media: Film,
  embed: AppWindow,
  model3d: Box,
  lightfield: Orbit,
  code: Braces,
  form: Type,
}

export const iconOf = (el: CanvasElement): IconNode => ICONS[el.type] ?? Shapes

export function labelOf(el: CanvasElement): string {
  if (el.name) return shownName(el.name)
  if (isResult(el)) return t('Calculated result')
  if (el.type === 'text') {
    const text = el.text.trim().replace(/\s+/g, ' ')
    if (!text) return t('Text')
    return text.length > 24 ? `${text.slice(0, 24)}…` : text
  }
  if (el.type === 'unknown') return el.originalType
  if (el.type === 'shape') return t(shapeById(el.shapeId).name)
  if (el.type === 'image') return t('Image')
  if (el.type === 'line') return t('Line')
  if (el.type === 'table') return t('Table')
  if (el.type === 'chart') return t('Chart')
  if (el.type === 'media') return el.kind === 'video' ? t('Video') : t('Audio')
  if (el.type === 'embed') return el.host || t('Embed')
  if (el.type === 'model3d') return t('3D model')
  if (el.type === 'lightfield') return t('Light field')
  if (el.type === 'code') return t('Code')
  if (el.type === 'form') return el.label || t('Form control')
  return t('Group')
}
