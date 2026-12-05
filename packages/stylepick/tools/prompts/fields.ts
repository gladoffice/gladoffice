// SPDX-License-Identifier: Apache-2.0
/**
 * A style's numeric prompt fields (docs/spec/stylepick.md 8.1, Prompt fields): each colour role's
 * share of the area and the type behaviour per tier, from `data/prompt-fields.json`. Every field
 * is optional; a style without an entry has none.
 */
import {
  PALETTE_ROLES,
  TYPE_CASES,
  TYPE_TIERS,
  type StyleFields,
} from '../../src/prompt/style-fields'
import { readJson } from '../lib/data'

export type { StyleFields }
export const FIELDS_FILE = 'data/prompt-fields.json'

const isNumber = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const keysOf = (v: unknown) => (isObject(v) ? Object.keys(v) : [])

/** Every problem with the fields file's entries, as `<style>: <message>`; [] when it is valid. */
export function checkFields(raw: unknown, styleIds: ReadonlySet<string>): string[] {
  const errors: string[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ['the file is not an object']
  for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
    const err = (message: string) => errors.push(`${id}: ${message}`)
    if (!styleIds.has(id)) err('unknown style')
    if (!isObject(entry)) {
      err('must be an object')
      continue
    }
    for (const key of keysOf(entry))
      if (key !== 'area' && key !== 'type') err(`unknown field ${key}`)
    const { area, type } = entry as { area?: unknown; type?: unknown }
    if (area !== undefined && !isObject(area)) err('area must be an object')
    else if (area !== undefined) {
      let sum = 0
      for (const role of keysOf(area)) {
        const v = (area as Record<string, unknown>)[role]
        if (!(PALETTE_ROLES as readonly string[]).includes(role)) err(`area: unknown role ${role}`)
        else if (!isNumber(v, 0, 1)) err(`area.${role} must be a number from 0 to 1`)
        else sum += v
      }
      if (sum > 1.0001) err(`area shares sum to ${+sum.toFixed(3)}, more than 1`)
    }
    if (type !== undefined && !isObject(type)) err('type must be an object')
    else if (type !== undefined) {
      const t = type
      if (!isNumber(t.ratio, 1.05, 1.7)) err('type.ratio must be a number from 1.05 to 1.7')
      for (const key of keysOf(type)) {
        if (key === 'ratio') continue
        if (!(TYPE_TIERS as readonly string[]).includes(key)) {
          err(`type: unknown tier ${key}`)
          continue
        }
        const tier = t[key]
        if (!isObject(tier)) {
          err(`type.${key} must be an object`)
          continue
        }
        for (const k of keysOf(tier))
          if (!['tracking', 'case', 'lineHeight'].includes(k)) err(`type.${key}: unknown key ${k}`)
        if (!isNumber(tier?.tracking, -0.1, 0.3))
          err(`type.${key}.tracking must be em from -0.1 to 0.3`)
        if (!(TYPE_CASES as readonly unknown[]).includes(tier?.case))
          err(`type.${key}.case must be one of ${TYPE_CASES.join(', ')}`)
        if (!isNumber(tier?.lineHeight, 0.8, 2.2))
          err(`type.${key}.lineHeight must be a number from 0.8 to 2.2`)
      }
    }
  }
  return errors
}

let cache: Record<string, StyleFields> | undefined
/** A style's prompt fields; {} for a style without an entry. */
export function styleFields(id: string): StyleFields {
  cache ??= readJson<Record<string, StyleFields>>(FIELDS_FILE)
  return cache[id] ?? {}
}
