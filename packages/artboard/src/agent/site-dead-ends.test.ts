// SPDX-License-Identifier: Apache-2.0
// A website's dead ends (docs/spec/editors/website-app.md, Form submission, Dead ends).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, GroupElement } from '../types'
import { createDocument, createFormControl, createText } from '../utils/factory'
import { critiqueDesign, estimateLayouter } from './critic'
import { pageDeadEnds } from './site-dead-ends'

function site(): ArtboardDocument {
  const doc = createDocument({ name: 'Northlight', width: 1440, height: 900 })
  doc.kind = 'site'
  const go = createText({ id: 'go', role: 'cta', text: 'Save my seat', x: 80, y: 80 })
  // a single field and no button: Enter sends it once the site has an address
  const field = Object.assign(createFormControl('email', { label: 'Email' }), { id: 'mail' })
  const form: GroupElement = {
    id: 'signup',
    type: 'group',
    role: 'section',
    section: 'cta',
    x: 0,
    y: 400,
    width: 1440,
    height: 400,
    rotation: 0,
    opacity: 1,
    children: [field],
  }
  doc.pages[0]!.elements = [go, form]
  return doc
}

const codes = (doc: ArtboardDocument) => pageDeadEnds(doc, doc.pages[0]!).map((d) => d.code)

describe('website dead ends', () => {
  it("a website's form with no address and a button with no target are dead ends, named by design check and the export", () => {
    const doc = site()
    expect(codes(doc)).toEqual(['form_unsent', 'cta_no_target'])
    const checks = critiqueDesign(doc, { layouter: estimateLayouter }).map((i) => i.check)
    expect(checks).toEqual(expect.arrayContaining(['form-unsent', 'cta-no-target']))
    // an address and a link to the form's section end them
    doc.site = { form: { action: 'mailto:hello@northlight.example' } }
    doc.pages[0]!.elements[0]!.link = { page: doc.pages[0]!.id, element: 'signup' }
    expect(codes(doc)).toEqual([])
    // a button inside a linked group goes where the group goes
    const inner = site()
    inner.site = doc.site
    const go = inner.pages[0]!.elements[0]!
    inner.pages[0]!.elements[0] = {
      ...(inner.pages[0]!.elements[1] as GroupElement),
      id: 'wrap',
      role: undefined,
      section: undefined,
      link: { url: 'https://northlight.example' },
      children: [go],
    }
    expect(codes(inner)).toEqual([])
    // a deck has no form address to miss
    doc.kind = 'deck'
    doc.site = undefined
    expect(codes(doc)).toEqual([])
  })

  it('a calculator is no dead end, but signup controls beside it are', () => {
    const doc = site()
    const form = doc.pages[0]!.elements[1] as GroupElement
    const mail = form.children[0]!
    const qty = createFormControl('number', { id: 'qty', fieldName: 'qty', value: '2' })
    const total = Object.assign(createText({ id: 'total', text: '20', x: 80, y: 200 }), {
      calc: { formula: 'qty * 10', decimals: 0, prefix: '', suffix: '' },
    })
    form.children = [qty, total]
    expect(codes(doc)).toEqual(['cta_no_target'])
    form.children = [qty, total, mail]
    expect(pageDeadEnds(doc, doc.pages[0]!)[0]).toMatchObject({
      code: 'form_unsent',
      ids: ['qty', 'mail'],
    })
  })
})
