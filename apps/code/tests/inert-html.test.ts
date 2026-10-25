// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { inertHtml } from '../src/inert-html'
import { previewDocument, printDocument } from '../src/preview'

const R = 'https://remote.example'
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='

const page = `<!doctype html><html lang="en"><head>
<meta http-equiv="refresh" content="0;url=${R}/refresh"><base href="${R}/">
<link rel="stylesheet" href="${R}/a.css"><link rel="preconnect" href="${R}">
<script src="${R}/s.js"></script>
<style>@import "${R}/i.css"; p { color: red; background: url(${R}/bg.png) }
@font-face { font-family: f; src: url(${R}/f.woff2) } .ok { background: url("${PIXEL}") }</style>
</head><body background="${R}/body.png">
<p class="ok" style="color: blue; background-image: url('${R}/attr.png')">text</p>
<img src="${R}/img.png" alt="remote"><img src="${PIXEL}" alt="inline">
<img srcset="${R}/a.png 1x, ${PIXEL} 2x" alt="mixed">
<picture><source srcset="${R}/p.png"></picture>
<video poster="${R}/poster.png" src="${R}/v.mp4"></video>
<iframe src="${R}/frame"></iframe><object data="${R}/o"></object><embed src="${R}/e">
<table background="${R}/t.png"><tr><td>cell</td></tr></table>
<svg><image href="${R}/i.png"/><image xlink:href="${R}/x.png"/><use href="${R}/u.svg#a"/>
<use href="#local"/><rect fill="url(${R}/p.svg#g)"/><rect fill="url(#grad)"/>
<filter><feImage href="${R}/fe.png"/></filter></svg>
<template shadowrootmode="open"><img src="${R}/shadow.png"></template>
<form action="${R}/f"><input name="q" formaction="${R}/fa"></form>
<a href="${R}/away" ping="${R}/ping" target="_top">away</a><a href="#here">here</a>
</body></html>`

