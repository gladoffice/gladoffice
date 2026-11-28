// SPDX-License-Identifier: Apache-2.0
/** Design module data (data/design/*.json), typed. Pure data; no DOM. */
import bansJson from '../../data/bans.json'
import colorJson from '../../data/color.json'
import compatJson from '../../data/compat.json'
import contentJson from '../../data/content.json'
import familiesJson from '../../data/families.json'
import layoutsJson from '../../data/layouts.json'
import motionJson from '../../data/motion.json'
import palettesJson from '../../data/palettes.json'
import shapesJson from '../../data/shapes.json'
import stylesJson from '../../data/styles.json'
import temperamentJson from '../../data/temperament.json'
import voicesJson from '../../data/voices.json'
import type { PromptLang } from './i18n'

export const AXES = temperamentJson.axes.map((a) => a.id) as Axis[]
/** A ban line in each prompt language; English fills a missing one. */
export type BanText = { id: string; en: string } & Partial<Record<PromptLang, string>>
/** The check every SVG illustration passes when a style allows SVG. */
export interface SvgGate {
  mustRender: string
  checks: string[]
  onFail: string
}

export type Axis =
  'luminance' | 'nature' | 'fidelity' | 'intensity' | 'maturity' | 'boldness' | 'sweetness' | 'era'
export type Vector = Record<Axis, number>

export interface Style {
  id: string
  family: string
  name: { zh: string; en: string; fr?: string }
  tags: string[]
  temperament: Vector
  temperamentStatus: string
  prompt: string
  avoid: string
  note: string | null
  method: string
  regions: string[]
  breadth: 'general' | 'niche'
  stimulus: boolean
  batch: number | null
  copyVoice?: boolean
}

export interface Scheme {
  id: string
  zh: string
  en: string
  kind: 'full' | 'limited' | 'source'
  rule: string
  affinity?: Partial<Vector>
  always?: boolean
}

export interface CuratedPalette {
  id: string
  category: string
  name: { zh: string; en: string }
  colors: { ground: string; panel: string; text: string; primary: string; secondary: string }
  mode: 'light' | 'dark'
  tone: string
  scheme: string
  primaryHue: number
  regions: string[]
}

export interface Voice {
  id: string
  name: { zh: string; en: string }
  energy: number
  latin: { display: string; body: string }
  cjk: { display: string; body: string }
}

export interface Shape {
  id: string
  zh: string
  radius: string
  border: string
  shadow: string
  surface: string
  affinity: Partial<Vector>
  winsBack?: string[]
  note?: string
}

export const DATA = {
  styles: stylesJson as unknown as Style[],
  families: familiesJson as { id: string; name: { zh: string; en: string } }[],
  color: colorJson as unknown as {
    schemes: Scheme[]
    tones: {
      id: string
      zh: string
      en: string
      L: [number, number]
      C: [number, number] | string
      energy: number
    }[]
    hues: { id: string; h: number; zh: string; en: string }[]
    neutrals: {
      id: string
      zh: string
      en: string
      hue?: [number, number] | string
      C: [number, number] | number
    }[]
    substrates: { id: string; zh: string; hex: string; default?: boolean }[]
    inks: { id: string; zh: string; hex: string; lightInk?: boolean }[]
    inkPairs: { id: string; zh: string; inks: string[]; lightInkIndex?: number }[]
    inkTrios: { id: string; zh: string; inks: string[] }[]
    finishes: { id: string; zh: string; en: string; css: string; default?: boolean }[]
  },
  palettes: palettesJson as unknown as {
    categories: { id: string; name: { zh: string; en: string } }[]
    palettes: CuratedPalette[]
  },
  voices: voicesJson as unknown as { voices: Voice[]; mono: { latin: string; cjk: string } },
  compat: compatJson as unknown as {
    voices: string[]
    families: Record<string, Record<string, number>>
    temperamentAdjust: {
      when: string
      add?: Record<string, number>
      subtract?: Record<string, number>
    }[]
    overrides: Record<string, Record<string, number>>
  },
  layouts: layoutsJson as unknown as {
    formats: { id: string; zh: string; size: [number, number]; elements: string }[]
    layouts: { id: string; zh: string; variance: number; structure: string }[]
    density: {
      id: string
      zh: string
      dial: number
      spacing: number
      listItems: number
      titleBodyRatio: number
    }[]
  },
  shapes: shapesJson as unknown as Shape[],
  motion: motionJson as unknown as {
    personalities: { id: string; zh: string; energy: number; spec: string }[]
    signatureTechniques: { id: string; zh: string; card: string }[]
    reducedMotion: string
  },
  bans: bansJson as unknown as {
    base: (BanText & { whenWonBack?: string })[]
    hard: BanText[]
    conditional: (BanText & {
      voidWhen?: string
      rewrite?: string
      default?: string
      alwaysApply?: string
    })[]
    svgQualityGate: { why: string; en: SvgGate } & Partial<Record<PromptLang, SvgGate>>
    winsBackExamples: Record<string, string[]>
    excludedI18n: Partial<Record<PromptLang, string[]>> & { en: string[] }
  },
  content: contentJson as unknown as { sets: Record<string, unknown>[] },
}

export const styleById = new Map(DATA.styles.map((s) => [s.id, s]))
