// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { FormControlElement } from '../types'
import { createDocument, createFormControl } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { gladSchema } from '../export/glad-schema'
import { buildHtmlFiles } from '../export/html/bundle'
import { renderPageMarkup } from '../export/html/render'
import { pageToSvg } from '../export/svg'
import { documentFamilies } from '../fonts/loader'
import { usage } from '../fonts/embed'
import { useScheme } from '../utils/scheme'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { URL as NodeURL } from 'node:url'
import { schemeExport } from '../export/html/scheme'

const kinds = [
  'text',
  'email',
  'number',
  'textarea',
  'checkbox',
  'radio',
  'select',
  'button',
] as const
const documentWithControls = () => {
  const doc = createDocument({ width: 1280, height: 900 })
  doc.kind = 'site'
  doc.pages[0]!.elements = kinds.map((control, i) =>
    createFormControl(control, {
      id: `field-${control}`,
      x: 20,
      y: 20 + i * 100,
      label: `Label ${control}`,
      fieldName: control,
      value:
        control === 'number'
          ? '2'
          : control === 'textarea'
            ? '\nFirst line\nSecond line\n'
            : 'First',
      placeholder: 'Type here',
      checked: true,
      step: 0.5,
      options: ['First', 'Second'],
    }),
  )
  return doc
}

