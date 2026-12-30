// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Trusted Types
import { afterEach, expect, it, vi } from 'vitest'

class Wrapped {
  readonly kind: string
  readonly value: string
  constructor(kind: string, value: string) {
    this.kind = kind
    this.value = value
  }
}

/** A stand-in for the browser's `trustedTypes`, recording the policies created. */
function fakeTrustedTypes() {
  const created: string[] = []
  return {
    created,
    createPolicy(
      name: string,
      rules: { createHTML(s: string): string; createScriptURL(s: string): string },
    ) {
      created.push(name)
      return {
        createHTML: (s: string) => new Wrapped('html', rules.createHTML(s)),
        createScriptURL: (s: string) => new Wrapped('url', rules.createScriptURL(s)),
      }
    },
  }
}

async function load() {
  vi.resetModules()
  return import('../src/trusted-types')
}

afterEach(() => vi.unstubAllGlobals())

it('without Trusted Types the HTML comes back as the same string', async () => {
  vi.stubGlobal('trustedTypes', undefined)
  const { trustedHtml } = await load()
  expect(trustedHtml('<b>x</b>')).toBe('<b>x</b>')
  expect(trustedHtml(undefined)).toBe('')
})

it('every HTML sink goes through the one svelte-html policy, created once', async () => {
  const factory = fakeTrustedTypes()
  vi.stubGlobal('trustedTypes', factory)
  const { trustedHtml, POLICY_NAME } = await load()
  const first = trustedHtml('<img src=x onerror=alert(1)>') as unknown as Wrapped
  trustedHtml(null)
  expect(POLICY_NAME).toBe('svelte-html')
  expect(factory.created).toEqual(['svelte-html'])
  // the policy funnels, it does not sanitise: escaping is the caller's job
  expect(first).toEqual(new Wrapped('html', '<img src=x onerror=alert(1)>'))
})

it('script URLs pass only from the page origin or blob:', async () => {
  vi.stubGlobal('trustedTypes', fakeTrustedTypes())
  vi.stubGlobal('location', { href: 'https://gladoffice.com/editor.html' })
  const { trustedScriptUrl, isAllowedScriptUrl } = await load()
  expect(trustedScriptUrl(new URL('https://gladoffice.com/sw.js'))).toEqual(
    new Wrapped('url', 'https://gladoffice.com/sw.js'),
  )
  expect(isAllowedScriptUrl('assets/worker-1.js')).toBe(true)
  expect(isAllowedScriptUrl('blob:https://gladoffice.com/0b4c')).toBe(true)
  expect(isAllowedScriptUrl('blob:https://evil.example/0b4c')).toBe(false)
  expect(isAllowedScriptUrl('https://evil.example/x.js')).toBe(false)
  expect(isAllowedScriptUrl('data:text/javascript,1')).toBe(false)
  expect(() => trustedScriptUrl('https://evil.example/x.js')).toThrow(TypeError)
})

it('the default policy takes script URLs from the page origin or blob: only, and no markup or script', async () => {
  const created: { name: string; rules: Record<string, unknown> }[] = []
  vi.stubGlobal('trustedTypes', {
    createPolicy(name: string, rules: Record<string, unknown>) {
      created.push({ name, rules })
      return {}
    },
  })
  vi.stubGlobal('location', { href: 'https://gladoffice.com/editor.html' })
  const { installDefaultPolicy, cleanLibraryHtml } = await load()
  installDefaultPolicy()
  installDefaultPolicy()
  expect(created.map((c) => c.name)).toEqual(['default'])
  const rules = created[0]!.rules as {
    createScriptURL(s: string): string
    createHTML(s: string): string | null
  }
  // Vite's worker constructors and the libraries' workers: the page's own files
  expect(rules.createScriptURL('https://gladoffice.com/assets/worker-1.js')).toBe(
    'https://gladoffice.com/assets/worker-1.js',
  )
  expect(rules.createScriptURL('blob:https://gladoffice.com/0b4c')).toBe(
    'blob:https://gladoffice.com/0b4c',
  )
  for (const url of [
    'https://evil.example/x.js',
    'data:text/javascript,1',
    'blob:https://evil.example/1',
  ])
    expect(() => rules.createScriptURL(url)).toThrow(TypeError)
  // text makes no element: a library that clears a node or decodes entities
  for (const text of ['', '&lt;b&gt; &#128104;', '.a > .b { color: red }'])
    expect(rules.createHTML(text)).toBe(text)
  // markup needs a named policy, or a library's cleaner
  expect(rules.createHTML('<b>x</b>')).toBeNull()
  cleanLibraryHtml((html) => html.replaceAll('<script></script>', ''))
  expect(rules.createHTML('<b>x</b><script></script>')).toBe('<b>x</b>')
  // no script text is ever made trusted
  expect(Object.keys(created[0]!.rules)).toEqual(['createHTML', 'createScriptURL'])
})

it('a document that has its default policy already is left as it is', async () => {
  // another bundle's copy of this module in the same document made it first: a second
  // createPolicy('default') throws (WebKit)
  const created: string[] = []
  vi.stubGlobal('trustedTypes', {
    defaultPolicy: {},
    createPolicy(name: string) {
      created.push(name)
      throw new TypeError(`Policy with name '${name}' already exists.`)
    },
  })
  const { installDefaultPolicy } = await load()
  expect(() => installDefaultPolicy()).not.toThrow()
  expect(created).toEqual([])
})

it('without Trusted Types the default policy is not installed', async () => {
  vi.stubGlobal('trustedTypes', undefined)
  const { installDefaultPolicy } = await load()
  expect(() => installDefaultPolicy()).not.toThrow()
})
