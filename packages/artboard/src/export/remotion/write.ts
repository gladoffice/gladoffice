// SPDX-License-Identifier: Apache-2.0
// The Remotion project export (docs/spec/video.md, 13): a video document or a deck as a
// small, ready-to-run Remotion project the user installs and runs with Remotion themselves.
// Written from Remotion's public documentation; nothing here runs or bundles Remotion. One
// Composition, the scenes chained as Sequences (a TransitionSeries when a scene enters with
// a transition), each scene the HTML export's markup as JSX with its motion as interpolate()
// on the frame, the sounds as Html5Audio, the captions per cue, the media and fonts in public/.
import { strToU8, zipSync } from 'fflate'
import type { ArtboardDocument, CanvasElement, Page } from '../../types'
import { findElement, forEachElement } from '../../utils/pages'
import { clipSettings, isVideo } from '../../video/model'
import type { DuckPoints } from '../../video/duck'
import { extractAssets } from '../html/assets'
import { planVideo, pageTexts, type PlannedPage } from '../video/plan'
import { captionPage } from '../video/captions'
import { movingModel } from '../video/model3d'
import { cueClips } from '../hyperframes/captions'
import { compositionSounds, mediaWindow, soundFiles, stepStarts } from '../hyperframes/sounds'
import { namesOf, timedOwners, timeWindow, turnsOf } from '../hyperframes/write'
import type { Lossy } from '../hyperframes/motion'
import type { LineMeasurer } from '../../keep/fit'
import { embedCards } from '../embed-cards'
import { cssExpr, markupJsx } from './jsx'
import { letteredTexts, letterStyles, splitLetters } from './letters'
import { CLAMP, FPS, frames, sceneStyles } from './motion'
import { enterOf, noneEnter, overlapOf, type Enter } from './transitions'
import { moveOverlap, planeStyles, revealStyles, sceneDrives, worldStyles } from './fly-through'
import type { Mat } from '../video/scene'
import type { PlaneShot } from '../../fly-through/kind'

/** the versions the generated package.json pins (docs/spec/video.md, 13) */
export const REMOTION_VERSION = '4.0.543'
export const REACT_VERSION = '19.0.0'
/** the Composition's id */
const COMPOSITION = 'Video'
/** ms a scene without its own length lasts */
const PER_PAGE = 5000

export interface LeftOut {
  id: string
  /** the element's layer name, its type, or `Scene n` */
  name: string
  what: Lossy | 'transition' | 'morph' | 'flythrough' | 'flyworld' | 'model3d' | 'lightfield'
}

const WHY: Record<LeftOut['what'], string> = {
  segments: 'text played by letters, words or lines: shown whole',
  pieces: 'an effect that breaks the element into pieces: shown still',
  parts: 'motion of the parts of a drawing: shown still',
  count: 'a counting number: shown at its final value',
  other: 'an effect beyond fade, move, scale and rotate: shown still',
  transition: 'a scene transition beyond fade, move, scale and rotate: the scene cuts in',
  morph: 'a Morph transition: plays as a fade',
  flythrough: 'a fly-through: the slides cut from one to the next',
  flyworld:
    "a fly-through's world that is not one flat picture: each slide shows its still behind it, moving with the slide, not the world between them",
  model3d: 'a moving 3D model: shows its poster picture',
  lightfield: 'a light field: shows its poster picture, still',
}

interface ProjectOptions {
  /** the static markup of a page (`renderPageMarkup`) with its files at `fileFor(url)` */
  scene: (pageIndex: number, fileFor: (url: string) => string) => string
  /** `@font-face` rules naming the fonts at `fonts/…` */
  fontCss?: string
  /** the font files and their licences by path (`fonts/…`) */
  fonts?: Map<string, Uint8Array>
  /** a video's captions: a page drawn as the HTML export draws it, the measurer laying them out */
  caption?: { markup: (page: Page) => string; measurer?: LineMeasurer }
  /** font families the export does not carry (README) */
  missingFonts?: string[]
  /** a fly-through deck's kind planes (`flyThroughPlanes`): its camera moves are written */
  planes?: (t: number) => PlaneShot[]
  /**
   * a flat world (a 2D canvas fly-through): the camera, the world's matrix to the frame at
   * driver t, and each page's still of it (`media/…`) by page id; drawn as one layer under the
   * slides, not inside them
   */
  world?: { camera: (t: number) => Mat; stills: Map<string, string> }
  /** more files for public/ by path (`media/…`: a fly-through's stills) */
  media?: Map<string, Uint8Array>
}

