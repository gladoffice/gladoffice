// SPDX-License-Identifier: Apache-2.0
// The values at each limit of an op's JSON schema and one past it, for the tests that every op
// a surface takes leaves a file that opens (music-core, artboard). A field without a limit gets
// the values that broke files before: a long text, a number no format holds.

/** The smallest value a schema takes; `known(name)` gives the fields a test knows better. */
export function smallest(schema, known, name = '') {
  const own = known?.(name, schema)
  if (own !== undefined) return own
  if ('const' in schema) return schema.const
  if (schema.enum) return schema.enum[0]
  const choice = schema.anyOf ?? schema.oneOf
  if (choice) return smallest(choice.find((c) => c.type !== 'null') ?? choice[0], known, name)
  const type = [schema.type].flat()[0]
  if (type === 'boolean') return true
  if (type === 'number' || type === 'integer')
    return Math.min(Math.max(schema.minimum ?? 1, 1), schema.maximum ?? Infinity)
  if (type === 'string') return 'x'.repeat(Math.max(1, schema.minLength ?? 1))
  if (type === 'array')
    return (
      schema.prefixItems?.map((item) => smallest(item, known, name)) ??
      Array.from({ length: schema.minItems ?? 1 }, () => smallest(schema.items ?? {}, known, name))
    )
  if (type === 'object')
    return Object.fromEntries(
      (schema.required ?? []).map((key) => [key, smallest(schema.properties[key], known, key)]),
    )
  return 'x'
}

function values(schema, known, name) {
  if ('const' in schema || schema.enum) return []
  const type = [schema.type].flat()[0]
  if (type === 'number' || type === 'integer') {
    const { minimum: low, maximum: high } = schema
    // JavaScript's own bounds are zod's for a whole number without a limit
    const free = (n) => n === undefined || Math.abs(n) >= Number.MAX_SAFE_INTEGER
    return [
      ...(free(low) ? [0, -50001] : [low, low - 1]),
      ...(free(high) ? [2001, 50001] : [high, high + 1]),
    ]
  }
  if (type === 'string' && !schema.pattern)
    return (schema.maxLength ? [schema.maxLength, schema.maxLength + 1] : [41, 501]).map((n) =>
      'x'.repeat(n),
    )
  if (type === 'array' && schema.items) {
    const most = schema.maxItems ?? 300
    return [most, most + 1]
      .filter((n) => n < 5000)
      .map((n) => Array.from({ length: n }, () => smallest(schema.items, known, name)))
  }
  return []
}

/**
 * The op of `schema` with its smallest values (and `more`, for an op that needs one of its
 * optional fields), then once with each limit value in its place.
 */
export function limitOps(schema, known, more) {
  const base = { ...smallest(schema, known), ...more }
  const out = [base]
  const visit = (node, name, put) => {
    for (const value of values(node, known, name)) out.push(put(value))
    for (const choice of node.anyOf ?? node.oneOf ?? []) visit(choice, name, put)
    if (node.properties) {
      const own = name ? smallest(node, known, name) : base
      for (const [key, child] of Object.entries(node.properties))
        visit(child, key, (value) => put({ ...own, [key]: value }))
    }
    if (node.items) visit(node.items, name, (value) => put([value]))
  }
  visit(schema, '', (value) => value)
  return out
}
