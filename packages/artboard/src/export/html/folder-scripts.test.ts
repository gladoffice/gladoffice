// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The website folder moves each page's inline scripts into js/site.js without touching a
// script element's src or text, Trusted Types sinks even in a parsed, inert page
// (docs/spec/architecture.md, Trusted Types step 4).
import { afterEach, expect, it, vi } from 'vitest'
import { folderHtmlFiles } from './bundle'

afterEach(() => vi.restoreAllMocks())

it('the website folder moves inline scripts to js/site.js without writing a script element', () => {
  const writes: string[] = []
  const setAttribute = Element.prototype.setAttribute
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
    this: Element,
    name: string,
    value: string,
  ) {
    if (this.localName === 'script') writes.push(`setAttribute ${name}`)
    return setAttribute.call(this, name, value)
  })
  const text = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent')!
  vi.spyOn(Node.prototype, 'textContent', 'set').mockImplementation(function (
    this: Node,
    value: string | null,
  ) {
    if ((this as Element).localName === 'script') writes.push('textContent')
    text.set!.call(this, value)
  })
  const page = (n: number) =>
    `<!doctype html><html><head><style>a{}</style></head><body><p>${n}</p>` +
    `<script type="module">run(${n})</script><script>shared()</script><script src="x.js"></script></body></html>`
  const files = folderHtmlFiles(
    new Map<string, string | Uint8Array>([
      ['index.html', page(1)],
      ['two.html', page(2)],
    ]),
  )
  expect(writes).toEqual([])
  const one = new DOMParser().parseFromString(files.get('index.html') as string, 'text/html')
  const two = new DOMParser().parseFromString(files.get('two.html') as string, 'text/html')
  const refs = (d: Document) =>
    [...d.querySelectorAll('script')].map((s) => [
      s.getAttribute('src'),
      s.getAttribute('data-script'),
      s.getAttribute('type'),
      s.textContent,
    ])
  expect(refs(one)).toEqual([
    ['js/site.js', '0', 'module', ''],
    ['js/site.js', '1', null, ''],
    ['x.js', null, null, ''],
  ])
  expect(refs(two)).toEqual([
    ['js/site.js', '2', 'module', ''],
    ['js/site.js', '1', null, ''],
    ['x.js', null, null, ''],
  ])
  const site = files.get('js/site.js') as string
  for (const s of ['run(1)', 'run(2)', 'shared()']) expect(site).toContain(s)
})
