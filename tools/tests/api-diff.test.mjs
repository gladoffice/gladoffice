// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-connector.md, Contract snapshot.
import assert from 'node:assert/strict'
import test from 'node:test'
import { changelogLines, classify, violations } from '../api-diff.mjs'

const contract = (patch = {}) => ({
  api: 1,
  tools: {
    docs_read: {
      annotations: { readOnlyHint: true },
      params: { file: { type: 'string', required: true } },
    },
  },
  ops: {
    design: {
      removeElement: { group: 'elements', fields: { id: { type: 'string', required: true } } },
    },
  },
  errors: { unknown_op: 1 },
  warning_codes: ['op_warning'],
  ...patch,
})

const log = (breaking = [], added = []) =>
  [
    '# Changelog',
    '',
    '## Unreleased',
    '',
    '### Breaking',
    ...breaking.map((l) => `- ${l}`),
    '',
    '### Added',
    ...added.map((l) => `- ${l}`),
    '',
    '## 1.0.0',
    '',
    '### Added',
    '- old',
  ].join('\n')

const classes = (prev, next) => classify(prev, next).map((c) => `${c.class} ${c.kind} ${c.path}`)

test('a removed tool, op, field, code or enum value is breaking', () => {
  assert.deepEqual(classes(contract(), contract({ tools: {} })), [
    'breaking removed tools.docs_read',
  ])
  assert.deepEqual(classes(contract(), contract({ warning_codes: [] })), [
    'breaking removed warning_codes',
  ])
  assert.deepEqual(classes(contract(), contract({ errors: { unknown_op: 2 } })), [
    'breaking changed errors.unknown_op',
  ])
})

test('a new optional parameter or code is additive; a new required one is breaking', () => {
  const optional = contract()
  optional.tools.docs_read.params.range = { type: 'string' }
  assert.deepEqual(classes(contract(), optional), ['additive added tools.docs_read.params.range'])
  const required = contract()
  required.tools.docs_read.params.range = { type: 'string', required: true }
  assert.deepEqual(classes(contract(), required), ['breaking added tools.docs_read.params.range'])
  assert.deepEqual(classes(contract(), contract({ warning_codes: ['op_warning', 'new_one'] })), [
    'additive added warning_codes',
  ])
})

test('an op that needed the app gains its required fields as an addition', () => {
  const refused = contract()
  refused.ops.design.groupElements = { group: 'editor-only', fields: {}, needs: 'app' }
  const runs = contract()
  runs.ops.design.groupElements = {
    group: 'elements',
    fields: { ids: { type: 'array', required: true } },
  }
  assert.deepEqual(classes(refused, runs), [
    'neutral changed ops.design.groupElements.group',
    'additive added ops.design.groupElements.fields.ids',
    'additive removed ops.design.groupElements.needs',
  ])
})

test('optional to required is breaking, required to optional additive', () => {
  const loose = contract()
  delete loose.tools.docs_read.params.file.required
  assert.deepEqual(classes(contract(), loose), [
    'additive removed tools.docs_read.params.file.required',
  ])
  assert.deepEqual(classes(loose, contract()), [
    'breaking added tools.docs_read.params.file.required',
  ])
})

test('a dropped bound is additive, an added bound breaking', () => {
  const bounded = contract()
  bounded.ops.design.removeElement.fields.gap = { type: 'number', minimum: 0, maximum: 2000 }
  const open = contract()
  open.ops.design.removeElement.fields.gap = { type: 'number', minimum: 0 }
  assert.deepEqual(classes(bounded, open), [
    'additive removed ops.design.removeElement.fields.gap.maximum',
  ])
  assert.deepEqual(classes(open, bounded), [
    'breaking added ops.design.removeElement.fields.gap.maximum',
  ])
  const list = (extra) => {
    const c = contract()
    c.tools.docs_read.params.pages = { type: 'array', ...extra }
    return c
  }
  assert.deepEqual(classes(list({ minItems: 1 }), list({})), [
    'additive removed tools.docs_read.params.pages.minItems',
  ])
  assert.deepEqual(classes(list({}), list({ maxItems: 9 })), [
    'breaking added tools.docs_read.params.pages.maxItems',
  ])
})

