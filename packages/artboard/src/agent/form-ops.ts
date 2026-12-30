// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { resolveKind } from '../export/html/kind'
import type { ArtboardDocument, CanvasElement, FormControlElement, GroupElement } from '../types'
import { FORM_CONTROLS } from '../types-form'
import { freeFieldName, freeInputName } from '../calc/model'
import { createFormControl } from '../utils/factory'
import { fitFormColours } from '../form/colours'
import { checkBounds, checkName } from './interactive-ops'
import {
  boxFields,
  color,
  element,
  elementId,
  locate,
  pageIndex,
  pageRef,
  relayIn,
  stackIndex,
  fontName,
  type OpRecord,
} from './op-common'

/**
 * The form control ops of the design catalog (docs/spec/agent-editors.md, Design and Slides ›
 * Form controls): what Elements › Form controls inserts on a website or an app and what the
 * form toolbar edits, checked as the toolbar checks it.
 */

type Control = FormControlElement['control']

/** each control as the messages name it */
const CONTROL_NAMES: Record<Control, string> = {
  text: 'text input',
  email: 'email input',
  number: 'number input',
  textarea: 'textarea',
  checkbox: 'checkbox',
  radio: 'radio',
  select: 'select',
  button: 'button',
}

/** the label Elements gives a new control (ElementsPanel.svelte, FORM_LABELS) */
const PANEL_LABELS: Record<Control, string> = {
  text: 'Text input',
  email: 'Email',
  number: 'Number input',
  textarea: 'Textarea',
  checkbox: 'Checkbox',
  radio: 'Radio',
  select: 'Select',
  button: 'Button',
}

const FIELDS = {
  label: z.string().max(200).describe("the visible label; a button's caption"),
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^\p{Cc}]+$/u, 'no control characters')
    .describe(
      "the field name the form sends; radios with one name are one group; a number input's is a formula word",
    ),
  value: z
    .union([z.string().max(10_000), z.number()])
    .describe(
      "the initial value: a number input's any number in its own units, a select's one of its options",
    ),
  placeholder: z.string().max(200),
  checked: z.boolean().describe('checkbox and radio'),
  step: z.number().positive().describe("a number input's own units"),
  min: z
    .number()
    .nullable()
    .describe("a number input's lowest value, any number in its own units; null removes it"),
  max: z
    .number()
    .nullable()
    .describe("a number input's highest value, any number in its own units; null removes it"),
  options: z
    .array(z.string().trim().min(1).max(200))
    .min(1)
    .max(100)
    .refine((list) => new Set(list).size === list.length, 'the options must be unique')
    .describe("a select's options, in order"),
  fontFamily: fontName,
  fontSize: z.number().min(6).max(600).describe('px'),
  fontWeight: z.number().int().min(1).max(1000).describe('CSS weight units'),
  color: color.describe("the text's colour (a checkbox's and a radio's accent)"),
  fill: color,
  stroke: color.describe('the border colour'),
  strokeWidth: z.number().min(0).max(50).describe('px'),
  radius: z.number().min(0).max(500).describe('px'),
}
type Field = keyof typeof FIELDS

const STYLE: Field[] = ['fontFamily', 'fontSize', 'fontWeight', 'color']
const BOXED: Field[] = ['fill', 'stroke', 'strokeWidth', 'radius']

/** each control's own fields, as the form toolbar offers them */
function fieldsOf(control: Control): Field[] {
  const toggle = control === 'checkbox' || control === 'radio'
  return [
    'label',
    'name',
    ...(control !== 'button' ? (['value'] as const) : []),
    ...(['text', 'email', 'number', 'textarea'].includes(control)
      ? (['placeholder'] as const)
      : []),
    ...(toggle ? (['checked'] as const) : []),
    ...(control === 'number' ? (['step', 'min', 'max'] as const) : []),
    ...(control === 'select' ? (['options'] as const) : []),
    ...STYLE,
    ...(toggle ? [] : BOXED),
  ]
}

const partial = z.object(FIELDS).partial().strict()
type Settings = z.infer<typeof partial>

export const FORM_OP_SCHEMAS = {
  addFormControl: z
    .object({
      op: z.literal('addFormControl'),
      page: pageRef,
      control: z.enum(FORM_CONTROLS),
      parent: elementId
        .optional()
        .describe("a group to put it in (a layout frame: in its flow); x/y are then the group's"),
      index: stackIndex.describe(
        "0-based index: its place among the page's or the parent's children (default: last)",
      ),
      id: z.string().optional().describe('name the new element yourself (unique)'),
      ...boxFields,
      ...Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, v.optional()])),
    })
    .strict()
    .describe(
      'Add a form control (websites and apps), as Elements › Form controls: its settings and look as setFormControl takes them. Returns the new id',
    ),
  setFormControl: z
    .object({
      op: z.literal('setFormControl'),
      id: elementId,
      set: z
        .record(z.string(), z.unknown())
        .describe("the control's settings and look (guide elements lists each control's fields)"),
    })
    .describe(
      "Change a form control's label, name, value, placeholder, checked, step, min, max, options or look",
    ),
}

type Ops = { [K in keyof typeof FORM_OP_SCHEMAS]: z.infer<(typeof FORM_OP_SCHEMAS)[K]> }

/** the guide lines after the element ops (`guide design elements`) */
export const FORM_GUIDE = `  form (websites and apps; addFormControl, setFormControl): ${FORM_CONTROLS.map((c) => `${c}: ${fieldsOf(c).join(', ')}`).join('; ')}. Radios with one name are one group; a select's value is one of its options; a number input's name is a word its results' formulas use. Put a form's fields in its section with parent (a layout frame keeps them in its flow), each with a visible label; a button's label is its caption. design read shows a control as form (a number input also as input, its step, min and max). On a laid-out page a control added without parent takes its place in the page's flow by index.`

