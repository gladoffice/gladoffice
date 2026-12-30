// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The form control ops of design_apply (docs/spec/agent-editors.md, Design and Slides › Form
// controls): what Elements › Form controls inserts on a website or an app, by the agent.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import type { ArtboardDocument, CanvasElement, FormControlElement, GroupElement } from '../types'
import { FORM_CONTROLS } from '../types-form'
import { createDocument, createFormControl, createShape, createText } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { buildHtmlFiles } from '../export/html/bundle'
import { editor } from '../store/editorStore.svelte'
import { applyDesignOps, describeDesign, newErrors, touchedIds } from './design-ops'
import { checkDesign } from './validate'
import { createArtboardAgentSurface } from './surface'

const PANEL_LABELS = {
  text: 'Text input',
  email: 'Email',
  number: 'Number input',
  textarea: 'Textarea',
  checkbox: 'Checkbox',
  radio: 'Radio',
  select: 'Select',
  button: 'Button',
} as const

/** a website (or another kind) with a layout frame: a column section holding a heading */
function site(kind: ArtboardDocument['kind'] = 'site'): ArtboardDocument {
  const doc = createDocument({ name: 'Studio', width: 1440, height: 1024 })
  doc.kind = kind
  const heading = Object.assign(
    createText({ text: 'Join us', x: 40, y: 40, width: 400, height: 40, fontSize: 32 }),
    { id: 'h', layout: { height: 'fixed' as const } },
  )
  const section: GroupElement = {
    id: 'sec',
    type: 'group',
    x: 0,
    y: 0,
    width: 1440,
    height: 400,
    rotation: 0,
    opacity: 1,
    role: 'section',
    autoLayout: {
      direction: 'column',
      gap: 16,
      padding: { t: 40, r: 40, b: 40, l: 40 },
      align: 'start',
      justify: 'start',
    },
    children: [heading],
  }
  doc.pages[0]!.elements = [section]
  return doc
}

function run(doc: ArtboardDocument, ops: unknown[]) {
  const r = applyDesignOps(doc, ops)
  if ('failure' in r) throw new Error(r.failure.error)
  return r
}

function failure(doc: ArtboardDocument, ops: unknown[]): string {
  const r = applyDesignOps(doc, ops)
  if (!('failure' in r)) throw new Error('the batch was applied')
  return r.failure.error
}

const find = (doc: ArtboardDocument, id: string): CanvasElement | undefined => {
  const walk = (list: CanvasElement[]): CanvasElement | undefined => {
    for (const el of list) {
      if (el.id === id) return el
      if (el.type === 'group') {
        const hit = walk(el.children)
        if (hit) return hit
      }
    }
  }
  for (const p of doc.pages) {
    const hit = walk(p.elements)
    if (hit) return hit
  }
}
const form = (doc: ArtboardDocument, id: string) => find(doc, id) as FormControlElement