test('an input that takes any name instead of those of a list is an addition', () => {
  const field = (sound) => {
    const c = contract()
    c.ops.design.removeElement.fields.sound = sound
    return c
  }
  const open = field({ type: ['string', 'null'] })
  const named = field({ anyOf: [{ enum: ['click', 'pop'] }, { type: 'null' }] })
  assert.ok(classes(named, open).every((line) => line.startsWith('additive')))
  const listed = field({ type: 'string', enum: ['click', 'pop'] })
  assert.ok(classes(listed, field({ type: 'string' })).every((l) => l.startsWith('additive')))
  // one name of the list gone is not the list gone
  assert.ok(
    classes(listed, field({ type: 'string', enum: ['click'] })).some((l) =>
      l.startsWith('breaking'),
    ),
  )
  // nor is a list gone that also took what the type does not
  const breaks = (...pair) => classes(...pair.map(field)).some((l) => l.startsWith('breaking'))
  const text = { type: 'string' }
  assert.ok(breaks({ anyOf: [text, { type: 'null' }] }, text))
  assert.ok(breaks({ enum: ['click', null] }, text))
  assert.ok(breaks({ anyOf: [{ type: 'number' }, text] }, { type: ['integer', 'string'] }))
  assert.ok(!breaks({ enum: [1, 2] }, { type: 'number' }))
})

test('a tool whose typed ops become ops by name alone is wider, unless a call would now fail', () => {
  const ops = (items) => {
    const c = contract()
    c.tools.docs_read.params.ops = { type: 'array', items }
    return c
  }
  const op = (name, more) => ({
    type: 'object',
    properties: { op: { enum: [name], required: true }, ...more },
  })
  const typed = { anyOf: [op('insert', { line: { type: 'integer', required: true } }), op('sort')] }
  const breaks = (items) =>
    classes(ops(typed), ops(items)).some((line) => line.startsWith('breaking'))
  const name = { type: 'string', required: true }
  assert.ok(!breaks({ type: 'object', properties: { op: name } }))
  assert.ok(!breaks({ type: 'object' }))
  assert.ok(breaks({ type: 'string' }))
  assert.ok(breaks({ type: 'object', properties: { op: { type: 'number', required: true } } }))
  assert.ok(breaks({ type: 'object', properties: { op: name, line: name } }))
  assert.ok(breaks({ type: 'object', properties: { op: { ...name, enum: ['insert'] } } }))
  assert.ok(breaks({ type: 'object', properties: { op: name, line: { type: 'string' } } }))
})

test('a name moved to aliases is neither breaking nor additive', () => {
  const renamed = contract({
    ops: {
      design: {
        deleteElement: {
          group: 'elements',
          aliases: ['removeElement'],
          fields: { id: { type: 'string', required: true } },
        },
      },
    },
  })
  const kinds = classify(contract(), renamed).map((c) => c.class)
  // the old name lives on as an alias; the new name is an addition
  assert.deepEqual(kinds.sort(), ['additive', 'neutral'])
})

test('annotations and the derived sections need no line', () => {
  const hinted = contract()
  hinted.tools.docs_read.annotations = { readOnlyHint: false }
  assert.deepEqual(
    classify(contract(), hinted).map((c) => c.class),
    ['neutral'],
  )
})

test('a changed usage or description text needs no line; a removed option stays breaking', () => {
  const cli = (usage, options) => contract({ cli: { svg: { usage, description: usage, options } } })
  const before = cli('svg export <file> --format png', { format: 'value', out: 'value' })
  const wider = cli('svg export <file> --format png|optimized [--svgo <json>]', {
    format: 'value',
    out: 'value',
    svgo: 'value',
  })
  assert.deepEqual(classes(before, wider), [
    'neutral changed cli.svg.usage',
    'neutral changed cli.svg.description',
    'additive added cli.svg.options.svgo',
  ])
  const narrower = cli('svg export <file>', { format: 'value' })
  assert.deepEqual(classes(before, narrower), [
    'neutral changed cli.svg.usage',
    'neutral changed cli.svg.description',
    'breaking removed cli.svg.options.out',
  ])
})

test("a unit dropped from an enum field needs no line; a number's unit stays breaking", () => {
  const field = (effect, size) =>
    contract({
      ops: { design: { animate: { group: 'motion', fields: { effect, size } } } },
    })
  const before = field(
    { type: 'string', enum: ['fade', 'chart-grow'], unit: 'bars' },
    { type: 'number', unit: 'px' },
  )
  const after = field({ type: 'string', enum: ['fade', 'chart-grow'] }, { type: 'number' })
  assert.deepEqual(classes(before, after), [
    'neutral removed ops.design.animate.fields.effect.unit',
    'breaking removed ops.design.animate.fields.size.unit',
  ])
})

test('"in" read from a whole number\'s description needs no line; inches on a number stay', () => {
  const field = (style, margin) =>
    contract({
      ops: { design: { setWordArt: { group: 'text', fields: { style, margin } } } },
    })
  const before = field({ type: 'integer', unit: 'in' }, { type: 'number', unit: 'in' })
  const after = field({ type: 'integer' }, { type: 'number' })
  assert.deepEqual(classes(before, after), [
    'neutral removed ops.design.setWordArt.fields.style.unit',
    'breaking removed ops.design.setWordArt.fields.margin.unit',
  ])
})

