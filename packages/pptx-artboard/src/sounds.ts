// SPDX-License-Identifier: Apache-2.0
/**
 * Transition and effect sounds as PowerPoint writes them (docs/spec/sound-effects.md,
 * PowerPoint): a transition's `p:sndAc/p:stSnd/p:snd`, an effect's `p:subTnLst` audio node
 * with a `p:sndTgt`, each naming an embedded WAV by relationship. Written after the engine
 * has written the transition and the timing; read beside the engine's own reading.
 */
import { sfxFromWav, sfxInfo, sfxWav } from '@gladoffice/music-core/sfx'
import {
  escapeXmlAttr,
  readSlideTransitionSoundXml,
  type OpenedPptx,
  type Slide,
} from '@gladoffice/pptx-engine'
import type { EffectSound } from '@gladoffice/artboard/model'
import { partPath } from '@gladoffice/platform/part-path'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'

const AUDIO_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** a sound's file name and bytes as they go into the package */
function soundFile(sound: EffectSound): { name: string; bytes: Uint8Array } {
  if (typeof sound === 'string') {
    // a built-in sound under PowerPoint's own name for it; its recipe is loaded (`readySounds`)
    return { name: sfxInfo(sound).file, bytes: sfxWav(sound) }
  }
  return { name: sound.name, bytes: fromBase64(sound.src.slice(sound.src.indexOf(',') + 1)) }
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i])

/** the slide's relationships part */
const relsOf = (slidePath: string) => {
  const at = slidePath.lastIndexOf('/')
  return `${slidePath.slice(0, at)}/_rels/${slidePath.slice(at + 1)}.rels`
}

/**
 * The relationship id of `bytes` as an audio part of the slide: a media part with the same
 * bytes is reused (and an audio relationship to it), else `ppt/media/soundN.wav` is added
 * with the wav content type.
 */