/** refuses a document whose Elements has no form controls */
function checkKind(doc: ArtboardDocument): void {
  const kind = resolveKind(doc)
  if (kind === 'site' || kind === 'app') return
  throw new OpError(
    `form controls are offered on websites and apps (Elements › Form controls), not in ${kind === 'deck' ? 'a presentation: a slide takes addNumberInput and addResult' : `a ${kind}`}`,
  )
}

/** `set` checked against the control's own fields, as the toolbar checks them */
function settingsFor(control: Control, raw: unknown, prefix = 'set'): Settings {
  const parsed = partial.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    const where = [prefix, ...issue.path.map(String)].filter(Boolean).join('.')
    const message =
      issue.code === 'unrecognized_keys'
        ? `cannot set ${issue.keys.join(', ')} (the fields: ${Object.keys(FIELDS).join(', ')})`
        : issue.message
    throw new OpError(`${where ? `${where}: ` : ''}${message}`)
  }
  const own = fieldsOf(control)
  const foreign = Object.keys(parsed.data).filter((k) => !own.includes(k as Field))
  if (foreign.length)
    throw new OpError(
      `a ${CONTROL_NAMES[control]} takes no ${foreign.join(', ')} (its fields: ${own.join(', ')})`,
    )
  return parsed.data
}

/** writes checked settings on a control; the value and bounds checked as a whole */
function write(doc: ArtboardDocument, el: FormControlElement, set: Settings): void {
  const { name, value, min, max, ...rest } = set
  if (name !== undefined) {
    if (el.control === 'number') checkName(doc, name, el.id)
    el.fieldName = name
  }
  Object.assign(el, rest)
  for (const [k, v] of [
    ['min', min],
    ['max', max],
  ] as const)
    if (v === null) delete el[k]
    else if (v !== undefined) el[k] = v
  if (value !== undefined) {
    if (el.control === 'number') {
      const n = typeof value === 'number' ? value : value.trim() === '' ? NaN : Number(value)
      if (!Number.isFinite(n))
        throw new OpError(`value: a number input's value is a number, not "${value}"`)
      el.value = String(n)
    } else el.value = String(value)
  }
  if (el.control === 'number') checkBounds(el)
  if (el.control === 'select' && el.value !== '' && !el.options.includes(el.value))
    throw new OpError(
      `value "${el.value}" is not one of its options (${el.options.join(', ')}); give one of them or ""`,
    )
}

export function applyFormOp(doc: ArtboardDocument, op: Ops[keyof Ops]): OpRecord {
  checkKind(doc)
  switch (op.op) {
    case 'addFormControl': {
      const { op: _op, page: ref, control, parent, index, id, x, y, width, height, ...fields } = op
      const page = doc.pages[pageIndex(doc, ref)]!
      if (id !== undefined && locate(doc, id))
        throw new OpError(`element id "${id}" is already used`)
      let group: GroupElement | undefined
      if (parent !== undefined) {
        const hit = element(doc, parent)
        if (hit.page !== page)
          throw new OpError(
            `group "${parent}" is on page ${doc.pages.indexOf(hit.page)}, not this one`,
          )
        if (hit.el.type !== 'group')
          throw new OpError(`"${parent}" is a ${hit.el.type}, not a group`)
        group = hit.el
      }
      const set = settingsFor(control, fields, '')
      // a new number input starts at 0, or at its nearest bound when 0 is outside them
      if (control === 'number' && set.value === undefined)
        set.value = Math.min(set.max ?? Infinity, Math.max(set.min ?? -Infinity, 0))
      // the element Elements inserts: the panel's label; a number input named input1, … at 0
      const el = createFormControl(control, {
        label: PANEL_LABELS[control],
        ...(control === 'number' ? { fieldName: freeInputName(doc), value: '0' } : {}),
      })
      if (id !== undefined) el.id = id
      if (control !== 'number') el.fieldName = freeFieldName(page, control, set.label ?? el.label)
      el.width = width ?? Math.min(el.width, Math.round(doc.width * 0.8))
      if (height !== undefined) el.height = height
      // centred in its container unless placed
      const box = group ?? { width: doc.width, height: page.height ?? doc.height }
      el.x = x ?? Math.round((box.width - el.width) / 2)
      el.y = y ?? Math.round((box.height - el.height) / 2)
      write(doc, el, set)
      // placed by hand on a laid-out page: it stays where it was put, out of the page's flow
      if (!group && page.autoLayout && (x !== undefined || y !== undefined))
        el.layout = { ...el.layout, absolute: true }
      const list: CanvasElement[] = group ? group.children : page.elements
      list.splice(index === undefined ? list.length : Math.min(index, list.length), 0, el)
      // a layout frame or a laid-out page places it in its flow (index): the stored design
      // follows at once, in the CLI as in the app
      if (group?.autoLayout || page.autoLayout) relayIn(doc, page)
      if (set.color === undefined && set.fill === undefined && set.stroke === undefined)
        fitFormColours(doc, doc.pages[pageIndex(doc, ref)]!, el.id)
      return { op: op.op, page: page.id, created: el.id }
    }
    case 'setFormControl': {
      const { el } = element(doc, op.id)
      if (el.type !== 'form') throw new OpError(`"${op.id}" is a ${el.type}, not a form control`)
      write(doc, el, settingsFor(el.control, op.set))
      return { op: op.op, id: el.id }
    }
  }
}