test('a unit dropped from a field that takes no number needs no line ("http(s) URL")', () => {
  const field = (url, image, keep) =>
    contract({
      ops: { docs: { setWatermark: { group: 'page', fields: { url, image, keep } } } },
    })
  const before = field(
    { type: 'string', unit: 's' },
    { type: ['string', 'null'], unit: 's' },
    { type: 'boolean', unit: 'seconds' },
  )
  const after = field({ type: 'string' }, { type: ['string', 'null'] }, { type: 'boolean' })
  assert.deepEqual(classes(before, after), [
    'neutral removed ops.docs.setWatermark.fields.url.unit',
    'neutral removed ops.docs.setWatermark.fields.image.unit',
    'neutral removed ops.docs.setWatermark.fields.keep.unit',
  ])
})

test('reads the Unreleased section only', () => {
  assert.deepEqual(changelogLines(log(['a'], ['b', 'c']), 'Added'), ['- b', '- c'])
  assert.deepEqual(changelogLines(log([], []), 'Added'), [])
})

test('a breaking change needs an api bump and a Breaking line; an addition an Added line', () => {
  const prev = contract()
  const removed = contract({ tools: {} })
  assert.deepEqual(
    violations({ prev, next: removed, changelogBefore: log(), changelogAfter: log() }).violations
      .length,
    2,
  )
  assert.deepEqual(
    violations({
      prev,
      next: { ...removed, api: 2 },
      changelogBefore: log(),
      changelogAfter: log(['tool gone']),
    }).violations,
    [],
  )
  const added = contract({ warning_codes: ['op_warning', 'new_one'] })
  assert.equal(
    violations({ prev, next: added, changelogBefore: log(), changelogAfter: log() }).violations
      .length,
    1,
  )
  assert.deepEqual(
    violations({ prev, next: added, changelogBefore: log(), changelogAfter: log([], ['new_one']) })
      .violations,
    [],
  )
  assert.deepEqual(
    violations({ prev, next: contract(), changelogBefore: log(), changelogAfter: log() })
      .violations,
    [],
  )
})

test('a value added to the enum of one anyOf choice is an addition, not a removal', () => {
  const picture = (modes) => ({
    anyOf: [{ properties: { mode: { enum: modes, type: 'string' } } }, { type: 'null' }],
  })
  const field = (modes) =>
    contract({ ops: { design: { setBackground: { fields: { picture: picture(modes) } } } } })
  const changes = classify(field(['stretch', 'tile']), field(['fill', 'stretch', 'tile']))
  assert.deepEqual(
    changes.map((c) => [c.kind, c.class, c.value]),
    [['added', 'additive', 'fill']],
  )
})

test('an anyOf choice appended, and an optional field added to a choice, are additions', () => {
  const url = { properties: { url: { required: true, type: 'string' } } }
  const page = (extra) => ({ properties: { page: { required: true, type: 'integer' }, ...extra } })
  const show = { properties: { show: { required: true, enum: ['next'] } } }
  const field = (choices) =>
    contract({ ops: { design: { setLink: { fields: { link: { anyOf: choices } } } } } })
  const changes = classify(
    field([url, page({})]),
    field([url, page({ element: { type: 'string' } }), show]),
  )
  assert.deepEqual(
    changes.map((c) => [c.kind, c.class]),
    [
      ['added', 'additive'],
      ['added', 'additive'],
    ],
  )
})

test('a type that becomes the first of several choices is an addition; one that is lost is breaking', () => {
  const field = (scaleContent) =>
    contract({ ops: { design: { resizeDocument: { fields: { scaleContent } } } } })
  const whole = { const: 'whole', type: 'string' }
  const kinds = (choices) =>
    classify(field({ type: 'boolean' }), field({ anyOf: choices })).map((c) => c.class)
  assert.deepEqual(kinds([{ type: 'boolean' }, whole]), ['additive'])
  assert.ok(kinds([{ type: 'integer' }, whole]).includes('breaking'))
})

test('any change to a oneOf is breaking: a new choice can make an input match two', () => {
  const field = (choices) =>
    contract({ ops: { design: { setX: { fields: { v: { oneOf: choices } } } } } })
  const str = { type: 'string' }
  const num = { type: 'number' }
  const changes = classify(field([str, num]), field([str, num, { type: 'integer' }]))
  assert.deepEqual(
    changes.map((c) => [c.kind, c.class]),
    [['changed', 'breaking']],
  )
})
