// SPDX-License-Identifier: Apache-2.0
// The HyperFrames export (docs/spec/video.md, 5, Export): a video, deck or design as one
// HTML composition HyperFrames (HeyGen) renders to video, written from the format's public
// documentation. One `index.html` with its media files (`media/…`) and fonts (`fonts/…`):
// the root composition, a clip per scene (an inline composition, so the times inside it are
// the scene's own), the elements as the HTML export draws them, an element's time as a clip
// of its own, motion as finite CSS keyframes, the sounds as `<audio>` clips. No script and
// no remote address.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { strToU8, zipSync } from 'fflate'
import { sfxWav } from '@gladoffice/music-core/sfx'
import { isSfxId } from '@gladoffice/music-core/sfx-ids'
import { forEachElement, pageHeight } from '../../utils/pages'
import type { ArtboardDocument, CanvasElement, Page } from '../../types'
import { planVideo, pageTexts, type PlannedPage, type VideoPlan } from '../video/plan'
import { decodeDataUrl, extractAssets } from '../html/assets'
import { sceneMotion, seconds, transitionCss, type ElementWindow, type Lossy } from './motion'
import { compositionSounds, mediaWindow, stepStarts } from './sounds'
import { captionClips, captionsVtt, cueClips } from './captions'
import type { LineMeasurer } from '../../keep/fit'
import { clipSettings, isVideo } from '../../video/model'

/** ms a page of a deck or design without its own time stays (the Export dialog's default) */
const PER_PAGE = 5000

const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!)

export interface LossyItem {
  id: string
  /** the element's layer name, or its type */
  name: string
  what: Lossy
}

interface Composition {
  /** the composition */
  html: string
  /** its media files by path (`media/…`) */
  media: Map<string, Uint8Array>
  /** what CSS keyframes could not carry, exported at its end state (for the notice) */
  lossy: LossyItem[]
  plan: VideoPlan
  /** the captions as WebVTT on the composition's clock (`captions.vtt`; docs/spec/video.md, 10) */
  vtt?: string
}

interface CompositionOptions {
  /**
   * the static markup of a page (the HTML export's renderer, `renderPageMarkup`) with its
   * pictures and clips at `fileFor(url)`
   */
  scene: (pageIndex: number, fileFor: (url: string) => string) => string
  /** `@font-face` rules for the fonts the export carries */
  fontCss?: string
  /** the language of the document's text */
  lang?: string
  /** ms a page without its own time stays (decks and designs) */
  perPage?: number
  /** a video's captions: a page drawn as the HTML export draws it, the measurer laying them out */
  caption?: { markup: (page: Page) => string; measurer?: LineMeasurer }
}

/** each element's nearest timed ancestor or itself, by id */
function timedOwners(page: Page, times: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>()
  const visit = (els: CanvasElement[], owner?: string) => {
    for (const el of els) {
      const own = el.id in times ? el.id : owner
      if (own) out.set(el.id, own)
      if (el.type === 'group') visit(el.children, own)
    }
  }
  visit(page.elements)
  return out
}

/** the element's layer name, or its type */
function namesOf(page: Page): Map<string, string> {
  const out = new Map<string, string>()
  forEachElement(page, (el) => out.set(el.id, el.name || el.type))
  return out
}

/** a timed element's window on its scene's clip (`clip` ms long), clamped to it */
function timeWindow(time: { start?: number; end?: number }, clip: number): ElementWindow {
  const start = Math.min(Math.max(0, time.start ?? 0), clip)
  const end = Math.min(time.end ?? clip, clip)
  return { start, duration: Math.max(0, end - start) }
}

/**
 * A scene's markup made a part of the composition: each timed element wrapped in a clip of
 * its own, each video a clip that is muted unless its sound plays, audio players taken out
 * (their sound is an `<audio>` clip of the root)
 */