function embedSound(opened: OpenedPptx, slide: Slide, bytes: Uint8Array): string {
  const { archive } = opened
  let part: string | null = null
  let top = 0
  for (const [path, data] of archive.entries) {
    const m = /^ppt\/media\/[a-zA-Z]+(\d+)\./.exec(path)
    if (m) top = Math.max(top, Number(m[1]))
    if (!part && path.startsWith('ppt/media/') && sameBytes(data, bytes)) part = path
  }
  if (!part) {
    part = `ppt/media/sound${top + 1}.wav`
    archive.entries.set(part, bytes)
    const types = archive.readText('[Content_Types].xml')
    if (types && !/<Default\b[^>]*\bExtension\s*=\s*["']wav["']/i.test(types))
      archive.entries.set(
        '[Content_Types].xml',
        new TextEncoder().encode(
          types.replace(
            '</Types>',
            () => '<Default Extension="wav" ContentType="audio/wav"/></Types>',
          ),
        ),
      )
  }
  for (const rel of archive.readRels(slide.path).values())
    if (rel.type === AUDIO_REL && partPath(slide.path, rel.target) === part) return rel.id
  const relsPath = relsOf(slide.path)
  const xml =
    archive.readText(relsPath) ??
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
  let max = 0
  for (const m of xml.matchAll(/\bId="rId(\d+)"/g)) max = Math.max(max, Number(m[1]))
  const id = `rId${max + 1}`
  const target = `../media/${part.split('/').pop()}`
  archive.entries.set(
    relsPath,
    new TextEncoder().encode(
      xml.replace(
        '</Relationships>',
        () => `<Relationship Id="${id}" Type="${AUDIO_REL}" Target="${target}"/></Relationships>`,
      ),
    ),
  )
  slide.structureDirty = true
  return id
}

// ── the transition ─────────────────────────────────────────────────────

const TRANSITION = /<p:transition\b[^>]*?(?:\/>|>[\s\S]*?<\/p:transition>)/g

/** where a new `<p:transition>` goes: after the colour map override, else after the cSld */
function transitionAt(body: string): number {
  const clrMap = /<p:clrMapOvr\b[^>]*\/>|<p:clrMapOvr\b[^>]*>[\s\S]*?<\/p:clrMapOvr>/.exec(body)
  if (clrMap) return clrMap.index + clrMap[0].length
  const end = body.indexOf('</p:cSld>')
  return end >= 0 ? end + '</p:cSld>'.length : -1
}

/**
 * The page's transition sound into the slide's `<p:transition>` (each one, in an
 * AlternateContent's Choice and Fallback alike), replacing any sound it had; a slide
 * without a transition gets one holding only the sound. None removes the sound.
 */
export function writeTransitionSound(
  opened: OpenedPptx,
  slide: Slide,
  sound: EffectSound | undefined,
): void {
  let body = slide.bodySuffix.replace(/<p:sndAc\b[^>]*>[\s\S]*?<\/p:sndAc>|<p:sndAc\b[^>]*\/>/g, '')
  if (sound !== undefined) {
    const { name, bytes } = soundFile(sound)
    const previous = readSlideTransitionSoundXml(slide.bodySuffix)
    const rel = previous.kind === 'file' && opened.archive.readRels(slide.path).get(previous.rId)
    const path = rel && rel.target && partPath(slide.path, rel.target)
    const part = path && opened.archive.entries.get(path)
    const id = rel && part && sameBytes(part, bytes) ? rel.id : embedSound(opened, slide, bytes)
    const loop = previous.kind === 'file' && previous.rId === id && previous.loop ? ' loop="1"' : ''
    const action = `<p:sndAc><p:stSnd${loop}><p:snd xmlns:r="${R_NS}" r:embed="${id}" name="${escapeXmlAttr(name)}"/></p:stSnd></p:sndAc>`
    if (TRANSITION.test(body)) {
      TRANSITION.lastIndex = 0
      body = body.replace(TRANSITION, (t) => {
        if (t.endsWith('/>')) return `${t.slice(0, -2)}>${action}</p:transition>`
        // after the effect, before the transition's own extLst
        const ext = t.lastIndexOf('<p:extLst')
        const at = ext >= 0 ? ext : t.length - '</p:transition>'.length
        return t.slice(0, at) + action + t.slice(at)
      })
    } else {
      const at = transitionAt(body)
      if (at >= 0)
        body = `${body.slice(0, at)}<p:transition>${action}</p:transition>${body.slice(at)}`
    }
  }
  TRANSITION.lastIndex = 0
  if (body !== slide.bodySuffix) {
    slide.bodySuffix = body
    slide.structureDirty = true
  }
}

/** a sound relationship's bytes as the document keeps them: GladOffice's id, else the file */
function soundFromPart(
  opened: OpenedPptx,
  slide: Slide,
  id: string,
  name: string,
): EffectSound | null {
  const rel = opened.archive.readRels(slide.path).get(id)
  const path = rel && rel.targetMode !== 'External' ? partPath(slide.path, rel.target) : null
  const bytes = path ? opened.archive.entries.get(path) : undefined
  if (!bytes) return null
  const ours = sfxFromWav(bytes)
  if (ours) return ours
  const ext = (path!.split('.').pop() ?? 'wav').toLowerCase()
  const type = { wav: 'wav', mp3: 'mpeg', m4a: 'mp4', ogg: 'ogg' }[ext] ?? 'wav'
  return {
    name: name || path!.split('/').pop()!,
    src: `data:audio/${type};base64,${toBase64(bytes)}`,
  }
}

const attr = (tag: string, name: string) =>
  new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]
const embedOf = (tag: string) => /\b[\w]+:embed\s*=\s*["']([^"']*)["']/.exec(tag)?.[1]

/** the slide's transition sound: the first `<p:snd>` of its transition */
export function readTransitionSound(opened: OpenedPptx, slide: Slide): EffectSound | undefined {
  const t = /<p:transition\b[\s\S]*?<\/p:transition>/.exec(slide.bodySuffix)?.[0]
  const snd = t && /<p:stSnd\b[^>]*>\s*(<p:snd\b[^>]*>)/.exec(t)?.[1]
  const id = snd && embedOf(snd)
  if (!snd || !id) return undefined
  return soundFromPart(opened, slide, id, unescape(attr(snd, 'name') ?? '')) ?? undefined
}

const unescape = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

// ── effects ────────────────────────────────────────────────────────────

const EFFECT = /<p:cTn\b[^>]*\bpresetClass=["'][^"']*["'][^>]*>/g

/** the end (the `</p:cTn>`) of the cTn whose open tag ends at `from` */
function cTnEnd(xml: string, from: number): number {
  const re = /<p:cTn\b[^>]*?(\/?)>|<\/p:cTn>/g
  re.lastIndex = from
  let depth = 1
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[0] === '</p:cTn>') {
      if (--depth === 0) return m.index
    } else if (m[1] !== '/') depth++
  }
  return xml.length
}

