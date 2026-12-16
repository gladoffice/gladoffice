// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Embeds (docs/spec/editors.md, Embeds).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { gladSchema } from '../export/glad-schema'
import { pageToSvg } from '../export/svg'
import { renderPageMarkup } from '../export/html/render'
import { presentedExport } from '../export/html/present'
import { applyDesignOpsInPlace } from '../agent/design-ops'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import { editor } from '../store/editorStore.svelte'
import type { EmbedElement } from '../types'
import {
  createEmbed,
  embedOf,
  embedExportHtml,
  embedSize,
  isEmbedError,
  parseEmbedCode,
  type ParsedEmbed,
} from './embed'
import { embedLiveContext, embedUi } from './preview.svelte'
import { contentUrl } from '@gladoffice/ui/content-frame'

const YOUTUBE =
  '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&amp;start=3" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>'
const TWEET =
  '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">Hello</p>&mdash; Someone (@someone) <a href="https://twitter.com/someone/status/1?ref_src=twsrc%5Etfw">May 1, 2026</a></blockquote> <script async src="https://platform.twitter.com/widgets.js" charset="utf-8"></script>'

const ok = (text: string): ParsedEmbed => {
  const parsed = parseEmbedCode(text)
  if (isEmbedError(parsed)) throw new Error(`refused: ${parsed.error}`)
  return parsed
}
const errorOf = (text: string) => {
  const parsed = parseEmbedCode(text)
  return isEmbedError(parsed) ? parsed.error : null
}