function sceneMarkup(
  markup: string,
  p: PlannedPage,
  page: Page,
  clip: number,
  sceneId: string,
  video = false,
): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  const nodeOf = (id: string) =>
    Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]')).find(
      (n) => n.getAttribute('data-el-id') === id,
    )
  const times = p.timeline.times ?? {}
  let k = 0
  for (const [id, time] of Object.entries(times)) {
    const node = nodeOf(id)
    if (!node) continue
    const w = timeWindow(time, clip)
    const wrap = tpl.content.ownerDocument.createElement('div')
    wrap.id = `${sceneId}-t${++k}`
    wrap.className = 'clip'
    wrap.setAttribute('data-start', seconds(w.start))
    wrap.setAttribute('data-duration', seconds(w.duration))
    wrap.setAttribute('data-track-index', '1')
    node.replaceWith(wrap)
    wrap.append(node)
  }
  const starts = stepStarts(p.timeline, p.clicks)
  const media = new Map<string, CanvasElement>()
  forEachElement(page, (el) => media.set(el.id, el))
  let v = 0
  for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const el = media.get(node.getAttribute('data-el-id') ?? '')
    if (el?.type !== 'media') continue
    const player = node.querySelector('video,audio')
    if (!player) continue
    if (player.tagName === 'AUDIO') {
      player.remove()
      continue
    }
    player.removeAttribute('controls')
    player.removeAttribute('preload')
    player.id = `${sceneId}-v${++v}`
    const time = times[el.id]
    const played = mediaWindow(el, starts, clip, time)
    const w = played
      ? { start: played.start, duration: played.end - played.start }
      : timeWindow(time ?? {}, clip)
    player.setAttribute('data-start', seconds(w.start))
    player.setAttribute('data-duration', seconds(w.duration))
    player.setAttribute('data-track-index', '1')
    // a video's clip (docs/spec/video.md, 11): its offset, rate, volume, fades and mute
    const c = video ? clipSettings(el) : null
    player.setAttribute('data-media-start', seconds(c?.offset ?? 0))
    if (c && c.rate !== 1) player.setAttribute('data-playback-rate', String(c.rate))
    if (c && el.volume !== undefined) player.setAttribute('data-volume', String(el.volume))
    if (c?.fadeIn) player.setAttribute('data-fade-in', seconds(c.fadeIn))
    if (c?.fadeOut) player.setAttribute('data-fade-out', seconds(c.fadeOut))
    if (played && (el.volume ?? 1) > 0 && !c?.muted) player.setAttribute('data-has-audio', 'true')
    else player.setAttribute('muted', '')
  }
  return tpl.innerHTML
}