/** the main sequence's span in the slide body, or null */
function mainSequence(body: string): { start: number; end: number } | null {
  const at = body.search(/<p:cTn\b[^>]*\bnodeType=["']mainSeq["']/)
  if (at < 0) return null
  const open = body.indexOf('>', at) + 1
  return { start: at, end: cTnEnd(body, open) }
}

/** each main-sequence effect's cTn: its open tag's span and its body's end, in order */
function effects(body: string): { start: number; open: number; end: number; tag: string }[] {
  const seq = mainSequence(body)
  if (!seq) return []
  const out: { start: number; open: number; end: number; tag: string }[] = []
  EFFECT.lastIndex = seq.start
  for (let m = EFFECT.exec(body); m && m.index < seq.end; m = EFFECT.exec(body)) {
    const open = m.index + m[0].length
    const end = cTnEnd(body, open)
    out.push({ start: m.index, open, end, tag: m[0] })
    EFFECT.lastIndex = end
  }
  EFFECT.lastIndex = 0
  return out
}

/**
 * When each main-sequence effect with a shape starts, in ms from its click (the engine's reading
 * order). PowerPoint puts the effects that come after others in a time node that starts when those
 * end, so an effect's own delay is only a part of it.
 */
export function effectStarts(body: string): number[] {
  const seq = mainSequence(body)
  if (!seq) return []
  const of = new Map(effects(body).map((e) => [e.start, e]))
  const out: number[] = []
  const nodes: number[] = []
  const tags =
    /<p:cTn\b[^>]*?(\/?)>(?:\s*<p:stCondLst>\s*<p:cond\b[^>]*?\sdelay="(\d+)")?|<\/p:cTn>/g
  tags.lastIndex = seq.start
  for (let m = tags.exec(body); m && m.index < seq.end; m = tags.exec(body)) {
    if (m[0] === '</p:cTn>') nodes.pop()
    else if (m[1] !== '/') nodes.push((nodes.at(-1) ?? 0) + Number(m[2] ?? 0))
    const effect = of.get(m.index)
    if (effect && /<p:spTgt\s[^>]*\bspid="\d+"/.test(body.slice(effect.open, effect.end)))
      out.push(nodes.at(-1)!)
  }
  return out
}

const SOUND_NODE =
  /<p:subTnLst\b[^>]*>(?:(?!<\/p:subTnLst>)[\s\S])*?<p:sndTgt\b[\s\S]*?<\/p:subTnLst>/g

/**
 * The effects' sounds into the slide's main sequence, by effect index (the order the
 * engine wrote them in): every sound node an effect had is removed first, then each sound
 * is a `p:subTnLst` audio node at the end of its effect's cTn, starting with it.
 */
export function writeEffectSounds(
  opened: OpenedPptx,
  slide: Slide,
  sounds: (EffectSound | undefined)[],
): void {
  const seq = mainSequence(slide.bodySuffix)
  if (!seq) return
  const inner = slide.bodySuffix.slice(seq.start, seq.end).replace(SOUND_NODE, '')
  let body = slide.bodySuffix.slice(0, seq.start) + inner + slide.bodySuffix.slice(seq.end)
  const list = effects(body)
  let next = 0
  for (const m of body.matchAll(/<p:cTn\b[^>]*\bid=["'](\d+)["']/g))
    next = Math.max(next, Number(m[1]))
  const nodes: { at: number; xml: string }[] = []
  list.forEach((effect, i) => {
    const sound = sounds[i]
    const own = attr(effect.tag, 'id')
    if (sound === undefined || !own) return
    const { name, bytes } = soundFile(sound)
    const id = embedSound(opened, slide, bytes)
    nodes.push({
      at: effect.end,
      xml:
        '<p:subTnLst><p:audio><p:cMediaNode showWhenStopped="0">' +
        `<p:cTn id="${++next}" display="0" masterRel="sameClick">` +
        `<p:stCondLst><p:cond evt="begin" delay="0"><p:tn val="${own}"/></p:cond></p:stCondLst>` +
        '<p:endCondLst><p:cond evt="onStopAudio" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>' +
        `</p:cTn><p:tgtEl><p:sndTgt xmlns:r="${R_NS}" r:embed="${id}" name="${escapeXmlAttr(name)}"/></p:tgtEl>` +
        '</p:cMediaNode></p:audio></p:subTnLst>',
    })
  })
  for (const n of nodes.reverse()) body = body.slice(0, n.at) + n.xml + body.slice(n.at)
  if (body !== slide.bodySuffix) {
    slide.bodySuffix = body
    slide.structureDirty = true
  }
}

/** each main-sequence effect's sound, by effect index (the engine's reading order) */
export function readEffectSounds(
  opened: OpenedPptx,
  slide: Slide,
  body = slide.bodySuffix,
): (EffectSound | undefined)[] {
  return effects(body).map((e) => {
    const tgt = /<p:sndTgt\b[^>]*>/.exec(body.slice(e.open, e.end))?.[0]
    const id = tgt && embedOf(tgt)
    if (!tgt || !id) return undefined
    return soundFromPart(opened, slide, id, unescape(attr(tgt, 'name') ?? '')) ?? undefined
  })
}
