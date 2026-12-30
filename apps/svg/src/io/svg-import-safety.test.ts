// SPDX-License-Identifier: Apache-2.0
// Import safety (docs/spec/svg-editor.md; docs/spec/architecture.md, Outside content): an
// opened, pasted or library SVG keeps only what the allowlist allows, and every animation
// the editor writes or reads still plays.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { importSvg } from './svg-import'
import { drawingFromMarkup, readSvgFile, serializeSvgFile } from './svg-file'
import { sanitizeCss, sanitizeMarkup } from './svg-preserve'
import { deserializeProject, serializeProject } from './project-file'
import { createDefaultProject, createForeign } from '../model/factories'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const SVG = 'xmlns="http://www.w3.org/2000/svg"'
const XHTML = 'xmlns="http://www.w3.org/1999/xhtml"'
const PAYLOAD = encodeURIComponent('<script>top.document.title = "pwned"</script>')

/** everything an import puts on the canvas or in the saved project */
const kept = (svg: string) => JSON.stringify(importSvg(svg).project)

describe('an imported SVG keeps no frame, script or remote load', () => {
  it('an imported SVG keeps no frame', () => {
    // the audit's G2 and G4: a credentialless frame of the app's own embed page, or of a tracker
    const svg = `<svg ${SVG} width="100" height="100"><foreignObject width="10" height="10"><iframe ${XHTML} credentialless="" src="/embed-frame.html#${PAYLOAD}"></iframe><iframe ${XHTML} credentialless="" src="https://tracker.example/"></iframe><div ${XHTML}>Label</div></foreignObject><rect width="5" height="5"/></svg>`
    const all = kept(svg)
    expect(all).not.toMatch(/iframe|credentialless|embed-frame|tracker/)
    // the text label inside stays
    expect(all).toContain('Label')
  })

  it('drops every element that loads or runs, in any namespace', () => {
    for (const element of [
      `<iframe ${XHTML} srcdoc="&lt;script&gt;1&lt;/script&gt;"/>`,
      `<frame ${XHTML} src="https://x.example/"/>`,
      `<embed ${XHTML} src="https://x.example/"/>`,
      `<object ${XHTML} data="https://x.example/"/>`,
      `<link ${XHTML} rel="stylesheet" href="https://x.example/a.css"/>`,
      `<meta ${XHTML} http-equiv="refresh" content="0;url=https://x.example/"/>`,
      `<base ${XHTML} href="https://x.example/"/>`,
      `<form ${XHTML} action="https://x.example/"><input name="a"/></form>`,
      `<script ${XHTML}>alert(1)</script>`,
      `<img ${XHTML} src="https://x.example/pixel.png"/>`,
      `<textarea ${XHTML}>&lt;/textarea&gt;&lt;img src=x onerror=alert(1)&gt;</textarea>`,
      `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>`,
    ]) {
      const all = kept(
        `<svg ${SVG}><foreignObject width="9" height="9">${element}</foreignObject></svg>`,
      )
      expect(all, element).not.toMatch(
        /x\.example|<(iframe|frame|embed|object|link|meta|base|form|script|img|textarea|math)\b/,
      )
    }
    // an HTML element given the SVG namespace (an HTML parser would make it the real one)
    // and an unprefixed element of another namespace
    for (const element of [
      '<img src="https://x.example/a.png"/>',
      '<embed src="https://x.example/"/>',
      '<cursor href="https://x.example/c.png"/>',
      '<img xmlns="urn:x" src="https://x.example/b.png"/>',
    ])
      expect(kept(`<svg ${SVG}><g>${element}</g><rect width="1" height="1"/></svg>`)).not.toContain(
        'x.example',
      )
    // HTML outside a foreignObject
    expect(kept(`<svg ${SVG}><g><div ${XHTML}>loose</div></g></svg>`)).not.toContain('loose')
  })

  it('drops event handlers, javascript: and every address that loads', () => {
    const all = kept(
      `<svg ${SVG} xmlns:xlink="http://www.w3.org/1999/xlink"><defs><linearGradient id="g"/></defs>` +
        `<g onload="alert(1)" ONCLICK="alert(2)"><use href="https://x.example/s.svg#a"/>` +
        `<use xlink:href="data:image/svg+xml,&lt;svg/&gt;"/><a href="java&#9;script:alert(3)"><path d="M0 0"/></a>` +
        `<image href="data:text/html,x.example" width="1" height="1" xml:base="https://x.example/"/>` +
        `<feImage href="//x.example/i.png"/><path d="M0 0" fill="url(https://x.example/#g)"/>` +
        `<path d="M0 0" style="fill:url('https://x.example/p.png');stroke:red"/></g>` +
        `<foreignObject><div ${XHTML} onmouseover="alert(4)" style="background:url(https://x.example/b.png)">t</div></foreignObject></svg>`,
    )
    // a picture's own address stays as data under a name nothing loads
    const inert = 'data-gladoffice-href=\\"//x.example/i.png\\"'
    expect(all).toContain(inert)
    expect(all.replace(inert, '')).not.toMatch(
      /x\.example|onload|onclick|onmouseover|javascript|script:|xml:base/i,
    )
  })

  it('an embedded label picture keeps its own picture but no srcset', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    const all = kept(
      `<svg ${SVG}><foreignObject width="9" height="9"><div ${XHTML}>` +
        `<img src="${png}" srcset="https://x.example/2x.png 2x, https://x.example/3x.png 3x" alt="logo"/>` +
        `</div></foreignObject><image href="${png}" srcset="https://x.example/i.png 2x" width="1" height="1"/></svg>`,
    )
    expect(all).toContain(png)
    expect(all).toContain('logo')
    expect(all).not.toMatch(/x\.example|srcset/i)
  })

  it('keeps fragments, embedded pictures, relative pictures and links', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    const all = kept(
      `<svg ${SVG}><defs><linearGradient id="g"/></defs><g><use href="#g"/>` +
        `<image href="${png}" width="1" height="1"/><image href="pictures/a.png" width="1" height="1"/>` +
        `<a href="https://example.org/page"><path d="M0 0" fill="url(#g)"/></a></g></svg>`,
    )
    expect(all).toContain('href=\\"#g\\"')
    expect(all).toContain(png)
    expect(all).toContain('pictures/a.png')
    expect(all).toContain('https://example.org/page')
    expect(all).toContain('url(#g)')
  })

  it('drops SMIL that rewrites a link, an event handler or a style, or writes a remote value', () => {
    for (const animation of [
      '<set attributeName="href" to="#b"/>',
      '<animate attributeName="xlink:href" values="#a;#b"/>',
      '<set attributeName="onclick" to="alert(1)"/>',
      '<set attributeName="ONBEGIN" to="alert(1)"/>',
      '<set attributeName="style" to="fill:red"/>',
      '<set attributeName="fill" to="javascript:alert(1)"/>',
      '<animate attributeName="fill" values="red;url(https://x.example/#p)"/>',
      '<animateMotion><mpath href="https://x.example/p.svg#p"/></animateMotion>',
      '<set attributeName="src" to="https://x.example/p.png"/>',
      '<animate attributeName="SRC" values="#a;https://x.example/q.png"/>',
    ]) {
      const all = kept(
        `<svg ${SVG}><a href="#a"><rect id="r" width="2" height="2"/>${animation}</a></svg>`,
      )
      expect(all, animation).not.toMatch(
        /x\.example|javascript|alert|attributeName=\\"(href|xlink:href|style)/i,
      )
    }
    // an animation's own event handler goes, the animation stays
    const handler = kept(
      `<svg ${SVG}><rect width="2" height="2"><animate attributeName="x" to="5" dur="1s" onbegin="alert(1)"/></rect></svg>`,
    )
    expect(handler).not.toContain('onbegin')
    expect(handler).toContain('attributeName=\\"x\\"')
  })

  it('a stylesheet keeps @keyframes and its rules but loads nothing', () => {
    const css =
      '@import url(https://x.example/a.css);@import "https://x.example/b.css";' +
      '@font-face{font-family:F;src:url(https://x.example/f.woff2)}' +
      '.a{animation:spin 2s infinite;fill:url(#g)}' +
      '.b{background:image-set("https://x.example/i.png" 1x);behavior:url(x.htc);width:expression(alert(1))}' +
      '.c{background:u\\72l(https://x.example/e.png)}' +
      '@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}'
    const { css: out, stripped } = sanitizeCss(css)
    expect(stripped).toBe(true)
    expect(out).not.toMatch(/x\.example|@import|behavior|expression\(/)
    expect(out).toContain('@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}')
    expect(out).toContain('.a{animation:spin 2s infinite;fill:url(#g)}')
    // the same in a stylesheet of an opened file
    const all = kept(
      `<svg ${SVG}><style>${css.replaceAll('<', '&lt;')}</style><rect class="a" width="1" height="1"/></svg>`,
    )
    expect(all).not.toContain('x.example')
    expect(all).toContain('@keyframes spin')
    // a clean stylesheet is untouched
    expect(sanitizeCss('.a{fill:red}@keyframes k{to{opacity:0}}')).toEqual({
      css: '.a{fill:red}@keyframes k{to{opacity:0}}',
      stripped: false,
    })
  })

  it('an embedded font keeps its bytes through an edit and a Save', () => {
    const face = (src: string) => `@font-face{font-family:"F";src:${src} format("woff2")}`
    const keys = (svg: string) => importSvg(svg).warningMessages.map((message) => message.key)
    const drawing = (css: string) =>
      `<svg ${SVG} width="9" height="9"><defs><style>${css}</style></defs><text font-family="F">a</text></svg>`
    for (const type of ['font/woff2', 'application/font-woff', 'application/x-font-ttf'])
      for (const quote of ['"', "'", '']) {
        const css = face(`url(${quote}data:${type};base64,d09GMgABAAAAAAAB+/8=${quote})`)
        const { project } = readSvgFile(drawing(css), 'font.svg')
        const shape = createForeign({ id: 'new', tag: 'switch', markup: '<switch/>', bbox: null })
        const edited = {
          ...project,
          nodes: { ...project.nodes, new: shape },
          rootIds: [...project.rootIds, 'new'],
        }
        const saved = serializeSvgFile(edited)
        expect(saved.replace(/<metadata>[^]*<\/metadata>/, '')).toContain(css)
        // the model read back has them too
        expect(serializeSvgFile(readSvgFile(saved, 'font.svg').project)).toBe(saved)
        expect(keys(drawing(css))).toEqual(['io.svg.cssUnsupported'])
      }
    // no other data, nothing linked; what goes is no script
    for (const css of [
      face('url(data:text/html;base64,AAAA)'),
      face('url(https://x.example/f.woff2)'),
    ]) {
      expect(sanitizeCss(css).stripped).toBe(true)
      expect(keys(drawing(css))).toEqual(['io.svg.cssStripped', 'io.svg.cssUnsupported'])
    }
  })

  it.each([
    ['an @font-face in the address', 'background:url("https://x.example/@font-face{}x.png")'],
    ['the same unquoted', 'background:url(https://x.example/@font-face{}x.png)'],
    ['no end', 'background:url(https://x.example/a.png'],
    ['a quote without an end', 'background:url("https://x.example/a.png'],
    ['a comment in front', 'background:url(/**/https://x.example/a.png)'],
    ['a comment in src()', 'background:src(/**/"https://x.example/a.png")'],
    ['src()', 'background:src("https://x.example/a.png")'],
    ['an address without a protocol', 'background:url(//x.example/a.png)'],
    ['capitals', 'background:URL(HTTPS://x.example/a.png)'],
    ['an escaped name', 'background:\\75rl(https://x.example/a.png)'],
    ['an escape ended by a carriage return', 'background:\\75\r\nrl(https://x.example/a.png)'],
    ['an escaped letter that is no hex digit', 'background:u\\rl(https://x.example/a.png)'],
    ['an escaped address', 'background:url("\\68ttps://x.example/a.png")'],
    ['an escaped quote', 'background:url(\\"#/../x.example/a.png)'],
    [
      'a safe opening in a string before it',
      'content:\'url(data:image/png,\';background:url("https://x.example/a.png")',
    ],
    ['image-set()', 'background:image-set("https://x.example/a.png" 1x)'],
    [
      'image-set() of nested brackets',
      'background:-webkit-image-set("https://x.example/a(b(c)).png" 1x)',
    ],
    ['image-set() without an end', 'background:image-set("https://x.example/a.png" 1x'],
    ['an escaped image-set()', 'background:image\\2dset("https://x.example/a.png" 1x)'],
  ])('no outside address stays unsaid in CSS: %s', (_, declaration) => {
    const text = declaration
      .replaceAll('&', '&amp;')
      .replaceAll('\r', '&#13;')
      .replaceAll('\n', '&#10;')
    for (const drawing of [
      `<svg ${SVG}><style>.a&gt;.b{${text}}</style><rect width="1" height="1"/></svg>`,
      `<svg ${SVG}><foreignObject width="9" height="9"><p ${XHTML} style="${text.replaceAll('"', '&quot;')}">ok</p></foreignObject></svg>`,
      `<svg ${SVG}><rect width="1" height="1" mask="${text.slice(text.indexOf('background:') + 11).replaceAll('"', '&quot;')}"/></svg>`,
    ]) {
      const opened = readSvgFile(drawing, 'a.svg')
      expect(JSON.stringify(opened.warnings)).toMatch(/io\.svg\.(cssStripped|outsideStripped)/)
      expect(serializeSvgFile(opened.project)).not.toContain('x.example')
    }
  })

  it('what goes from CSS makes no new @import or address, and no string hides one', () => {
    for (const css of [
      '@import "https://x.example/a.css";.a{fill:red}',
      '@import/**/"https://x.example/a.css"',
      '@\\69mport "https://x.example/a.css";',
      '@im@import x;port "https://x.example/a.css";',
      '.a{fill:ur@import x;l(https://x.example/a.png)}',
      '.a{fill:ur}behavior:x;l(https://x.example/a.png)',
      '.a{content:"/*";fill:url(https://x.example/a.png);quotes:"*/"}',
    ]) {
      const { css: out, stripped } = sanitizeCss(css)
      expect(stripped, css).toBe(true)
      expect(out, css).not.toMatch(/@import|url\(/i)
    }
  })

  it('CSS that loads nothing from outside is untouched, escapes and embedded SVG included', () => {
    for (const css of [
      '.md\\:w-1\\/2{content:"\\201c (";fill:url( "#g" )}',
      `.a{background:url("data:image/svg+xml,%3Csvg fill='url(%23a)'/%3E")}`,
      '.a{background:url(data:font/woff2;base64,AAAA)}',
      '/* https://x.example/licence */.a{fill:red}',
    ])
      expect(sanitizeCss(css)).toEqual({ css, stripped: false })
  })

  it('markup from a project file and the markup editor get the same allowlist', () => {
    const result = sanitizeMarkup(
      `<foreignObject width="9" height="9"><iframe ${XHTML} src="/embed-frame.html#${PAYLOAD}"/><p ${XHTML}>ok</p></foreignObject>`,
    )
    expect(result.stripped).toEqual(['io.svg.scriptStripped'])
    expect(result.markup).not.toContain('iframe')
    expect(result.markup).toContain('<p xmlns="http://www.w3.org/1999/xhtml">ok</p>')
  })
})

