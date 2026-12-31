// SPDX-License-Identifier: Apache-2.0
// Checking an image op against its definition (docs/spec/image-editor.md, AI): the op's
// fields, types and ranges come from the catalog (catalog.ts); the first problem is an OpError.
import {
  didYouMean,
  OpError,
  rejectedOp,
  unknownFieldMessage,
} from '@gladoffice/platform/op-catalog'
import { imageOps, usageOf, type Field, type OpDef } from './catalog'
import { checkMap } from './pixel'

/** why `value` does not fit `field` at `path`, or null */
function check(field: Field, value: unknown, path: string): string | null {
  switch (field.type) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return `${path}: expected a number`
      if (field.integer && !Number.isInteger(value)) return `${path}: expected a whole number`
      if (
        (field.min !== undefined && value < field.min) ||
        (field.max !== undefined && value > field.max)
      )
        return `${path}: ${value} is out of range (${field.min ?? '-∞'} to ${field.max ?? '∞'})`
      if (field.values && !field.values.includes(value))
        return `${path}: expected one of ${field.values.join(', ')}`
      return null
    }
    case 'boolean':
      return typeof value === 'boolean' ? null : `${path}: expected true or false`
    case 'string':
      if (typeof value !== 'string') return `${path}: expected text`
      return field.maxLength && value.length > field.maxLength
        ? `${path}: at most ${field.maxLength} characters`
        : null
    case 'enum': {
      const values = [...field.values, ...(field.own?.() ?? [])]
      if (values.includes(value as string)) return null
      const guess = typeof value === 'string' && didYouMean(value, values)
      return `${path}: expected one of ${values.join(', ')}${guess ? ` (did you mean "${guess}"?)` : ''}`
    }
    case 'color':
      return typeof value === 'string' &&
        (/^#[0-9a-f]{6}$/i.test(value) ||
          (field.named && (value === 'foreground' || value === 'background')))
        ? null
        : `${path}: expected a colour as #rrggbb${field.named ? ', foreground or background' : ''}`
    case 'array': {
      if (!Array.isArray(value)) return `${path}: expected a list`
      if (field.minItems !== undefined && value.length < field.minItems)
        return `${path}: at least ${field.minItems} items`
      if (field.maxItems !== undefined && value.length > field.maxItems)
        return `${path}: at most ${field.maxItems} items`
      for (let i = 0; i < value.length; i++) {
        const why = check(field.items, value[i], `${path}[${i}]`)
        if (why) return why
      }
      return null
    }
    case 'object':
      if (!value || typeof value !== 'object' || Array.isArray(value))
        return `${path}: expected an object`
      return checkFields(field.fields, value as Record<string, unknown>, `${path}.`)
    case 'map':
      return checkMap(field, value, path, check)
  }
}

function checkFields(
  fields: Record<string, Field>,
  value: Record<string, unknown>,
  prefix: string,
): string | null {
  for (const key of Object.keys(value)) {
    if (prefix === '' && key === 'op') continue
    const field = fields[key]
    if (!field) return unknownFieldMessage(key, Object.keys(fields), prefix.replace(/\.$/, ''))
    if (value[key] === undefined) continue
    const why = check(field, value[key], `${prefix}${key}`)
    if (why) return why
  }
  for (const [key, field] of Object.entries(fields))
    if (field.required && value[key] === undefined) return `${prefix}${key}: required`
  return null
}

/** the op's definition when `raw` is a valid op; an OpError naming what is wrong otherwise */
export function validateOp(raw: unknown): OpDef {
  const name = (raw as { op?: unknown } | null)?.op
  const def = typeof name === 'string' ? imageOps().find((d) => d.op === name) : undefined
  if (!def) {
    const names = imageOps().map((d) => d.op)
    const guess = typeof name === 'string' ? didYouMean(name, names) : undefined
    throw new OpError(`unknown op "${String(name)}"`, 'unknown_op', {
      supported: names,
      ...(guess ? { did_you_mean: guess } : {}),
    })
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new OpError('an op is an object', 'op_rejected', { usage: usageOf(def) })
  const why = (def.check ?? ((op) => checkFields(def.fields, op, '')))(
    raw as Record<string, unknown>,
  )
  if (why) throw rejectedOp(why, { usage: usageOf(def) })
  return def
}