describe('form controls', () => {
  it('form controls save and reopen with their settings', () => {
    const doc = documentWithControls()
    const fixture = new NodeURL('../../../../../tmp/form-controls/controls.glad', import.meta.url)
    mkdirSync(new NodeURL('.', fixture), { recursive: true })
    writeFileSync(fixture, serializeDoc(doc))
    let back
    try {
      back = parseGladOfficeFile(readFileSync(fixture, 'utf8'))
    } finally {
      rmSync(fixture)
    }
    expect(back.pages[0]!.elements).toEqual(doc.pages[0]!.elements)
    const schema = JSON.stringify(gladSchema())
    expect(schema).toContain('"form"')
    expect(schema).toContain('"control"')
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].elements[0].control = 'password'
    expect(() => parseGladOfficeFile(JSON.stringify(raw))).toThrow()
    raw.pages[0].elements[0].control = 'text'
    delete raw.pages[0].elements[0].label
    expect(() => parseGladOfficeFile(JSON.stringify(raw))).toThrow()
    raw.pages[0].elements[0].label = 'A safe label'
    Object.assign(raw.pages[0].elements[0], {
      value: 42,
      options: [1, 'One'],
      checked: 'true',
      step: -1,
      fontFamily: 'bad";background:url(https://example.com/)',
      fontSize: -1,
      fontWeight: 'bold',
      color: 'url(https://example.com/)',
      fill: 'url(https://example.com/)',
      stroke: 'red;opacity:0',
      strokeWidth: -1,
      radius: -1,
    })
    expect(parseGladOfficeFile(JSON.stringify(raw)).pages[0]!.elements[0]).toMatchObject({
      label: 'A safe label',
      value: '',
      options: ['One'],
      checked: false,
      step: 1,
      fontFamily: 'Inter',
      fontSize: 16,
      fontWeight: 400,
      color: '#1f232d',
      fill: '#ffffff',
      stroke: '#8b909a',
      strokeWidth: 1,
      radius: 4,
    })
  })

  for (const kind of ['site', 'app'] as const) {
    for (const exact of [true, false]) {
      it(`${exact ? 'exact' : 'responsive'} ${kind === 'site' ? 'website' : 'app'} HTML exports labelled native controls without JavaScript`, () => {
        const doc = documentWithControls()
        doc.kind = kind
        doc.pages[0]!.autoLayout = {
          direction: 'column',
          gap: 12,
          padding: { t: 20, r: 20, b: 20, l: 20 },
          align: 'stretch',
          justify: 'start',
        }
        const files = buildHtmlFiles(doc, kind, undefined, 'en', 'Pause', undefined, exact)
        const html = [...files].find(([name]) =>
          kind === 'app'
            ? name.startsWith('screen-') && name.endsWith('.html')
            : name === 'index.html',
        )![1] as string
        // An inert parse runs none of the export's existing navigation/motion scripts.
        const parsed = new DOMParser().parseFromString(html, 'text/html')
        document.body.replaceChildren(...Array.from(parsed.body.childNodes))
        const controls = [
          ...document.body.querySelectorAll<
            HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement
          >(
            '.artboard-form input,.artboard-form textarea,.artboard-form select,.artboard-form button',
          ),
        ]
        expect(controls).toHaveLength(8)
        expect(new Set(controls.map((c) => c.id)).size).toBe(8)
        for (const [i, control] of controls.entries()) {
          expect(control.disabled).toBe(false)
          expect(control.closest('[inert]')).toBeNull()
          if (kinds[i] === 'button') expect(control.textContent).toBe('Label button')
          else
            expect((control as HTMLInputElement).labels?.[0]?.textContent).toContain(
              `Label ${kinds[i]}`,
            )
        }
        const text = controls[0] as HTMLInputElement
        text.value = 'Visitor text'
        expect(text.value).toBe('Visitor text')
        expect((controls[1] as HTMLInputElement).type).toBe('email')
        const number = controls[2] as HTMLInputElement
        number.stepUp()
        expect(number.value).toBe('2.5')
        expect(controls[3]!.tagName).toBe('TEXTAREA')
        expect((controls[3] as HTMLTextAreaElement).value).toBe('\nFirst line\nSecond line\n')
        const checkbox = controls[4] as HTMLInputElement
        expect(checkbox.checked).toBe(true)
        checkbox.click()
        expect(checkbox.checked).toBe(false)
        const radio = controls[5] as HTMLInputElement
        const other = radio.cloneNode(true) as HTMLInputElement
        other.id = 'other-radio'
        other.checked = false
        radio.after(other)
        other.click()
        expect(other.checked).toBe(true)
        expect(radio.checked).toBe(false)
        const select = controls[6] as HTMLSelectElement
        expect(select.value).toBe('First')
        select.value = 'Second'
        expect(select.value).toBe('Second')
        expect((controls[7] as HTMLButtonElement).type).toBe('button')
        document.body.replaceChildren()
      })
    }
  }

  it('a ticked box or radio without a value of its own sends one', () => {
    const doc = documentWithControls()
    const sent = (value: string) => {
      for (const el of doc.pages[0]!.elements as FormControlElement[]) el.value = value
      const html = renderPageMarkup(doc, 0, () => null)
      const parsed = new DOMParser().parseFromString(html, 'text/html')
      return ['checkbox', 'radio', 'text'].map(
        (type) => parsed.querySelector<HTMLInputElement>(`input[type="${type}"]`)!.value,
      )
    }
    expect(sent('')).toEqual(['on', 'Label radio', ''])
    expect(sent('yes')).toEqual(['yes', 'yes', 'yes'])
  })

  it('form labels, values and options are escaped in HTML', () => {
    const doc = documentWithControls()
    const text = '<img src=x onerror="alert(1)"> & "value"'
    for (const el of doc.pages[0]!.elements as FormControlElement[]) {
      el.label = text
      el.value = text
      el.placeholder = text
      el.fieldName = text
      el.options = [text, '</option><script>alert(2)</script>']
      el.id += '" onfocus="alert(3)'
    }
    const html = renderPageMarkup(doc, 0, () => null)
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    expect(parsed.querySelector('img,script,[onfocus],[onerror]')).toBeNull()
    expect(parsed.querySelector('input')?.value).toBe(text)
    expect(parsed.querySelector('textarea')?.value).toBe(text)
    expect(parsed.querySelector('option')?.textContent).toBe(text)
    expect(parsed.querySelector('input')?.labels?.[0]?.textContent?.trim()).toBe(text)
  })

  it('form controls carry their fonts and colours through export', () => {
    const doc = documentWithControls()
    const el = doc.pages[0]!.elements[0] as FormControlElement
    Object.assign(el, {
      fontFamily: 'Noto Serif',
      fontSize: 21,
      fontWeight: 700,
      color: '#112233',
      fill: '#f1f2f3',
      stroke: '#334455',
      strokeWidth: 2,
      radius: 9,
    })
    expect(documentFamilies(doc)).toContain('Noto Serif')
    const font = usage(doc.pages).get('Noto Serif')!
    expect(font.weights.has(700)).toBe(true)
    expect(font.chars.has('L'.codePointAt(0)!)).toBe(true)
    const html = renderPageMarkup(doc, 0, () => null)
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    const input = parsed.querySelector('input')!
    expect(input.style.backgroundColor, input.outerHTML).toBe('rgb(241, 242, 243)')
    expect(input.style.borderRadius).toBe('9px')
    expect(input.style.borderWidth).toBe('2px')
    expect(input.closest('.artboard-form')?.getAttribute('style')).toContain('Noto Serif')
    expect(buildHtmlFiles(doc).get('tokens.css')).toContain('#112233')
    el.label = el.value = '#112233'
    el.options = ['#f1f2f3']
    doc.colorScheme = {
      light: {
        ground: '#ffffff',
        text: '#112233',
        primary: '#445566',
        surface: '#f1f2f3',
        muted: '#667788',
        accent: '#778899',
        accent2: '#8899aa',
        line: '#334455',
      },
      dark: {
        ground: '#111111',
        text: '#eeeeee',
        primary: '#aabbcc',
        surface: '#222222',
        muted: '#aabbdd',
        accent: '#bbccdd',
        accent2: '#ccddee',
        line: '#999999',
      },
    }
    const dark = useScheme(doc, 'dark').pages[0]!.elements[0] as FormControlElement
    expect(dark.color).not.toBe(el.color)
    expect(dark.fill).not.toBe(el.fill)
    expect(dark).toMatchObject({ label: '#112233', value: '#112233', options: ['#f1f2f3'] })
    ;(doc.pages[0]!.elements[4] as FormControlElement).color = '#112233'
    const files = buildHtmlFiles(
      doc,
      'site',
      undefined,
      'en',
      'Pause',
      undefined,
      false,
      undefined,
      schemeExport(doc.colorScheme, 'Switch between light and dark'),
    )
    const themed = new DOMParser().parseFromString(files.get('index.html') as string, 'text/html')
    expect(themed.querySelector('input[type="checkbox"]')?.getAttribute('style')).toMatch(
      /accent-color:\s*var\(/,
    )
  })

  it('SVG draws form controls with their labels and initial state', () => {
    const doc = documentWithControls()
    const select = doc.pages[0]!.elements[6] as FormControlElement
    select.value = 'A removed option'
    const svg = pageToSvg(doc, 0)
    for (const kind of kinds) expect(svg).toContain(`Label ${kind}`)
    expect(svg).toContain('First')
    expect(svg).not.toContain('<input')
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const selected = parsed.querySelector('[data-el-id="field-select"]')!
    expect(selected.textContent).toContain('First')
    expect(selected.textContent).not.toContain('A removed option')
    expect(parsed.querySelector('[data-el-id="field-checkbox"] path')).not.toBeNull()
    expect(parsed.querySelectorAll('[data-el-id="field-radio"] circle')).toHaveLength(2)
  })
})