/** `<!-->` opens a comment to XML but is a whole one to HTML, which the canvas parses with */
const SMUGGLED = `<!--><foreignObject width="2000" height="2000"><iframe ${XHTML} src="https://attacker.example/"></iframe></foreignObject>-->`

/** the elements the HTML parser builds from kept markup, as the canvas draws it */
function asCanvasDraws(markup: string): string[] {
  const host = document.createElement('div')
  host.innerHTML = `<svg ${SVG}>${markup}</svg>`
  return Array.from(host.querySelectorAll('*')).map((element) => element.localName)
}

describe('kept markup carries no comment, processing instruction or CDATA', () => {
  it('a comment in an opened file smuggles no frame onto the page', () => {
    const svg = `<svg ${SVG} width="100" height="100"><switch>${SMUGGLED}<?xml-stylesheet href="https://attacker.example/a.css"?><rect width="5" height="5"/></switch><defs><clipPath id="c">${SMUGGLED}<rect width="1" height="1"/></clipPath></defs></svg>`
    const observer = new MutationObserver(() => {})
    observer.observe(document, { childList: true, subtree: true })
    const opened = readSvgFile(svg, 'switch.svg')
    const attached = observer
      .takeRecords()
      .flatMap((record) => Array.from(record.addedNodes))
      .filter((node): node is Element => node.nodeType === 1)
      .flatMap((node) => [node, ...Array.from(node.querySelectorAll('*'))])
      .map((element) => element.localName)
    observer.disconnect()
    expect(attached).not.toContain('iframe')
    expect(JSON.stringify(opened.project)).not.toMatch(/<!--|<\?|attacker/)
    for (const node of Object.values(opened.project.nodes))
      if (node.type === 'foreign') expect(asCanvasDraws(node.markup)).not.toContain('iframe')
    expect(asCanvasDraws(opened.project.preserved?.defs ?? '')).not.toContain('iframe')
    // a comment is not a script: no warning for it
    expect(JSON.stringify(opened.warnings)).not.toContain('io.svg.scriptStripped')
  })

  it('Code mode and replaceMarkup keep no comment', () => {
    const read = drawingFromMarkup(
      `<svg ${SVG} width="100" height="100"><switch>${SMUGGLED}<rect width="5" height="5"/></switch></svg>`,
      'Code',
    )
    expect(JSON.stringify(read.project)).not.toMatch(/<!--|attacker/)
  })

  it('markup from a saved project and the markup editor keep no comment', () => {
    expect(sanitizeMarkup(`<g>${SMUGGLED}<rect width="2" height="2"/></g>`).markup).toBe(
      '<g><rect width="2" height="2"/></g>',
    )
    // CDATA stays as its text
    expect(sanitizeMarkup('<text><![CDATA[a < b]]></text>').markup).toBe('<text>a &lt; b</text>')
    const project = createDefaultProject()
    const foreign = createForeign({
      id: 'foreign',
      name: 'Foreign',
      tag: 'switch',
      markup: `<switch>${SMUGGLED}</switch>`,
    })
    const restored = deserializeProject(
      serializeProject({
        ...project,
        nodes: { ...project.nodes, [foreign.id]: foreign },
        rootIds: [...project.rootIds, foreign.id],
        preserved: { rootAttributes: {}, head: [], defs: `<g>${SMUGGLED}</g>` },
      }),
    ).project
    const loaded = restored.nodes.foreign
    expect(loaded.type === 'foreign' && asCanvasDraws(loaded.markup)).not.toContain('iframe')
    expect(asCanvasDraws(restored.preserved?.defs ?? '')).not.toContain('iframe')
  })
})