describe('inert HTML', () => {
  it('keeps inline data and drops every remote reference', () => {
    const { html, removed } = inertHtml(page, { wholeDocument: true })
    expect(removed).toBe(true)
    // the only mention of the remote origin left is the link's own address
    expect(html.split(R).length - 1).toBe(1)
    expect(html).toContain(`href="${R}/away"`)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(
      doc.querySelectorAll('meta, base, link, script, iframe, object, embed, form'),
    ).toHaveLength(0)
    expect(doc.querySelector('img[alt="remote"]')?.hasAttribute('src')).toBe(false)
    expect(doc.querySelector('img[alt="inline"]')?.getAttribute('src')).toBe(PIXEL)
    expect(doc.querySelector('img[alt="mixed"]')?.hasAttribute('srcset')).toBe(false)
    expect(doc.querySelector('rect[fill="url(#grad)"]')).not.toBeNull()
    // the page itself survives: language, text, form fields, styles that load nothing
    expect(doc.documentElement.lang).toBe('en')
    expect(doc.querySelector('td')?.textContent).toBe('cell')
    expect(doc.querySelector('input[name="q"]')).not.toBeNull()
    expect(doc.querySelector('p')?.getAttribute('style')).toMatch(/color: blue/)
    expect(doc.querySelector('style')?.textContent).toMatch(/color: red/)
  })

  it("reads CSS with the browser's parser", () => {
    const { html } = inertHtml(
      `<style>.a { background: u\\72l(${R}/escaped.png) } .b { background: image-set("${R}/set.png" 1x) }` +
        ` @media screen { .c { cursor: url(${R}/c.png), auto } } .d { color: green }` +
        ` .e::after { content: "\\3c /style\\3e \\3c img alt=smuggled\\3e " }</style><p class="a b c d">x</p>`,
      { wholeDocument: true },
    )
    expect(html).not.toContain(R)
    expect(html).toMatch(/color: green/)
    // nothing in a style element can close it
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelectorAll('img')).toHaveLength(0)
  })

  it('reads what the parser keeps as written with the CSS tokenizer', () => {
    // custom properties and values with var() come back from the parser unparsed, escapes
    // and comments included
    const hidden = [
      `--a: u\\72l(${R}/hex.png)`,
      `--b: \\75 \\52 L(${R}/hex-space.png)`,
      `--c: u\\rl(${R}/letter.png)`,
      `--d: U\\000052l("${R}/quoted.png")`,
      `--e: \\69mage-set("${R}/set.png" 1x)`,
      `--f: -webkit-image-s\\65t("${R}/webkit.png" 1x)`,
      `--g: /* u */ u\\72l(${R}/comment.png)`,
      `--h: u\\72l("data:x") u\\72l(${R}/after-data.png)`,
      `--i: u\\72l(data:x) u\\72l(${R}/after-unquoted.png)`,
      `background-image: var(--none, u\\72l(${R}/fallback.png))`,
    ]
    const attributes = inertHtml(
      hidden.map((d) => `<p style="${d.replaceAll('"', '&quot;')};color:red">x</p>`).join(''),
    )
    expect(attributes.removed).toBe(true)
    expect(attributes.html).not.toContain(R)
    expect(attributes.html.match(/color: red/g)).toHaveLength(hidden.length)
    const sheet = inertHtml(
      `<style>${hidden.map((d, i) => `.s${i} { ${d}; color: red }`).join('\n')}</style>`,
      { wholeDocument: true },
    )
    expect(sheet.removed).toBe(true)
    expect(sheet.html).not.toContain(R)
    expect(sheet.html.match(/color: red/g)).toHaveLength(hidden.length)
    // presentation attributes are CSS too
    expect(inertHtml(`<svg><rect fill="u\\72l(${R}/p.svg#g)"/></svg>`).html).not.toContain(R)
    // inline data, in-page references and strings that only mention a function stay
    const kept = inertHtml(
      `<p style="--a: u\\72l(&quot;${PIXEL}&quot;); --b: url(#g); --c: &quot;url(x) image(y)&quot;; ` +
        `--d: \\201C; background-image: var(--a)">x</p>`,
    )
    expect(kept.removed).toBe(false)
    expect(kept.html).toContain(PIXEL)
    expect(kept.html).toContain('--c: &quot;url(x) image(y)&quot;')
  })

  it('outside links open nowhere and in-page links still scroll', () => {
    const links =
      `<a href="${R}/x" target="_top">out</a><a href="other.html" title="Other">relative</a>` +
      `<a href="#s" target="_parent">in</a><svg><a href="${R}/y"><text>svg</text></a></svg>`
    const doc = new DOMParser().parseFromString(
      inertHtml(links, { inertLinks: true }).html,
      'text/html',
    )
    const link = (text: string) =>
      [...doc.querySelectorAll('a')].find((a) => a.textContent === text)!
    for (const text of ['out', 'relative', 'svg']) {
      expect(link(text).hasAttribute('href')).toBe(false)
      expect(link(text).hasAttribute('target')).toBe(false)
    }
    expect(link('out').dataset.href).toBe(`${R}/x`)
    expect(link('out').title).toBe(`${R}/x`)
    expect(link('relative').title).toBe('Other')
    expect(link('in').getAttribute('href')).toBe('#s')
    expect(link('in').hasAttribute('target')).toBe(false)
    // HTML to Word keeps links, which become hyperlinks
    expect(inertHtml(links).html).toContain(`href="${R}/x"`)
  })

  it('reports whether anything was removed', () => {
    expect(
      inertHtml(`<h1>Plain</h1><img src="${PIXEL}" alt="x"><a href="${R}">link</a>`).removed,
    ).toBe(false)
    expect(inertHtml(`<img src="${R}/x.png">`).removed).toBe(true)
    expect(inertHtml(`<p style="background:url(${R}/x.png)">x</p>`).removed).toBe(true)
  })

  it('an escaped @import is reported as removed too; one in a comment or string is not', () => {
    for (const at of ['@import', '@\\69mport', '@\\49 MPORT', '@i\\mport'])
      expect(inertHtml(`<p>x</p><style>${at} "${R}/a.css"; p{color:red}</style>`).removed, at).toBe(
        true,
      )
    expect(
      inertHtml(`<p>x</p><style>/* @import "${R}/a.css"; */ p{color:red}</style>`).removed,
    ).toBe(false)
    expect(inertHtml(`<p>x</p><style>p::after{content:"@import"}</style>`).removed).toBe(false)
  })

  it('the preview and the print make an HTML page and Markdown inert', () => {
    // where the remote origin is still named: only unused link addresses
    const named = (out: string) => {
      const doc = new DOMParser().parseFromString(out, 'text/html')
      return [
        ...[...doc.querySelectorAll('*')].flatMap((element) =>
          [...element.attributes]
            .filter((attribute) => attribute.value.includes(R))
            .map((attribute) => attribute.name),
        ),
        ...[...doc.querySelectorAll('style')].filter((style) => style.textContent?.includes(R)),
      ]
    }
    for (const out of [
      previewDocument('html', page),
      printDocument('page.html', page),
      previewDocument(
        'markdown',
        `# T\n\n![pic](${R}/md.png)\n\n[link](${R}/l)\n\n<img srcset="${R}/s.png 1x">`,
      ),
    ])
      expect(new Set(named(out))).toEqual(new Set(['data-href', 'title']))
  })
})
