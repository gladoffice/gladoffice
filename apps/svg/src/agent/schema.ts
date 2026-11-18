// SPDX-License-Identifier: Apache-2.0
/**
 * The few JSON Schema rules the SVG op catalog uses, checked without a schema library:
 * type, enum, properties, required, additionalProperties: false, items, minItems,
 * maxItems, minimum, exclusiveMinimum, maximum, minLength, pattern and anyOf. The first problem is
 * reported with its path, and an unknown field with the nearest known one.
 */
import { didYouMean, type JsonSchema } from '@gladoffice/platform/op-catalog'

function typeOf(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number'
  return typeof value
}

function typeMatches(expected: string, value: unknown): boolean {
  const actual = typeOf(value)
  if (expected === 'number') return actual === 'number' || actual === 'integer'
  if (expected === 'integer') return actual === 'integer'
  return expected === actual
}

const at = (path: string) => (path ? `${path}: ` : '')

/** The first way `value` breaks `schema`, or null when it fits. */
export function schemaError(schema: JsonSchema, value: unknown, path = ''): string | null {
  if (schema.anyOf) {
    const errors = schema.anyOf.map((variant) => schemaError(variant, value, path))
    if (errors.some((error) => error === null)) return null
    // the variant of the right type explains best; among objects, the one whose `type`
    // field takes the value's own `type` (a radial gradient, not the linear one)
    const fits = (variant: JsonSchema) =>
      typeof variant.type === 'string' && typeMatches(variant.type, value)
    const kind = typeOf(value) === 'object' ? (value as Record<string, unknown>).type : undefined
    const tagged = schema.anyOf.findIndex(
      (variant) =>
        fits(variant) && kind !== undefined && variant.properties?.type?.enum?.includes(kind),
    )
    const typed = tagged >= 0 ? tagged : schema.anyOf.findIndex(fits)
    return typed >= 0
      ? errors[typed]!
      : `${at(path)}expected ${schema.description ?? schema.anyOf.map(describeType).join(' or ')}`
  }
  if (schema.enum && !schema.enum.includes(value as never))
    return `${at(path)}expected one of ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}`
  if (typeof schema.type === 'string' && !typeMatches(schema.type, value))
    return `${at(path)}expected ${schema.type}, got ${typeOf(value)}`
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return `${at(path)}expected a finite number`
    if (typeof schema.minimum === 'number' && value < schema.minimum)
      return `${at(path)}must be at least ${schema.minimum}`
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum)
      return `${at(path)}must be more than ${schema.exclusiveMinimum}`
    if (typeof schema.maximum === 'number' && value > schema.maximum)
      return `${at(path)}must be at most ${schema.maximum}`
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength)
      return `${at(path)}must not be empty`
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value))
      return `${at(path)}expected ${schema.description ?? `text matching ${schema.pattern}`}`
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems)
      return `${at(path)}needs at least ${schema.minItems} item${schema.minItems === 1 ? '' : 's'}`
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems)
      return `${at(path)}takes at most ${schema.maxItems} items`
    if (schema.items) {
      for (let i = 0; i < value.length; i++) {
        const error = schemaError(schema.items, value[i], `${path}[${i}]`)
        if (error) return error
      }
    }
  }
  if (typeOf(value) === 'object' && schema.properties) {
    const object = value as Record<string, unknown>
    const known = Object.keys(schema.properties)
    // a misspelt field first: it is why a required one seems missing
    if (schema.additionalProperties === false)
      for (const key of Object.keys(object))
        if (!schema.properties[key]) {
          const guess = didYouMean(key, known)
          return `unknown field "${path ? `${path}.` : ''}${key}"${guess ? ` (did you mean "${guess}"?)` : ''}`
        }
    for (const key of schema.required ?? [])
      if (object[key] === undefined) return `${path ? `${path}.` : ''}${key} is required`
    for (const [key, field] of Object.entries(object)) {
      const sub = path ? `${path}.${key}` : key
      const fieldSchema = schema.properties[key]
      if (!fieldSchema || field === undefined) continue
      const error = schemaError(fieldSchema, field, sub)
      if (error) return error
    }
  }
  return null
}

function describeType(schema: JsonSchema): string {
  if (schema.enum) return schema.enum.map((v) => JSON.stringify(v)).join(' or ')
  return typeof schema.type === 'string' ? schema.type : 'a value'
}