describe('parseEmbedCode', () => {
  it('keeps only the iframe of an embed code', () => {
    const p = ok(`<div class="wrap"><p>Watch</p>${YOUTUBE}<p>more</p></div>`)
    expect(p.kind).toBe('iframe')
    expect(p.src).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&start=3')
    expect(p.host).toBe('youtube.com')
    expect(p.title).toBe('YouTube video player')
    expect(p.aspect).toBeCloseTo(560 / 315)
    expect(p.allowFullscreen).toBe(true)
    expect(p.allow).toContain('encrypted-media')
    expect(p.code).toBe(
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&amp;start=3" width="560" height="315" title="YouTube video player" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>',
    )
    // a map's iframe: scheme-relative and no title
    const map = ok(
      '<iframe src="//www.google.com/maps/embed?pb=!1m18" width="600" height="450" style="border:0;" loading="lazy"></iframe>',
    )
    expect(map.src).toBe('https://www.google.com/maps/embed?pb=!1m18')
    expect(map.code).not.toContain('style')
    // Spotify: a width in percent, a height in pixels
    const spotify = ok(
      '<iframe style="border-radius:12px" src="https://open.spotify.com/embed/track/1" width="100%" height="352" frameBorder="0" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>',
    )
    expect(spotify.aspect).toBeUndefined()
    expect(embedSize(spotify, 1920)).toEqual({ width: 960, height: 352 })
  })

  it('strips scripts from iframe code', () => {
    const p = ok(
      `<script>alert(1)</script>${YOUTUBE.replace('<iframe', '<iframe onload="alert(2)" srcdoc="<script>x</script>" sandbox=""')}<script src="https://evil.example/x.js"></script>`,
    )
    expect(p.kind).toBe('iframe')
    expect(p.code).not.toMatch(/script|onload|srcdoc|sandbox|alert/i)
    // an attribute value cannot break out of the rebuilt tag
    const sneaky = ok(
      '<iframe src="https://example.com/a&quot;onload=&quot;x" title="a&quot; onload=&quot;x"></iframe>',
    )
    expect(sneaky.code).not.toMatch(/"\s*onload=/)
    expect(sneaky.code).toContain('title="a&quot; onload=&quot;x"')
  })

  it('keeps a script snippet whole', () => {
    const p = ok(TWEET)
    expect(p.kind).toBe('snippet')
    expect(p.code).toBe(TWEET)
    expect(p.host).toBe('platform.twitter.com')
    expect(p.url).toBe('https://twitter.com/someone/status/1?ref_src=twsrc%5Etfw')
    const gist = ok('<script src="https://gist.github.com/someone/abc.js"></script>')
    expect(gist).toMatchObject({ kind: 'snippet', host: 'gist.github.com' })
  })

  it("a snippet's scheme-relative script loads over https", () => {
    const post =
      '<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/x/"></blockquote>\n' +
      '<script async src="//www.instagram.com/embed.js"></script>'
    const p = ok(post)
    expect(p.code).toBe(post.replace('src="//', 'src="https://'))
    expect(p.host).toBe('instagram.com')
    // the kept code reads back the same
    expect(ok(p.code).code).toBe(p.code)
    const bare = ok('<script src = \'//example.com/a.js\' data-src="//example.com/b"></script>')
    expect(bare.code).toBe(
      '<script src = \'https://example.com/a.js\' data-src="//example.com/b"></script>',
    )
    // a value that reads like an attribute is not one
    expect(ok('<script data-x=" src=//a.com/x" src=//b.com/y.js></script>').code).toBe(
      '<script data-x=" src=//a.com/x" src=https://b.com/y.js></script>',
    )
  })

  it('refuses http and plain addresses', () => {
    expect(errorOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('url')
    expect(errorOf('youtu.be/dQw4w9WgXcQ')).toBe('url')
    expect(errorOf('<iframe src="http://example.com/player"></iframe>')).toBe('insecure')
    expect(errorOf('<iframe src="javascript:alert(1)"></iframe>')).toBe('insecure')
    expect(errorOf('<iframe></iframe>')).toBe('insecure')
    expect(
      errorOf('<blockquote>hi</blockquote><script src="http://x.example/a.js"></script>'),
    ).toBe('insecure')
    expect(errorOf('<div>hello</div>')).toBe('unknown')
    expect(errorOf('<!-- <iframe src="https://a.example/"></iframe> -->')).toBe('unknown')
    expect(errorOf('   ')).toBe('empty')
    expect(errorOf(`<script>${'x'.repeat(20_001)}</script>`)).toBe('too-long')
  })

  it("refuses an iframe of the app's own pages", () => {
    // docs/spec/architecture.md, Outside content: the embed sandbox keeps the frame's own
    // origin, so the app's embed frame there would share the editor's storage
    const payload = encodeURIComponent('<script>parent.document.title = 1</script>')
    for (const src of [
      `https://gladoffice.com/embed-frame.html#${payload}`,
      'https://app.gladoffice.com/',
      '//GladOffice.com/editor.html',
    ])
      expect(errorOf(`<iframe src="${src}"></iframe>`), src).toBe('unknown')
    // a self-hosted copy: the origin the app runs on
    vi.stubGlobal('location', { origin: 'https://office.example' })
    try {
      expect(
        errorOf(`<iframe src="https://office.example/embed-frame.html#${payload}"></iframe>`),
      ).toBe('unknown')
      expect(ok('<iframe src="https://player.example/v/1"></iframe>').kind).toBe('iframe')
    } finally {
      vi.unstubAllGlobals()
    }
    // a file or an op carrying one is refused again on the canvas
    expect(
      embedOf({ code: `<iframe src="https://gladoffice.com/embed-frame.html"></iframe>` }),
    ).toBeNull()
  })
})

describe('embeds in files and exports', () => {
  const docWith = (el: EmbedElement) => {
    const doc = createDocument({ width: 1280, height: 720 })
    doc.pages[0]!.elements = [el]
    return doc
  }
  const video = () => createEmbed(ok(YOUTUBE), { x: 10, y: 20, width: 640, height: 360 })

  it('the file reader rebuilds an embed from its code', () => {
    const doc = docWith(video())
    const raw = JSON.parse(serializeDoc(doc))
    const el = raw.pages[0].elements[0]
    // a hand-written file: wrong fields, and a code with a script around the iframe
    el.code = `<script>alert(1)</script>${YOUTUBE}`
    el.src = 'https://evil.example/'
    el.host = 'evil.example'
    const back = parseGladOfficeFile(JSON.stringify(raw)).pages[0]!.elements[0] as EmbedElement
    expect(back).toMatchObject({
      type: 'embed',
      kind: 'iframe',
      host: 'youtube.com',
      src: 'https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&start=3',
    })
    expect(back.code).not.toContain('script')
    // a refused code opens as an empty placeholder
    el.code = '<iframe src="http://example.com/"></iframe>'
    const empty = parseGladOfficeFile(JSON.stringify(raw)).pages[0]!.elements[0] as EmbedElement
    expect(empty).toMatchObject({ type: 'embed', code: '', host: '' })
    expect(empty.src).toBeUndefined()
    // no kind: the file does not open, as the schema says
    delete el.kind
    expect(() => parseGladOfficeFile(JSON.stringify(raw))).toThrow()
    const schema = JSON.stringify(gladSchema())
    expect(schema).toContain('"embed"')
  })

  it('exports an iframe embed lazily in a responsive wrapper', () => {
    const html = renderPageMarkup(docWith(video()), 0, () => null)
    const box = new DOMParser().parseFromString(html, 'text/html')
    const wrapper = box.querySelector('.artboard-embed-frame')!
    expect(wrapper.getAttribute('style')).toContain('aspect-ratio:640 / 360')
    expect(wrapper.getAttribute('style')).toContain('width:100%')
    const frame = wrapper.querySelector('iframe')!
    expect(frame.getAttribute('src')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&start=3')
    expect(frame.getAttribute('loading')).toBe('lazy')
    expect(frame.getAttribute('title')).toBe('YouTube video player')
    expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin')
    expect(frame.hasAttribute('allowfullscreen')).toBe(true)
    // the placeholder is gone from the export
    expect(box.querySelector('.artboard-embed-placeholder')).toBeNull()
  })

  it('exports a snippet in a sandboxed srcdoc frame', () => {
    const el = createEmbed(ok(TWEET), { width: 550, height: 600 })
    const html = embedExportHtml(el)
    const frame = new DOMParser().parseFromString(html, 'text/html').querySelector('iframe')!
    // an opaque origin: the snippet never reaches the exported page or its site
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-popups')
    expect(frame.getAttribute('srcdoc')).toContain(TWEET)
    expect(frame.getAttribute('srcdoc')).toContain('<base target="_blank">')
    expect(frame.hasAttribute('src')).toBe(false)
  })

  it('draws the placeholder in svg and picture exports', () => {
    const svg = pageToSvg(docWith(video()), 0)
    expect(svg).toContain('artboard-embed-placeholder')
    expect(svg).toContain('youtube.com')
    expect(svg).not.toContain('<iframe')
    // the renderer PNG, JPG, PDF and video draw through: no frame, no Preview button
    const host = document.body.appendChild(document.createElement('div'))
    const page = docWith(video()).pages[0]!
    const app = mount(PageRenderer, { target: host, props: { page, width: 1280, height: 720 } })
    flushSync()
    expect(host.querySelector('.artboard-embed-placeholder')).not.toBeNull()
    expect(host.querySelector('iframe')).toBeNull()
    expect(host.querySelector('[data-embed-preview]')).toBeNull()
    void unmount(app)
    host.remove()
  })

  it('web Present shows an embed as its placeholder linked to its address', () => {
    const html = `<!doctype html><html><body><div data-el-id="e" style="width:640px;height:360px">${embedExportHtml(video())}</div></body></html>`
    const presented = presentedExport(new Map([['index.html', html]]), ['index.html'])
    const page = presented.page('index.html')!
    expect(page).not.toContain('<iframe')
    expect(page).toContain('href="https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&amp;start=3"')
    expect(page).toContain('target="_blank"')
  })
})

describe('embeds on the canvas', () => {
  afterEach(() => {
    embedUi.previewing = null
    document.body.replaceChildren()
  })

  it('an embed whose id is not a string loads nothing on open', () => {
    const el = createEmbed(ok(YOUTUBE), { x: 0, y: 0, width: 640, height: 360 })
    const doc = createDocument({ width: 1280, height: 720 })
    doc.pages[0]!.elements = [el]
    const json = JSON.parse(serializeDoc(doc))
    for (const id of [null, '']) {
      json.pages[0].elements[0].id = id
      const opened = parseGladOfficeFile(JSON.stringify(json))
      const host = document.body.appendChild(document.createElement('div'))
      const app = mount(PageRenderer, {
        target: host,
        props: { page: opened.pages[0]!, width: 1280, height: 720 },
        context: embedLiveContext('canvas'),
      })
      flushSync()
      expect(host.querySelector('iframe')).toBeNull()
      expect(host.querySelector('[data-embed-preview]')).toBeNull()
      void unmount(app)
      host.remove()
    }
  })

  it('loads nothing until Preview, then frames it sandboxed for this session', () => {
    const el = createEmbed(ok(YOUTUBE), { x: 0, y: 0, width: 640, height: 360 })
    const doc = createDocument({ width: 1280, height: 720 })
    doc.pages[0]!.elements = [el]
    editor.loadDoc(doc)
    const host = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, {
      target: host,
      props: { page: editor.doc.pages[0]!, width: 1280, height: 720 },
      context: embedLiveContext('canvas'),
    })
    flushSync()
    expect(host.querySelector('iframe')).toBeNull()
    const button = host.querySelector<HTMLButtonElement>('[data-embed-preview]')!
    expect(button).not.toBeNull()
    button.click()
    flushSync()
    const frame = host.querySelector('iframe')!
    expect(frame.getAttribute('src')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&start=3')
    expect(frame.getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin allow-popups allow-presentation',
    )
    expect(frame.referrerPolicy).toBe('strict-origin-when-cross-origin')
    // selecting something else returns to the placeholder
    editor.clearSelection()
    flushSync()
    expect(host.querySelector('iframe')).toBeNull()
    void unmount(app)
  })

  it("a script snippet loads nothing until Preview, then runs on the content origin's embed page, never this one", () => {
    const el = createEmbed(ok(TWEET), { x: 0, y: 0, width: 550, height: 400 })
    const doc = createDocument({ width: 1280, height: 720 })
    doc.pages[0]!.elements = [el]
    editor.loadDoc(doc)
    const host = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, {
      target: host,
      props: { page: editor.doc.pages[0]!, width: 1280, height: 720 },
      context: embedLiveContext('canvas'),
    })
    flushSync()
    expect(host.querySelector('iframe, script')).toBeNull()
    expect(host.innerHTML).not.toContain('widgets.js')
    host.querySelector<HTMLButtonElement>('[data-embed-preview]')!.click()
    flushSync()
    const frame = host.querySelector('iframe')!
    expect(frame.dataset.embedFrame).toBe('snippet')
    expect(frame.getAttribute('src')).toBe(contentUrl('embed'))
    expect(frame.hasAttribute('srcdoc')).toBe(false)
    expect(frame.getAttribute('sandbox')).toBe(
      'allow-scripts allow-popups allow-popups-to-escape-sandbox',
    )
    expect(host.querySelector('script')).toBeNull()
    void unmount(app)
  })

  /** the embed on a canvas in the desktop app, whose guard answers `embed_previewed` by hand */
  function onDesktopCanvas() {
    const calls: [string, unknown][] = []
    const answer = { admit: (_id: number) => {}, refuse: (_why: string) => {} }
    const desktop = {
      invoke: (command: string, args: unknown) => {
        calls.push([command, args])
        return command === 'embed_previewed'
          ? new Promise<number>((admit, refuse) => Object.assign(answer, { admit, refuse }))
          : Promise.resolve()
      },
    }
    Object.assign(globalThis, { gladofficeDesktop: desktop })
    const el = createEmbed(ok(YOUTUBE), { x: 0, y: 0, width: 640, height: 360 })
    const doc = createDocument({ width: 1280, height: 720 })
    doc.pages[0]!.elements = [el]
    editor.loadDoc(doc)
    const host = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, {
      target: host,
      props: { page: editor.doc.pages[0]!, width: 1280, height: 720 },
      context: embedLiveContext('canvas'),
    })
    flushSync()
    host.querySelector<HTMLButtonElement>('[data-embed-preview]')!.click()
    flushSync()
    const close = () => {
      void unmount(app)
      delete (globalThis as { gladofficeDesktop?: unknown }).gladofficeDesktop
    }
    return { calls, answer, host, close }
  }

  it('in the desktop app the frame waits for the guard to hear of the Preview, and its end is reported', async () => {
    const { calls, answer, host, close } = onDesktopCanvas()
    try {
      expect(calls).toEqual([
        ['embed_previewed', { frame: 'https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&start=3' }],
      ])
      expect(host.querySelector('iframe')).toBeNull()
      answer.admit(7)
      await Promise.resolve()
      expect(host.querySelector('iframe')).not.toBeNull()
      editor.clearSelection()
      flushSync()
      expect(host.querySelector('iframe')).toBeNull()
      expect(calls.at(-1)).toEqual(['embed_preview_ended', { id: 7 }])
    } finally {
      close()
    }
  })

  it('closing the editor reports the end, and a refused Preview goes back to its button', async () => {
    const closed = onDesktopCanvas()
    try {
      closed.answer.admit(8)
      await Promise.resolve()
      dispatchEvent(new PageTransitionEvent('pagehide'))
      expect(closed.calls.at(-1)).toEqual(['embed_preview_ended', { id: 8 }])
    } finally {
      closed.close()
    }
    embedUi.previewing = null
    const refused = onDesktopCanvas()
    try {
      refused.answer.refuse('Refused: a Preview follows a press.')
      await Promise.resolve()
      await Promise.resolve()
      flushSync()
      expect(refused.host.querySelector('iframe')).toBeNull()
      expect(refused.host.querySelector('[data-embed-preview]')).not.toBeNull()
    } finally {
      refused.close()
    }
  })
})

describe('addEmbed', () => {
  it('addEmbed checks the code', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    const done = applyDesignOpsInPlace(doc, [{ op: 'addEmbed', page: 0, code: YOUTUBE, id: 'v' }])
    expect('records' in done && done.records[0]).toMatchObject({ op: 'addEmbed', created: 'v' })
    const el = doc.pages[0]!.elements.find((e) => e.id === 'v') as EmbedElement
    expect(el).toMatchObject({ type: 'embed', kind: 'iframe', host: 'youtube.com' })
    expect(el.width / el.height).toBeCloseTo(560 / 315, 1)
    const refused = applyDesignOpsInPlace(doc, [
      { op: 'addEmbed', page: 0, code: 'https://www.youtube.com/watch?v=1' },
    ])
    expect('failure' in refused && JSON.stringify(refused.failure)).toContain('Share › Embed')
  })
})