interface Project {
  /** the project's files by path */
  files: Map<string, Uint8Array>
  leftOut: LeftOut[]
  /** the Composition's length */
  durationInFrames: number
}

const str = (s: string) => JSON.stringify(s)

/** the `remotion` imports a file's body uses */
function imports(body: string, extra: string[] = []): string {
  const names = new Set(extra)
  const uses: [string, RegExp][] = [
    ['AbsoluteFill', /<AbsoluteFill\b/],
    ['Easing', /\bEasing\./],
    ['Html5Audio', /<Html5Audio\b/],
    ['Html5Video', /<Html5Video\b/],
    ['Img', /<Img\b/],
    ['Sequence', /<Sequence\b/],
    ['interpolate', /\binterpolate\(/],
    ['staticFile', /\bstaticFile\(/],
  ]
  for (const [name, re] of uses) if (re.test(body)) names.add(name)
  return `import { ${[...names].sort().join(', ')} } from 'remotion'\n`
}

/** a volume as a JS expression: `volume` with fades over frames `from`–`to` (absolute) */
function volumeExpr(
  volume: number,
  from: number,
  to: number | undefined,
  fadeIn = 0,
  fadeOut = 0,
): string | undefined {
  const pts: [number, number][] = []
  if (fadeIn > 0) pts.push([from, 0], [from + Math.max(1, frames(fadeIn)), volume])
  if (fadeOut > 0 && to !== undefined)
    pts.push([to - Math.max(1, frames(fadeOut)), volume], [to, 0])
  const kept = pts.filter((p, i) => i === 0 || p[0] > pts[i - 1]![0])
  if (kept.length < 2) return volume === 1 ? undefined : String(volume)
  const r = (n: number) => Math.round(n * 1000) / 1000
  return `interpolate(frame, [${kept.map((p) => p[0]).join(', ')}], [${kept.map((p) => r(p[1])).join(', ')}], CLAMP)`
}

/** a music clip's gain under the voice as a JS expression; a jump takes one frame */
function duckExpr(points: DuckPoints): string {
  const at: number[] = []
  for (const [ms] of points) at.push(Math.max(frames(ms), (at.at(-1) ?? -Infinity) + 1))
  const gains = points.map(([, g]) => Math.round(g * 1000) / 1000)
  return `interpolate(frame, [${at.join(', ')}], [${gains.join(', ')}], CLAMP)`
}

/** a JSX attribute list from name → expression (undefined: left out; `true`: bare) */
const props = (p: Record<string, string | true | undefined>) =>
  Object.entries(p)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => (v === true ? k : `${k}={${v}}`))
    .join(' ')

/** a body that reads the frame */
const USES_FRAME = /\binterpolate\(frame\b/

const PRELUDE = `const CLAMP = ${CLAMP} as const\n`

/** a scene's component file */
function sceneFile(
  doc: ArtboardDocument,
  p: PlannedPage,
  n: number,
  length: number,
  markup: string,
  files: ReadonlySet<string>,
  leftOut: LeftOut[],
  enter?: Record<string, string>,
  /** zoom reveal's opacity share by element id */
  reveal?: Map<string, string>,
): string {
  const page = doc.pages[p.index]!
  const times = p.timeline.times ?? {}
  const owners = timedOwners(page, times)
  const clipMs = (length * 1000) / FPS
  const windowFrames = (id: string) => {
    const w = timeWindow(times[id]!, clipMs)
    return { from: frames(w.start), to: frames(w.start + w.duration) }
  }
  const lettered = letteredTexts(p.timeline)
  const motion = sceneStyles(p.timeline, {
    length,
    lettered,
    clicks: p.clicks,
    texts: pageTexts(page),
    turns: turnsOf(page),
    windowOf: (id) => {
      const owner = owners.get(id)
      return owner ? windowFrames(owner) : undefined
    },
  })
  const letters = letterStyles(motion.letters)
  for (const key of lettered.keys()) if (!motion.letters.has(key)) lettered.delete(key)
  const names = namesOf(page)
  for (const [id, what] of motion.lossy) leftOut.push({ id, name: names.get(id) ?? id, what })
  const els = new Map<string, CanvasElement>()
  forEachElement(page, (el) => els.set(el.id, el))
  for (const el of els.values())
    if (el.type === 'model3d' && movingModel(el))
      leftOut.push({ id: el.id, name: names.get(el.id) ?? el.type, what: 'model3d' })
    else if (el.type === 'lightfield')
      leftOut.push({ id: el.id, name: names.get(el.id) ?? el.type, what: 'lightfield' })
  const starts = stepStarts(p.timeline, p.clicks)
  const body = markupJsx(
    markup,
    {
      files,
      prepare: (root) => {
        embedCards(root, els)
        splitLetters(root, lettered)
      },
      styleOf: (key) => {
        const own = motion.styles.get(key) ?? letters.get(key)
        const share = reveal?.get(key)
        if (!share) return own
        // of the element's own opacity, as the video export draws it (`revealPage`)
        const base = own?.opacity ?? String(findElement(page, key)?.opacity ?? 1)
        return { ...own, opacity: base === '1' ? share : `(${base}) * ${share}` }
      },
      sequenceOf: (id) => {
        if (!(id in times)) return undefined
        // a timed element inside a timed group: its Sequence counts from the group's
        const parent = parentOf(page, id)
        const outer = parent ? owners.get(parent) : undefined
        const w = windowFrames(id)
        const shift = outer ? windowFrames(outer).from : 0
        return { from: w.from - shift, durationInFrames: Math.max(1, w.to - w.from) }
      },
      video: (node, id) => {
        const el = els.get(id)
        const src = node.getAttribute('src')
        if (el?.type !== 'media' || !src) return null
        const time = times[el.id]
        const played = mediaWindow(el, starts, clipMs, time)
        const w = played
          ? { start: played.start, end: played.end }
          : (() => {
              const t = timeWindow(time ?? {}, clipMs)
              return { start: t.start, end: t.start + t.duration }
            })()
        const from = frames(w.start)
        const to = frames(w.end)
        if (to <= from) return null
        const owner = owners.get(id)
        const shift = owner ? windowFrames(owner).from : 0
        const c = clipSettings(el)
        const audible = !!played && (el.volume ?? 1) > 0 && !c.muted
        const attrs = props({
          src: files.has(src) ? `staticFile(${str(src)})` : str(src),
          trimBefore: c.offset ? String(frames(c.offset)) : undefined,
          playbackRate: c.rate !== 1 ? String(c.rate) : undefined,
          volume: audible ? volumeExpr(el.volume ?? 1, from, to, c.fadeIn, c.fadeOut) : undefined,
          muted: audible ? undefined : true,
          loop: el.loop ? true : undefined,
          style: `{ width: '100%', height: '100%', objectFit: ${str(el.fit ?? 'contain')} }`,
        })
        return (
          `<Sequence from={${from - shift}} durationInFrames={${to - from}} layout="none">\n` +
          `  <Html5Video ${attrs} />\n` +
          '</Sequence>'
        )
      },
    },
    6,
  )
  // a transition drawn as `none()` plays on the scene; the scene before stays under it
  const style = Object.entries(enter ?? {})
    .map(([k, v]) => `, ${k}: ${v}`)
    .join('')
  const jsx =
    `    <AbsoluteFill style={{ overflow: 'hidden'${style} }}>\n` + body + '\n    </AbsoluteFill>'
  const usesFrame = USES_FRAME.test(jsx)
  return (
    (isVideo(doc)
      ? `// Scene ${n}, written by GladOffice from the video's scene and its motion.\n`
      : `// Slide ${n}, written by GladOffice from the slide and its builds.\n`) +
    notesComment(page.notes) +
    imports(jsx, usesFrame ? ['useCurrentFrame'] : []) +
    (/\bCLAMP\b/.test(jsx) ? '\n' + PRELUDE : '') +
    `\nexport const Scene${n} = () => {\n` +
    (usesFrame ? '  const frame = useCurrentFrame()\n' : '') +
    `  return (\n${jsx}\n  )\n}\n`
  )
}

/** the id of the group holding element `id` directly, if any */
function parentOf(page: Page, id: string): string | undefined {
  let out: string | undefined
  const visit = (els: CanvasElement[], parent?: string) => {
    for (const el of els) {
      if (el.id === id) out = parent
      if (el.type === 'group') visit(el.children, el.id)
    }
  }
  visit(page.elements)
  return out
}

/** JavaScript's line terminators: Zl and Zp are U+2028 and U+2029 */
const LINE_BREAK = /\r\n|[\n\r\p{Zl}\p{Zp}]/u

/**
 * A slide's speaker notes as line comments; every JS line terminator starts a new comment
 * line, so no note can end a comment and become code
 */
function notesComment(notes: string | undefined): string {
  const lines = (notes ?? '').trim().split(LINE_BREAK)
  if (!lines.join('').trim()) return ''
  return '//\n// Speaker notes:\n' + lines.map((l) => `//   ${l}`.trimEnd() + '\n').join('')
}

/** a package name from the document's name */
function packageName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'gladoffice-video'
}

const TSCONFIG = {
  compilerOptions: {
    target: 'ES2020',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    jsx: 'react-jsx',
    lib: ['DOM', 'ES2020'],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    esModuleInterop: true,
  },
  include: ['src'],
}

function readme(
  doc: ArtboardDocument,
  leftOut: LeftOut[],
  missingFonts: string[],
  series: boolean,
): string {
  const video = isVideo(doc)
  const title = doc.name || (video ? 'Video' : 'Presentation')
  const lines = [
    `# ${title}`,
    '',
    'A [Remotion](https://www.remotion.dev) project exported from [GladOffice](https://gladoffice.com/):',
    video
      ? 'the video as React components, one per scene, with its motion, sounds and captions. GladOffice wrote these'
      : 'the presentation as React components, one per slide, with its transitions, builds and sounds. GladOffice wrote these',
    'files; it does not include or run Remotion.',
    '',
    '## Licence',
    '',
    'Remotion has its own licence (https://www.remotion.dev/license): it is free for individuals and for companies of up to three people; other companies need a Remotion company licence. Check it before you install and run this project.',
    '',
    '## Run it',
    '',
    'You need Node.js. In this folder:',
    '',
    '```sh',
    'npm i',
    'npx remotion studio src/index.ts   # preview and edit in the browser',
    `npx remotion render src/index.ts ${COMPOSITION} out/video.mp4`,
    '```',
    '',
    `\`npm run studio\` and \`npm run render\` do the same. The composition is \`${COMPOSITION}\`: ${doc.width} × ${doc.height}, ${FPS} fps.`,
    '',
    '## Files',
    '',
    '- `src/Root.tsx`: the composition; `src/Video.tsx`: the scenes in order, the sounds and the captions.',
    video
      ? '- `src/scenes/Scene<n>.tsx`: one scene each, its elements placed as in GladOffice.'
      : '- `src/scenes/Scene<n>.tsx`: one slide each, its elements placed as in GladOffice, its speaker notes as comments at the top.',
    '- `public/media/`: pictures, clips and sounds; `public/fonts/`: the fonts and their licences.',
    '',
    '## Approximated',
    '',
    '- Times are rounded to whole frames at 30 fps.',
    ...(video
      ? []
      : [
          `- Slides play on their own: a slide without its own timing stays ${PER_PAGE / 1000} seconds, or until 1.5 seconds after its last animation; each click build starts one second after the one before has ended, or at the slide's own timing.`,
        ]),
    ...(series
      ? [
          '- Transitions are `<TransitionSeries>` transitions from `@remotion/transitions`: fade, wipe and iris where they match, else the scene animates itself over `none()`.',
        ]
      : []),
    '- Motion is sampled at every frame and written as `interpolate()` on the frame (opacity, position, scale and rotation); eased motion keeps its curve as many points.',
    '- Text is laid out by the browser Remotion renders with, so a line may break a little differently from GladOffice.',
    '- 3D models show their poster picture.',
  ]
  if (leftOut.length) {
    lines.push('', '## Left out', '')
    for (const l of leftOut) lines.push(`- ${l.name}: ${WHY[l.what]}`)
  }
  if (missingFonts.length)
    lines.push(
      '',
      '## Fonts not included',
      '',
      `These fonts are not in \`public/fonts/\`; install them or another font is used: ${missingFonts.join(', ')}.`,
    )
  return lines.join('\n') + '\n'
}

/** the project of video `doc` (DOM: the markup is parsed to write JSX) */
export function writeRemotion(doc: ArtboardDocument, opts: ProjectOptions): Project {
  const { files: assets, fileFor: assetFor } = extractAssets(doc)
  const media = new Map<string, Uint8Array>()
  for (const [path, bytes] of assets) media.set(path.replace(/^assets\//, 'media/'), bytes)
  const fileFor = (url: string) => assetFor(url).replace(/^assets\//, 'media/')
  const plan = planVideo(doc, { perPage: PER_PAGE })
  for (const [path, bytes] of opts.media ?? []) media.set(path, bytes)
  const fileOfSound = soundFiles(media, fileFor)
  const sounds = compositionSounds(doc, plan).flatMap((s) => {
    const src = fileOfSound(s.src, s.synth)
    return src ? [{ ...s, src }] : []
  })
  const fonts = opts.fonts ?? new Map<string, Uint8Array>()
  const publicFiles = new Set([...media.keys(), ...fonts.keys()])
  const leftOut: LeftOut[] = []
  const out = new Map<string, Uint8Array>()
  const text = (path: string, s: string) => out.set(path, strToU8(s))

  // each scene starts at its own time's frame, so the sounds and captions (rounded the same
  // way) stay on it; a slide shown for no time still gets a frame, as a Sequence must last
  // at least one, and the slides after it catch up
  const starts: number[] = []
  plan.pages.forEach((p, k) => starts.push(Math.max(k ? starts[k - 1]! + 1 : 0, frames(p.start))))
  const last = starts.at(-1)
  const total = last === undefined ? 0 : Math.max(last + 1, frames(plan.duration))
  const sceneLengths = starts.map((s, k) => (starts[k + 1] ?? total) - s)
  const label = isVideo(doc) ? 'Scene' : 'Slide'
  // a fly-through's move replaces the transitions (planVideo) and overlaps as one does; a
  // transition never outlasts the scene it enters (TransitionSeries refuses that)
  const moves = plan.flyThrough && opts.planes ? plan.flyThrough : undefined
  const overlaps = plan.pages.map((p, k) =>
    Math.min(sceneLengths[k]!, moves && p.move ? moveOverlap(p) : overlapOf(p.transition)),
  )
  const overlap = (k: number) => overlaps[k] ?? 0
  const enters: (Enter | undefined)[] = plan.pages.map((p, k) => {
    const n = overlap(k)
    const name = `${label} ${k + 1}`
    if (doc.pages[p.index]!.transition?.effect === 'morph' && p.transition)
      leftOut.push({ id: `scene-${k + 1}`, name, what: 'morph' })
    if (n < 1) return undefined
    if (!p.transition) return noneEnter(n)
    const enter = enterOf(p.transition, n, doc)
    if (enter.cut) leftOut.push({ id: `scene-${k + 1}`, name, what: 'transition' })
    return enter
  })
  const lengths = plan.pages.map((_, k) => sceneLengths[k]! + overlap(k + 1))
  const drives = moves && sceneDrives(moves, plan.pages, lengths, overlaps)
  const onPlanes = drives ? planeStyles(moves, opts.planes!, plan.pages, drives) : []
  const reveals = drives ? revealStyles(moves, plan.pages, drives) : []
  const world = drives && opts.world
  // a world that is not one flat layer shows each slide's still, moving with its slide
  if (plan.flyThrough && plan.pages.some((p) => p.move) && !world)
    leftOut.push({
      id: 'fly-through',
      name: 'Fly-through',
      what: moves ? 'flyworld' : 'flythrough',
    })
  const series = enters.some(Boolean)
  const sequences: string[] = []
  // the flat world under the slides, each scene's still under the inverse camera
  if (world) {
    const styles = worldStyles(world.camera, plan.pages, drives, starts)
    plan.pages.forEach((p, k) => {
      const src = world.stills.get(doc.pages[p.index]!.id)
      if (!src) return
      const style = Object.entries({
        position: "'absolute'",
        left: '0',
        top: '0',
        width: String(doc.width),
        height: String(doc.height),
        ...styles[k],
      })
        .map(([key, v]) => `${key}: ${v}`)
        .join(', ')
      sequences.push(
        `      <Sequence from={${starts[k]}} durationInFrames={${lengths[k]}} layout="none" name=${str(`World ${k + 1}`)}>\n` +
          `        <Img src={staticFile(${str(src)})} style={{ ${style} }} />\n` +
          '      </Sequence>',
      )
    })
  }
  const chain: string[] = []
  plan.pages.forEach((p, k) => {
    const n = k + 1
    const length = lengths[k]!
    text(
      `src/scenes/Scene${n}.tsx`,
      sceneFile(
        doc,
        p,
        n,
        length,
        opts.scene(p.index, fileFor),
        publicFiles,
        leftOut,
        { ...enters[k]?.style, ...onPlanes[k] },
        reveals[k],
      ),
    )
    const name = str(`${label} ${n}`)
    if (series) {
      if (enters[k]) chain.push(`        ${enters[k]!.jsx}`)
      chain.push(
        `        <TransitionSeries.Sequence durationInFrames={${length}} name=${name}>\n` +
          `          <Scene${n} />\n` +
          '        </TransitionSeries.Sequence>',
      )
    } else
      sequences.push(
        `      <Sequence from={${starts[k]}} durationInFrames={${length}} name=${name}>\n` +
          `        <Scene${n} />\n` +
          '      </Sequence>',
      )
  })
  // a TransitionSeries overlaps each transition with the scene before, so the scenes start
  // where the Sequences above would
  if (series)
    sequences.push(`      <TransitionSeries>\n${chain.join('\n')}\n      </TransitionSeries>`)

  // the sounds on the video's clock
  for (const s of sounds) {
    const start = frames(s.start)
    const length = s.duration !== undefined ? frames(s.duration) : undefined
    if (length !== undefined && length < 1) continue
    if (start >= total) continue
    const volume = volumeExpr(
      s.volume ?? 1,
      start - frames(s.before ?? 0),
      length !== undefined ? start + length + frames(s.after ?? 0) : undefined,
      s.fadeIn,
      s.fadeOut,
    )
    const duck = s.duck && duckExpr(s.duck)
    const attrs = props({
      src: `staticFile(${str(s.src)})`,
      trimBefore: s.offset ? String(frames(s.offset)) : undefined,
      playbackRate: s.rate ? String(s.rate) : undefined,
      volume: volume && duck ? `${volume} * ${duck}` : (duck ?? volume),
      loop: s.loop ? true : undefined,
    })
    sequences.push(
      `      <Sequence from={${start}}${length !== undefined ? ` durationInFrames={${length}}` : ''} layout="none" name={${str(s.name)}}>\n` +
        `        <Html5Audio ${attrs} />\n` +
        '      </Sequence>',
    )
  }

  // the captions, one Sequence per cue above the scenes
  if (opts.caption) {
    const cues = cueClips(doc, plan)
    cues.forEach((c, i) => {
      const page = captionPage(doc, c.cue.start, opts.caption!.measurer, false)
      if (!page) return
      const start = frames(c.start)
      const length = frames(c.end) - start
      if (length < 1) return
      sequences.push(
        `      <Sequence from={${start}} durationInFrames={${length}} name=${str(`Caption ${i + 1}`)}>\n` +
          markupJsx(opts.caption!.markup(page), { files: publicFiles }, 8) +
          '\n      </Sequence>',
      )
    })
  }

  const base =
    '.gladoffice-video *{box-sizing:border-box}.gladoffice-video img{display:block}' +
    '.gladoffice-video a{color:inherit;text-decoration:none}'
  const fontCss = opts.fontCss?.trim() ?? ''
  const cssBody = sequences.join('\n')
  const videoBody =
    `    <AbsoluteFill className="gladoffice-video" style={{ backgroundColor: '#000' }}>\n` +
    `      <style>{css}</style>\n` +
    cssBody +
    '\n    </AbsoluteFill>'
  const sceneImports = plan.pages
    .map((_, k) => `import { Scene${k + 1} } from './scenes/Scene${k + 1}'\n`)
    .join('')
  const fromTransitions = new Map<string, Set<string>>(
    series ? [['@remotion/transitions', new Set(['TransitionSeries'])]] : [],
  )
  for (const e of enters)
    for (const [mod, name] of e?.imports ?? [])
      fromTransitions.set(mod, (fromTransitions.get(mod) ?? new Set()).add(name))
  const transitionImports = [...fromTransitions.keys()]
    .sort()
    .map((mod) => `import { ${[...fromTransitions.get(mod)!].sort().join(', ')} } from '${mod}'\n`)
    .join('')
  const waits = fontCss.length > 0
  text(
    'src/Video.tsx',
    `// The video, written by GladOffice: its scenes in order, its sounds and its captions.\n` +
      (waits ? "import { useEffect, useState } from 'react'\n" : '') +
      imports(videoBody + (fontCss ? cssExpr(fontCss, publicFiles) : ''), [
        'AbsoluteFill',
        ...(waits ? ['continueRender', 'delayRender'] : []),
        ...(USES_FRAME.test(videoBody) ? ['useCurrentFrame'] : []),
      ]) +
      transitionImports +
      sceneImports +
      (/\bCLAMP\b/.test(videoBody) ? '\n' + PRELUDE : '') +
      `\nconst css = ${fontCss ? cssExpr(fontCss + '\n', publicFiles) + ' + ' : ''}${str(base)}\n` +
      `\nexport const Video = () => {\n` +
      (USES_FRAME.test(videoBody) ? '  const frame = useCurrentFrame()\n' : '') +
      (waits
        ? "  // the first frame waits for the fonts (Remotion's delayRender)\n" +
          "  const [fonts] = useState(() => delayRender('Loading fonts'))\n" +
          '  useEffect(() => {\n' +
          '    void document.fonts.ready.then(() => continueRender(fonts))\n' +
          '  }, [fonts])\n'
        : '') +
      `  return (\n${videoBody}\n  )\n}\n`,
  )
  text(
    'src/Root.tsx',
    `import { Composition } from 'remotion'\nimport { Video } from './Video'\n\n` +
      `export const RemotionRoot = () => (\n` +
      `  <Composition\n    id="${COMPOSITION}"\n    component={Video}\n` +
      `    durationInFrames={${Math.max(1, total)}}\n    fps={${FPS}}\n` +
      `    width={${doc.width}}\n    height={${doc.height}}\n  />\n)\n`,
  )
  text(
    'src/index.ts',
    `import { registerRoot } from 'remotion'\nimport { RemotionRoot } from './Root'\n\nregisterRoot(RemotionRoot)\n`,
  )
  text(
    'package.json',
    JSON.stringify(
      {
        name: packageName(doc.name),
        version: '1.0.0',
        private: true,
        description: `${doc.name || 'Video'}, exported from GladOffice as a Remotion project`,
        scripts: {
          studio: 'remotion studio src/index.ts',
          render: `remotion render src/index.ts ${COMPOSITION} out/video.mp4`,
        },
        dependencies: {
          '@remotion/cli': REMOTION_VERSION,
          ...(series ? { '@remotion/transitions': REMOTION_VERSION } : {}),
          react: REACT_VERSION,
          'react-dom': REACT_VERSION,
          remotion: REMOTION_VERSION,
        },
      },
      null,
      2,
    ) + '\n',
  )
  text('tsconfig.json', JSON.stringify(TSCONFIG, null, 2) + '\n')
  text('README.md', readme(doc, leftOut, opts.missingFonts ?? [], series))
  for (const [path, bytes] of media) out.set(`public/${path}`, bytes)
  for (const [path, bytes] of fonts) out.set(`public/${path}`, bytes)
  return { files: out, leftOut, durationInFrames: Math.max(1, total) }
}

export function zipRemotion(p: Pick<Project, 'files'>): Uint8Array {
  return zipSync(Object.fromEntries(p.files), { level: 6 })
}