describe('form control ops', () => {
  it('addFormControl adds every control a website offers, as Elements does', () => {
    const ops = FORM_CONTROLS.map((control) => ({
      op: 'addFormControl',
      page: 0,
      control,
      id: `f-${control}`,
      x: 100,
      y: 600,
    }))
    const { doc, records } = run(site(), ops)
    expect(records.map((r) => r.created)).toEqual(FORM_CONTROLS.map((c) => `f-${c}`))
    for (const control of FORM_CONTROLS) {
      const el = form(doc, `f-${control}`)
      // the element the panel inserts: the factory's, with the panel's label and number defaults
      const named =
        control === 'number'
          ? { fieldName: 'input1', value: '0' }
          : { fieldName: control === 'text' ? 'text-input' : control }
      expect(el).toEqual(
        createFormControl(control, {
          id: el.id,
          label: PANEL_LABELS[control],
          x: 100,
          y: 600,
          ...named,
        }),
      )
    }
    expect(form(doc, 'f-select').options).toEqual(['1', '2', '3'])
    // design read shows each control's kind and settings
    const read = describeDesign(doc).pages[0]!.elements.find((e) => e.id === 'f-select')!
    expect(read.form).toEqual({
      control: 'select',
      label: 'Select',
      name: 'select',
      value: '',
      options: ['1', '2', '3'],
    })
  })

  it('a new field is named by its label, once on its page', () => {
    const add = (id: string, label: string, name?: string) => ({
      op: 'addFormControl',
      page: 0,
      control: 'text',
      id,
      label,
      ...(name ? { name } : {}),
    })
    const { doc } = run(site(), [
      add('a', 'Your e-mail:'),
      add('b', 'Your e-mail'),
      add('c', '电子邮箱'),
      add('d', '?'),
      add('e', 'City', 'town'),
    ])
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => form(doc, id).fieldName)).toEqual([
      'your-e-mail',
      'your-e-mail-2',
      '电子邮箱',
      'text',
      'town',
    ])
  })

  it('addFormControl takes its settings and look in the same op', () => {
    const { doc } = run(site('app'), [
      {
        op: 'addFormControl',
        page: 0,
        control: 'email',
        id: 'mail',
        label: 'Your e-mail',
        name: 'email',
        placeholder: 'you@example.com',
        fontSize: 18,
        color: '#102030',
        fill: '#f5f5f5',
        stroke: '#333333',
        strokeWidth: 2,
        radius: 8,
        width: 320,
      },
      {
        op: 'addFormControl',
        page: 0,
        control: 'radio',
        id: 'r1',
        name: 'plan',
        label: 'Monthly',
        value: 'monthly',
        checked: true,
      },
      {
        op: 'addFormControl',
        page: 0,
        control: 'radio',
        id: 'r2',
        name: 'plan',
        label: 'Yearly',
        value: 'yearly',
      },
      {
        op: 'addFormControl',
        page: 0,
        control: 'number',
        id: 'qty',
        name: 'qty',
        value: 2,
        step: 1,
        min: 1,
        max: 10,
      },
      {
        op: 'addFormControl',
        page: 0,
        control: 'select',
        id: 'size',
        options: ['S', 'M', 'L'],
        value: 'M',
      },
    ])
    expect(form(doc, 'mail')).toMatchObject({
      label: 'Your e-mail',
      fieldName: 'email',
      placeholder: 'you@example.com',
      fontSize: 18,
      color: '#102030',
      fill: '#f5f5f5',
      stroke: '#333333',
      strokeWidth: 2,
      radius: 8,
      width: 320,
    })
    expect([form(doc, 'r1').fieldName, form(doc, 'r2').fieldName]).toEqual(['plan', 'plan'])
    expect(form(doc, 'r1').checked).toBe(true)
    expect(form(doc, 'qty')).toMatchObject({
      fieldName: 'qty',
      value: '2',
      step: 1,
      min: 1,
      max: 10,
    })
    expect(form(doc, 'size')).toMatchObject({ options: ['S', 'M', 'L'], value: 'M' })
  })

  it("addFormControl puts a control into a layout frame's flow", () => {
    const { doc } = run(site(), [
      { op: 'addFormControl', page: 0, control: 'text', id: 'name', parent: 'sec', label: 'Name' },
      { op: 'addFormControl', page: 0, control: 'button', id: 'go', parent: 'sec', label: 'Send' },
      { op: 'addFormControl', page: 0, control: 'email', id: 'mail', parent: 'sec', index: 1 },
    ])
    const sec = find(doc, 'sec') as GroupElement
    expect(sec.children.map((c) => c.id)).toEqual(['h', 'mail', 'name', 'go'])
    // in the flow: no absolute place, and the stored design is the layout's (heading 40 + gap 16)
    expect(sec.children.every((c) => !c.layout?.absolute)).toBe(true)
    const mail = form(doc, 'mail')
    expect([mail.x, mail.y]).toEqual([40, 40 + 40 + 16])
    expect(form(doc, 'name').y).toBe(mail.y + mail.height + 16)
  })

  it("addFormControl takes its place in a laid-out page's flow and the saved design follows", () => {
    const doc = site()
    doc.pages[0]!.autoLayout = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    }
    // as the CLI runs it: no editor relays the page out afterwards
    const { doc: out } = run(doc, [
      { op: 'addFormControl', page: 0, control: 'text', id: 'q', index: 0, label: 'Search' },
    ])
    const back = parseGladOfficeFile(serializeDoc(out))
    const page = back.pages[0]!
    expect(page.elements.map((e) => e.id)).toEqual(['q', 'sec'])
    const q = form(back, 'q')
    expect([q.x, q.y]).toEqual([0, 0])
    expect(find(back, 'sec')!.y).toBe(q.height)
    expect(page.height).toBe(q.height + 400)
  })

  it('addFormControl placed with x and y on a laid-out page stays where it was put', () => {
    const doc = site()
    const page = doc.pages[0]!
    page.autoLayout = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    }
    // a band above, so the form's section starts at y 300: page and section coordinates differ
    const band = { ...(find(doc, 'sec') as GroupElement), id: 'band', height: 300, children: [] }
    const sec = find(doc, 'sec') as GroupElement
    sec.y = 300
    page.elements.unshift(band)
    // trial 2026-12-11: controls at x 840 inside the signup band drew at x 0 after the footer
    const { doc: out } = run(doc, [
      { op: 'addFormControl', page: 0, control: 'text', id: 'q', x: 840, y: 400, width: 440 },
    ])
    const back = parseGladOfficeFile(serializeDoc(out))
    const home = find(back, 'sec') as GroupElement
    expect(home.y).toBe(300)
    expect(home.children.map((c) => c.id)).toEqual(['h', 'q'])
    const q = form(back, 'q')
    // x and y are the page's; inside its section the control keeps the same place
    expect([home.x + q.x, home.y + q.y, q.width]).toEqual([840, 400, 440])
    expect(q.layout?.absolute).toBe(true)
  })

  it('a batch is refused only for errors in what it touched: a sibling its layout squeezed is no reason', () => {
    const doc = site()
    const sec = find(doc, 'sec') as GroupElement
    sec.autoLayout = { ...sec.autoLayout!, direction: 'row' }
    find(doc, 'h')!.layout = { width: 'fill' }
    const ops = [1, 2, 3, 4].map((i) => ({
      op: 'addFormControl',
      page: 0,
      control: 'text',
      parent: 'sec',
      id: `f${i}`,
      width: 440,
    }))
    const { doc: out, records } = run(doc, ops)
    expect(checkDesign(out).errors.some((e) => e.includes('#h:'))).toBe(true)
    const before = checkDesign(doc).errors
    const after = checkDesign(out).errors
    expect(newErrors(before, after)).not.toEqual([])
    expect(newErrors(before, after, touchedIds(ops, records))).toEqual([])
  })

  it('design read shows a number input as form too, with its calculator settings (it starts at its nearest bound)', () => {
    const { doc } = run(site(), [
      {
        op: 'addFormControl',
        page: 0,
        control: 'number',
        id: 'n',
        name: 'qty',
        placeholder: 'How many?',
        min: 1,
      },
    ])
    const read = describeDesign(doc).pages[0]!.elements.find((e) => e.id === 'n')!
    expect(read.form).toEqual({
      control: 'number',
      label: 'Number input',
      name: 'qty',
      value: '1',
      placeholder: 'How many?',
    })
    expect(read.input).toEqual({ name: 'qty', label: 'Number input', value: '1', step: 1, min: 1 })
  })

  it('setFormControl changes settings and style, one undo step', async () => {
    const doc = run(site(), [
      { op: 'addFormControl', page: 0, control: 'select', id: 'size', parent: 'sec' },
    ]).doc
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface()
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    const before = serializeDoc(editor.doc)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'form', attachmentIds: [] }))
    const result = value(
      await agent.execute({
        runId: 'form',
        call: {
          id: 'c1',
          name: 'design_apply',
          input: {
            ops: [
              {
                op: 'setFormControl',
                id: 'size',
                set: {
                  label: 'Size',
                  name: 'size',
                  options: ['Small', 'Medium', 'Large'],
                  value: 'Medium',
                  fontWeight: 700,
                  fill: '#ffeecc',
                },
              },
            ],
          },
        },
      }),
    )
    value(await agent.endRun({ runId: 'form' }))
    expect(result.isError, result.output).toBeFalsy()
    expect(form(editor.doc, 'size')).toMatchObject({
      label: 'Size',
      fieldName: 'size',
      options: ['Small', 'Medium', 'Large'],
      value: 'Medium',
      fontWeight: 700,
      fill: '#ffeecc',
    })
    expect(value(await agent.undoRun({ runId: 'form' }))).toBe('undone')
    expect(serializeDoc(editor.doc)).toBe(before)
  })

  it('form ops refuse fields a control does not have, with its fields', () => {
    const doc = run(site(), [
      { op: 'addFormControl', page: 0, control: 'checkbox', id: 'cb' },
      { op: 'addFormControl', page: 0, control: 'text', id: 'tx' },
      { op: 'addFormControl', page: 0, control: 'select', id: 'sel' },
      { op: 'addFormControl', page: 0, control: 'number', id: 'num', name: 'price' },
      { op: 'addFormControl', page: 0, control: 'button', id: 'btn' },
    ]).doc
    const set = (id: string, fields: object) =>
      failure(doc, [{ op: 'setFormControl', id, set: fields }])
    expect(set('cb', { placeholder: 'x' })).toMatch(
      /a checkbox takes no placeholder \(its fields: .*checked/,
    )
    expect(set('cb', { fill: '#ff0000' })).toMatch(/a checkbox takes no fill/)
    expect(set('tx', { checked: true })).toMatch(/a text input takes no checked/)
    expect(set('tx', { options: ['a'] })).toMatch(/a text input takes no options/)
    expect(set('sel', { step: 2 })).toMatch(/a select takes no step/)
    expect(set('btn', { value: 'x' })).toMatch(/a button takes no value/)
    expect(set('sel', { options: [] })).toMatch(/options/)
    expect(set('sel', { options: ['a', 'a'] })).toMatch(/unique/)
    expect(set('sel', { value: 'Z' })).toMatch(/one of its options/)
    expect(set('num', { min: 5, max: 1 })).toMatch(/min 5 is above max 1/)
    expect(set('num', { value: 'ten' })).toMatch(/a number/)
    expect(set('num', { step: 0 })).toMatch(/step/)
    expect(set('num', { name: '1x' })).toMatch(/not a name/)
    expect(set('tx', { fontSize: 0 })).toMatch(/fontSize/)
    expect(set('tx', { color: 'url(x)' })).toMatch(/color/)
    expect(set('tx', { control: 'email' })).toMatch(/control/)
    expect(set('h', { label: 'x' })).toMatch(/"h" is a text, not a form control/)
    expect(
      failure(doc, [{ op: 'addFormControl', page: 0, control: 'number', name: 'price' }]),
    ).toMatch(/"price" is taken/)
    expect(failure(doc, [{ op: 'addFormControl', page: 0, control: 'password' }])).toMatch(
      /control/,
    )
    expect(
      failure(doc, [{ op: 'addFormControl', page: 0, control: 'text', parent: 'tx' }]),
    ).toMatch(/"tx" is a form, not a group/)
    expect(failure(doc, [{ op: 'addFormControl', page: 0, control: 'text', id: 'tx' }])).toMatch(
      /already used/,
    )
  })

  it('form ops are offered on websites and apps only', () => {
    for (const kind of ['design', 'deck'] as const)
      expect(failure(site(kind), [{ op: 'addFormControl', page: 0, control: 'text' }])).toMatch(
        /websites and apps/,
      )
    expect(
      run(site('app'), [{ op: 'addFormControl', page: 0, control: 'text' }]).records,
    ).toHaveLength(1)
  })

  for (const exact of [true, false])
    it(`controls added by ops export as native labelled controls, as inserted ones do (${exact ? 'exact' : 'responsive'})`, () => {
      const { doc } = run(
        site(),
        FORM_CONTROLS.map((control) => ({
          op: 'addFormControl',
          page: 0,
          control,
          parent: 'sec',
          label: `Label ${control}`,
          ...(control === 'radio' || control === 'checkbox' ? { checked: true } : {}),
        })),
      )
      doc.pages[0]!.autoLayout = {
        direction: 'column',
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'stretch',
        justify: 'start',
      }
      const files = buildHtmlFiles(doc, 'site', undefined, 'en', 'Pause', undefined, exact)
      const html = files.get('index.html') as string
      const parsed = new DOMParser().parseFromString(html, 'text/html')
      const controls = [
        ...parsed.body.querySelectorAll<HTMLInputElement>(
          '.artboard-form input,.artboard-form textarea,.artboard-form select,.artboard-form button',
        ),
      ]
      expect(controls).toHaveLength(8)
      document.body.replaceChildren(...Array.from(parsed.body.childNodes))
      const live = [
        ...document.body.querySelectorAll<HTMLInputElement>(
          '.artboard-form input,.artboard-form textarea,.artboard-form select,.artboard-form button',
        ),
      ]
      for (const [i, control] of live.entries()) {
        const kind = FORM_CONTROLS[i]!
        if (kind === 'button') expect(control.textContent).toBe('Label button')
        else expect(control.labels?.[0]?.textContent).toContain(`Label ${kind}`)
      }
      expect(live[2]!.type).toBe('number')
      expect(live[2]!.value).toBe('0')
      expect(live[4]!.checked).toBe(true)
      document.body.replaceChildren()
    })

  it('a control added on a dark section takes the scheme colours that read on it', () => {
    const doc = site()
    const text = '#f2e8d5'
    doc.colorScheme = {
      shown: 'dark',
      dark: {
        ground: '#7a2e1e',
        text,
        primary: '#ffddb0',
        surface: '#a8432a',
        muted: '#e8d9bd',
        accent: '#ffddb0',
        accent2: '#ffddb0',
        line: '#a8432a',
      },
      light: {
        ground: '#fff8f7',
        text: '#21190b',
        primary: '#82643b',
        surface: '#faeae7',
        muted: '#5d5442',
        accent: '#82643b',
        accent2: '#82643b',
        line: '#d4cac9',
      },
    }
    const sec = doc.pages[0]!.elements[0] as GroupElement
    sec.children.unshift({
      ...createShape({ id: 'band', x: 0, y: 0, width: 1440, height: 400, fill: '#a8432a' }),
      layout: { absolute: true },
    })
    const { doc: out } = run(doc, [
      { op: 'addFormControl', page: 0, control: 'text', parent: 'sec', id: 'name' },
      { op: 'addFormControl', page: 0, control: 'button', parent: 'sec', id: 'send' },
      {
        op: 'addFormControl',
        page: 0,
        control: 'email',
        parent: 'sec',
        id: 'own',
        color: '#000000',
      },
    ])
    expect(form(out, 'name')).toMatchObject({ color: text, fill: '#a8432a', stroke: text })
    expect(form(out, 'send')).toMatchObject({ color: '#a8432a', fill: text })
    // colours the agent gives are its own
    expect(form(out, 'own').color).toBe('#000000')
  })
})

describe('form ops through the agent surface', () => {
  beforeEach(() => editor.loadDoc(createDocument({ width: 100, height: 100 })))

  it('the design_apply catalog lists the form ops with the elements', async () => {
    const { designOpCatalogBody } = await import('./design-ops')
    const elements = designOpCatalogBody().groups.find((g) => g.name === 'elements')!
    expect(elements.ops).toEqual(expect.arrayContaining(['addFormControl', 'setFormControl']))
  })
})