/** the animation an SVG carries: SMIL elements, @keyframes and animation properties */
function animationOf(svg: string) {
  return {
    smil: (svg.match(/<(animate|animateTransform|animateMotion|set|mpath)\b/g) ?? []).length,
    keyframes: (svg.match(/@keyframes\b/g) ?? []).length,
    properties: (svg.match(/animation(-name)?\s*:/g) ?? []).length,
  }
}

const animated = (svg: string) => {
  const a = animationOf(svg)
  return a.smil + a.keyframes + a.properties > 0
}

describe('every animation the editor writes or reads still plays after import', () => {
  const samples = readdirSync(join(ROOT, 'apps/svg/samples/files'))
    .filter((name) => name.endsWith('.svg'))
    .map((name) => ({
      name,
      text: readFileSync(join(ROOT, 'apps/svg/samples/files', name), 'utf8'),
    }))
  const library = readdirSync(join(ROOT, 'apps/svg/library/bundles'))
    .filter((name) => name.endsWith('.json'))
    .flatMap((bundle) =>
      Object.entries(
        (
          JSON.parse(readFileSync(join(ROOT, 'apps/svg/library/bundles', bundle), 'utf8')) as {
            assets: Record<string, string>
          }
        ).assets,
      ).map(([name, text]) => ({ name, text })),
    )
  const fixtures = readdirSync(join(ROOT, 'apps/svg/src/io/__fixtures__'))
    .filter((name) => name.endsWith('.svg'))
    .map((name) => ({
      name,
      text: readFileSync(join(ROOT, 'apps/svg/src/io/__fixtures__', name), 'utf8'),
    }))
  const files = [...samples, ...library, ...fixtures].filter((file) => animated(file.text))

  it('there are animated samples to check', () => {
    expect(files.length).toBeGreaterThan(10)
  })

  it.each(files.map((file) => [file.name, file.text] as const))(
    '%s opens with nothing stripped and saves with its animation',
    (name, text) => {
      const opened = readSvgFile(text, name)
      expect(
        opened.warnings.map((w) => (typeof w === 'string' ? w : w.key)),
        name,
      ).not.toContain('io.svg.scriptStripped')
      // opened from its own markup too (another app changed it): nothing stripped either
      const imported = importSvg(text)
      expect(
        imported.warningMessages.map((m) => m.key),
        name,
      ).not.toContain('io.svg.scriptStripped')
      const saved = serializeSvgFile(opened.project)
      const before = animationOf(text)
      const after = animationOf(saved)
      expect(after.smil, name).toBeGreaterThanOrEqual(before.smil)
      expect(after.keyframes, name).toBeGreaterThanOrEqual(Math.min(1, before.keyframes))
    },
  )
})

