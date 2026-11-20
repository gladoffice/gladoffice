// SPDX-License-Identifier: Apache-2.0
// Form submission on exported websites (docs/spec/editors/website-app.md, Form submission).
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../types'
import { createDocument, createFormControl } from '../utils/factory'
import { applyDesignOps } from '../agent/design-ops'
import { buildHtmlFiles } from '../export/html/bundle'
import { cleanForm, formActionPolicy } from './settings'

function site(): ArtboardDocument {
  const d = createDocument({ width: 1440, height: 900, name: 'Contact' })
  d.kind = 'site'
  d.pages[0]!.elements.push(
    createFormControl('email', { id: 'mail', fieldName: 'email', label: 'Email' }),
    createFormControl('button', { id: 'send', label: 'Send' }),
  )
  return d
}
const page = (d: ArtboardDocument) => {
  const html = buildHtmlFiles(d, 'site').get('index.html') as string
  return new DOMParser().parseFromString(html, 'text/html')
}

describe('form submission', () => {
  it('a form address is an https, http or mailto: address', () => {
    expect(cleanForm({ action: ' https://example.com/hook?x=1 ', method: 'get' })).toEqual({
      action: 'https://example.com/hook?x=1',
      method: 'get',
    })
    expect(cleanForm({ action: 'mailto:hi@example.com', method: 'get' })).toEqual({
      action: 'mailto:hi@example.com',
    })
    for (const action of [
      'javascript:alert(1)',
      'ftp://x',
      '/relative',
      'https://u:p@x.com',
      'mailto:nobody',
    ])
      expect(cleanForm({ action }), action).toBeUndefined()
    expect(formActionPolicy(undefined)).toBe("form-action 'none'")
    expect(formActionPolicy({ action: 'https://example.com/hook?x=1' })).toBe(
      "form-action 'self' https:",
    )
    expect(formActionPolicy({ action: 'http://192.168.1.5:8080/hook' })).toBe(
      "form-action 'self' https: http://192.168.1.5:8080",
    )
    expect(formActionPolicy({ action: 'mailto:hi@example.com' })).toBe(
      "form-action 'self' https: mailto:",
    )
  })

  it('the exported forms send to the address set in the site settings', () => {
    const d = site()
    const out = applyDesignOps(d, [
      { op: 'setSiteSettings', form: { action: 'https://example.com/hook', method: 'get' } },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    const doc = page(out.doc)
    const form = doc.querySelector<HTMLFormElement>('form#gladoffice-form')!
    expect(form.getAttribute('action')).toBe('https://example.com/hook')
    expect(form.getAttribute('method')).toBe('get')
    expect(doc.querySelector('input[name="email"]')!.getAttribute('form')).toBe('gladoffice-form')
    expect(doc.querySelector('button')!.getAttribute('type')).toBe('submit')
    expect(
      doc.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content'),
    ).toBe("form-action 'self' https:")
    // a mailto: address posts the fields as text
    const mail = applyDesignOps(d, [
      { op: 'setSiteSettings', form: { action: 'mailto:hi@example.com' } },
    ])
    if ('failure' in mail) throw new Error(mail.failure.error)
    const mailed = page(mail.doc).querySelector('form#gladoffice-form')!
    expect([mailed.getAttribute('method'), mailed.getAttribute('enctype')]).toEqual([
      'post',
      'text/plain',
    ])
    // an address that is not one is refused
    const bad = applyDesignOps(d, [{ op: 'setSiteSettings', form: { action: 'javascript:x' } }])
    expect('failure' in bad && bad.failure.error).toMatch(/https, http or mailto/)
  })

  it('without an address the exported forms send nothing', () => {
    const doc = page(site())
    expect(doc.querySelector('form')).toBeNull()
    expect(doc.querySelector('button')!.getAttribute('type')).toBe('button')
    expect(doc.querySelector('input[name="email"]')!.hasAttribute('form')).toBe(false)
    expect(
      doc.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content'),
    ).toBe("form-action 'none'")
  })
})