/** the composition of `doc` (DOM: the markup is parsed to wrap clips) */
export function writeComposition(doc: ArtboardDocument, opts: CompositionOptions): Composition {
  const { files: assets, fileFor: assetFor } = extractAssets(doc)
  const media = new Map<string, Uint8Array>()
  for (const [path, bytes] of assets) media.set(path.replace(/^assets\//, 'media/'), bytes)
  const fileFor = (url: string) => assetFor(url).replace(/^assets\//, 'media/')
  const plan = planVideo(doc, {
    pages: doc.pages.map((_, i) => i),
    perPage: opts.perPage ?? PER_PAGE,
  })
  const css: string[] = []
  const clips: string[] = []
  const lossy: LossyItem[] = []
  plan.pages.forEach((p, k) => {
    const page = doc.pages[p.index]!
    const sceneId = `scene-${k + 1}`
    // the scene stays under the next one's transition
    const clip = p.duration + (plan.pages[k + 1]?.transition?.duration ?? 0)
    const times = p.timeline.times ?? {}
    const owners = timedOwners(page, times)
    const motion = sceneMotion(p.timeline, {
      scope: `#${sceneId}`,
      name: `hf${k + 1}`,
      clicks: p.clicks,
      texts: pageTexts(page),
      sceneWindow: { start: 0, duration: clip },
      windowOf: (id) => {
        const owner = owners.get(id)
        return owner ? timeWindow(times[owner]!, clip) : undefined
      },
    })
    const names = namesOf(page)
    for (const [id, what] of motion.lossy)
      lossy.push({ id, name: names.get(id.split('#')[0]!) ?? id, what })
    if (motion.css) css.push(motion.css)
    if (p.transition) css.push(transitionCss(`#${sceneId}`, `hf${k + 1}-in`, p.transition))
    const height = pageHeight(doc, page)
    clips.push(
      `<div id="${sceneId}" class="clip scene" data-composition-id="${sceneId}" data-no-timeline` +
        ` data-start="${seconds(p.start)}" data-duration="${seconds(clip)}" data-track-index="0"` +
        ` data-width="${doc.width}" data-height="${height}" style="z-index:${k + 1}">` +
        sceneMarkup(opts.scene(p.index, fileFor), p, page, clip, sceneId, isVideo(doc)) +
        '</div>',
    )
  })
  // the sounds, each source stored once
  const bySrc = new Map<string, string>()
  const fileOfSound = (src: string): string | null => {
    let path = bySrc.get(src)
    if (path) return path
    if (isSfxId(src)) {
      path = `media/${src}.wav`
      media.set(path, sfxWav(src))
    } else {
      const fromAsset = fileFor(src)
      if (fromAsset !== src) path = fromAsset
      else {
        const data = decodeDataUrl(src)
        if (!data || !data.mime.startsWith('audio/')) return null
        const ext =
          /^audio\/(?:x-)?([a-z0-9]+)/i.exec(data.mime)?.[1]?.replace('mpeg', 'mp3') ?? 'bin'
        path = `media/sound-${bySrc.size + 1}.${ext}`
        media.set(path, data.bytes)
      }
    }
    bySrc.set(src, path)
    return path
  }
  const sounds = compositionSounds(doc, plan)
  sounds.forEach((s, i) => {
    const src = fileOfSound(s.src)
    if (!src) return
    const attrs = [
      `id="sound-${i + 1}"`,
      `src="${esc(src)}"`,
      `data-start="${seconds(s.start)}"`,
      ...(s.duration !== undefined ? [`data-duration="${seconds(s.duration)}"`] : []),
      `data-track-index="${s.track + 1}"`,
      ...(s.offset ? [`data-media-start="${seconds(s.offset)}"`] : []),
      ...(s.volume !== undefined ? [`data-volume="${Math.round(s.volume * 1000) / 1000}"`] : []),
      ...(s.fadeIn ? [`data-fade-in="${seconds(s.fadeIn)}"`] : []),
      ...(s.fadeOut ? [`data-fade-out="${seconds(s.fadeOut)}"`] : []),
      ...(s.loop ? ['loop'] : []),
      ...(s.rate ? [`data-playback-rate="${s.rate}"`] : []),
      `data-name="${esc(s.name)}"`,
    ]
    clips.push(`<audio ${attrs.join(' ')}></audio>`)
  })
  // the captions, one clip per cue above the scenes (docs/spec/video.md, 10)
  const cues = cueClips(doc, plan)
  if (opts.caption)
    clips.push(
      ...captionClips(doc, cues, opts.caption.markup, plan.pages.length + 1, opts.caption.measurer),
    )
  const html = `<!doctype html>
<html lang="${esc(opts.lang ?? 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${doc.width},initial-scale=1">
<meta name="generator" content="GladOffice">
<title>${esc(doc.name || 'Video')}</title>
<style>
${opts.fontCss ?? ''}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#000}
img{display:block}
#root{position:relative;width:${doc.width}px;height:${doc.height}px;overflow:hidden}
.clip{position:absolute;inset:0}
.scene{overflow:hidden;isolation:isolate}
${css.join('\n')}
</style>
</head>
<body>
<div id="root" data-composition-id="gladoffice" data-start="0" data-duration="${seconds(plan.duration)}" data-width="${doc.width}" data-height="${doc.height}" data-no-timeline>
${clips.join('\n')}
</div>
</body>
</html>
`
  const vtt = captionsVtt(cues)
  return { html, media, lossy, plan, ...(vtt ? { vtt } : {}) }
}

/** the composition and its files as a zip */
export function zipComposition(
  c: Pick<Composition, 'html' | 'media' | 'vtt'>,
  fonts = new Map<string, Uint8Array>(),
): Uint8Array {
  const entries: Record<string, Uint8Array> = { 'index.html': strToU8(c.html) }
  if (c.vtt) entries['captions.vtt'] = strToU8(c.vtt)
  for (const [path, bytes] of c.media) entries[path] = bytes
  for (const [path, bytes] of fonts) entries[path] = bytes
  return zipSync(entries, { level: 6 })
}