/** The `animation` each element of a saved SVG gets from CSS: its style or a matching rule. */
function animationBindings(svg: string): Record<string, string> {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const css = [...doc.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n')
  // the rules outside @keyframes blocks
  const rules = [
    ...css
      .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
      .matchAll(/([^{}]+)\{([^{}]*)\}/g),
  ].map(([, selector, body]) => ({ selector: selector!.trim(), body: body! }))
  const declared = (body: string) => /(?:^|;)\s*animation(?:-name)?\s*:\s*([^;]+)/.exec(body)?.[1]
  const out: Record<string, string> = {}
  for (const element of doc.querySelectorAll('[id]')) {
    const inline = declared(element.getAttribute('style') ?? '')
    const ruled = rules.find((rule) => element.matches(rule.selector) && declared(rule.body))
    const value = inline ?? (ruled && declared(ruled.body))
    if (value) out[element.id] = value.trim()
  }
  return out
}

describe('an SVG animated by its own CSS saves with its animation', () => {
  // `animation` is no presentation attribute (browsers ignore it there), so a consumed rule
  // keeps its animation as a rule of the kept stylesheet, and an inline one stays in `style`
  it('every element keeps its CSS animation binding after open and save', () => {
    const svg =
      `<svg ${SVG} width="200" height="100"><style>` +
      `@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }` +
      `@keyframes blink { 0% { opacity: 1 } 50% { opacity: 0 } 100% { opacity: 1 } }` +
      `#a { animation: spin 2s linear infinite }` +
      `.b { animation: blink 1s ease-in-out infinite }</style>` +
      `<rect id="a" width="40" height="40"/>` +
      `<circle class="b" id="c1" cx="100" cy="50" r="10"/><circle class="b" id="c2" cx="150" cy="50" r="10"/>` +
      `<path id="p" d="M0 0 L10 10" style="animation: blink 3s 0.5s infinite"/></svg>`
    expect(animationBindings(svg)).toEqual({
      a: 'spin 2s linear infinite',
      c1: 'blink 1s ease-in-out infinite',
      c2: 'blink 1s ease-in-out infinite',
      p: 'blink 3s 0.5s infinite',
    })
    const saved = serializeSvgFile(readSvgFile(svg, 'spinner.svg').project)
    expect(animationOf(saved).keyframes).toBeGreaterThanOrEqual(2)
    expect(animationBindings(saved)).toEqual(animationBindings(svg))
  })

  it("a rule's animation stays in the stylesheet, so later rules and inline style still win", () => {
    const svg =
      `<svg ${SVG} width="100" height="100"><style>` +
      `@keyframes spin { to { transform: rotate(360deg) } }` +
      `.x { fill: #ff0000; animation: spin 2s infinite }` +
      `@media (prefers-reduced-motion: reduce) { .x { animation: none } }</style>` +
      `<rect class="x" id="r1" width="40" height="40"/>` +
      `<rect class="x" id="r2" x="50" width="40" height="40" style="animation-name: none"/></svg>`
    const saved = serializeSvgFile(readSvgFile(svg, 'calm.svg').project)
    const doc = new DOMParser().parseFromString(saved, 'image/svg+xml')
    const css = [...doc.querySelectorAll('style')].map((style) => style.textContent).join('\n')
    expect(css.indexOf('.x { animation: spin 2s infinite }')).toBeGreaterThanOrEqual(0)
    expect(css.indexOf('.x { animation: spin 2s infinite }')).toBeLessThan(css.indexOf('@media'))
    const style = (id: string) => doc.getElementById(id)?.getAttribute('style') ?? ''
    expect(style('r1')).not.toContain('animation')
    expect(style('r2')).toMatch(/animation-name:\s*none/)
    expect(doc.getElementById('r1')?.getAttribute('class')).toBe('x')
  })

  /** the saved file's kept stylesheet and the element of `id`'s style attribute */
  const savedCss = (svg: string) => {
    const saved = serializeSvgFile(readSvgFile(svg, 'drawing.svg').project)
    const doc = new DOMParser().parseFromString(saved, 'image/svg+xml')
    return {
      saved,
      css: [...doc.querySelectorAll('style')].map((style) => style.textContent).join('\n'),
      style: (id: string) => doc.getElementById(id)?.getAttribute('style') ?? '',
    }
  }

  it('a prefixed animation stays in the stylesheet before its reduced-motion override', () => {
    const { css, style } = savedCss(
      `<svg ${SVG} width="100" height="100"><style>` +
        `@-webkit-keyframes spin { to { transform: rotate(360deg) } }` +
        `.x { -webkit-animation: spin 2s infinite }` +
        `@media (prefers-reduced-motion: reduce) { .x { -webkit-animation: none } }</style>` +
        `<rect class="x" id="r" width="40" height="40"/></svg>`,
    )
    const rule = css.indexOf('.x { -webkit-animation: spin 2s infinite }')
    expect(rule).toBeGreaterThanOrEqual(0)
    expect(rule).toBeLessThan(css.indexOf('@media'))
    expect(style('r')).not.toContain('animation')
  })

  it('a kept rule that repeats a property keeps the order of its declarations', () => {
    const { css } = savedCss(
      `<svg ${SVG} width="100" height="100"><style>` +
        `@keyframes a { to { opacity: 0 } } @keyframes b { to { opacity: 0.5 } }` +
        `.x { animation-name: a; animation: a 2s infinite; animation-name: b }</style>` +
        `<rect class="x" id="r" width="40" height="40"/></svg>`,
    )
    expect(css).toContain('.x { animation-name: a; animation: a 2s infinite; animation-name: b }')
  })

  it('a kept ellipse rule still matches an ellipse with equal radii', () => {
    const svg = (sheet: string) =>
      `<svg ${SVG} width="100" height="100"><style>` +
      `@keyframes spin { to { transform: rotate(360deg) } }${sheet}</style>` +
      `<ellipse id="e" cx="50" cy="50" rx="20" ry="20"/></svg>`
    const tag = (sheet: string) => {
      const saved = serializeSvgFile(readSvgFile(svg(sheet), 'drawing.svg').project)
      return new DOMParser().parseFromString(saved, 'image/svg+xml').getElementById('e')?.localName
    }
    expect(tag('ellipse { -webkit-animation: spin 2s infinite }')).toBe('ellipse')
    expect(tag('g > ellipse:hover { animation: spin 2s }')).toBe('ellipse')
    expect(tag('<![CDATA[ellipse { animation: spin 2s }]]>')).toBe('ellipse')
    expect(tag('.e { animation: spin 2s }')).toBe('circle')
    expect(tag('circle, ellipse { animation: spin 2s }')).toBe('circle')
    expect(tag('.e { offset-path: ellipse(10px 10px) }')).toBe('circle')
  })

  it('an inline !important declaration still wins over a kept !important rule', () => {
    const { style } = savedCss(
      `<svg ${SVG} width="100" height="100"><style>` +
        `@-webkit-keyframes spin { to { transform: rotate(360deg) } }` +
        `.x { -webkit-animation: spin 2s infinite !important }</style>` +
        `<rect class="x" id="r" style="-webkit-animation: none !important" width="40" height="40"/></svg>`,
    )
    expect(style('r')).toMatch(/-webkit-animation:\s*none\s*!important/)
  })

  it('a property repeated in a rule keeps its last place after a shorthand', () => {
    const { css } = savedCss(
      `<svg ${SVG} width="100" height="100"><style>` +
        `@keyframes a { to { opacity: 0 } } @keyframes b { to { opacity: 1 } }` +
        `.x { animation-name: a; animation: b 2s infinite; animation-name: a }</style>` +
        `<rect class="x" id="r" width="40" height="40"/></svg>`,
    )
    expect(css).toContain('.x { animation-name: a; animation: b 2s infinite; animation-name: a }')
  })

  it('a spinner keeps transform-box and transform-origin with its animation', () => {
    const { css, style } = savedCss(
      `<svg ${SVG} width="100" height="100"><style>` +
        `@keyframes spin { to { transform: rotate(360deg) } }` +
        `.s { transform-box: fill-box; transform-origin: center; animation: spin 1s linear infinite }` +
        `</style><rect class="s" id="s" x="40" y="40" width="20" height="20"/></svg>`,
    )
    expect(css).toContain(
      '.s { transform-box: fill-box; transform-origin: center; animation: spin 1s linear infinite }',
    )
    expect(style('s')).toBe('')
  })

  it("a rule's declarations kept as CSS are sanitised like the rest of the stylesheet", () => {
    const { saved } = savedCss(
      `<svg ${SVG} width="100" height="100"><style>` +
        `@keyframes a { to { opacity: 0 } }` +
        `.x { animation: a 1s; background-image: url(https://example.com/x.png); fill: url(https://example.com/p) }` +
        `</style><rect class="x" id="r" width="40" height="40"/></svg>`,
    )
    expect(saved).not.toContain('example.com')
    expect(saved).toContain('animation: a 1s')
  })

  it('open, save, open and save again writes the same file', () => {
    const svg =
      `<svg ${SVG} width="100" height="100"><style>` +
      `@keyframes spin { to { transform: rotate(360deg) } }` +
      `#a { fill: #336699; transform-origin: center; animation: spin 2s infinite }` +
      `@media (prefers-reduced-motion: reduce) { #a { animation: none } }</style>` +
      `<rect id="a" width="40" height="40"/><circle id="c" cx="70" cy="70" r="9" style="animation: spin 3s"/></svg>`
    const once = serializeSvgFile(readSvgFile(svg, 'twice.svg').project)
    expect(serializeSvgFile(readSvgFile(once, 'twice.svg').project)).toBe(once)
  })
})

describe('the copy measured on import carries no kept metadata', () => {
  it('an import with RDF metadata and a switch attaches no metadata or foreign element to the page', () => {
    const svg =
      `<svg ${SVG} xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/" width="100" height="100">` +
      `<metadata><rdf:RDF><cc:Work rdf:about=""><dc:title>Drawing</dc:title><dc:format>image/svg+xml</dc:format></cc:Work>` +
      `<cc:License rdf:about="https://example.org/l"><cc:permits rdf:resource="https://example.org/p"/></cc:License></rdf:RDF></metadata>` +
      `<switch><foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/" width="1" height="1"><i:pgf>data</i:pgf></foreignObject>` +
      `<g><metadata><rdf:RDF><rdf:Description rdf:about="#x"/></rdf:RDF></metadata><text x="10" y="20">Fallback</text></g></switch></svg>`
    const observer = new MutationObserver(() => {})
    observer.observe(document, { childList: true, subtree: true })
    const opened = readSvgFile(svg, 'switch.svg')
    const records = observer.takeRecords()
    observer.disconnect()
    const attached = records
      .flatMap((record) => Array.from(record.addedNodes))
      .filter((node): node is Element => node.nodeType === 1)
      .flatMap((node) => [node, ...Array.from(node.querySelectorAll('*'))])
    // the measurer ran (it attaches its copy), yet nothing of the metadata came with it
    expect(attached.length).toBeGreaterThan(0)
    for (const element of attached) {
      expect(element.localName).not.toBe('metadata')
      expect(element.prefix, element.localName).toBeNull()
      // HTML only as a foreign label's (inside a <foreignObject>)
      if (element.namespaceURI !== 'http://www.w3.org/2000/svg') {
        expect(element.namespaceURI, element.localName).toBe('http://www.w3.org/1999/xhtml')
        let label = element.parentElement
        while (label && label.localName !== 'foreignObject') label = label.parentElement
        expect(label, element.localName).not.toBeNull()
      }
    }
    expect(attached.map((element) => element.localName)).not.toContain('pgf')
    expect(attached.map((element) => element.localName)).not.toContain('RDF')
    // the file still keeps that markup
    const saved = serializeSvgFile(opened.project)
    expect(saved).toContain('cc:License')
    expect(saved).toContain('i:pgf')
  })
})
