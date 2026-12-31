// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Remotion project export (docs/spec/video.md, 13). Remotion is never run or installed:
// the generated files are read as text, and the TSX is type-checked against minimal
// declarations of the Remotion API the project uses.
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import ts from 'typescript'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import type { AudioClip } from '../../types-video'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import type { SegmentPlan } from '../../animation/pieces'
import { loadPresetPlayer } from '../../animation/preset-player'
import { registerArtboardCapabilities } from '../../host/capabilities'
import { renderPageMarkup } from '../html/render'
import { REACT_VERSION, REMOTION_VERSION, writeRemotion, zipRemotion } from './write'
import { planVideo, type PlannedPage } from '../video/plan'
import { flyThroughPlanes, type VideoFlyThrough } from '../video/fly-through'
import { planeStyles, sceneDrives } from './fly-through'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...extra,
})
const video = (pages: Page[], extra: Partial<ArtboardDocument> = {}): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080, name: 'Launch Clip' }),
  kind: 'video',
  pages,
  ...extra,
})
const write = (doc: ArtboardDocument, extra: Partial<Parameters<typeof writeRemotion>[1]> = {}) =>
  writeRemotion(doc, {
    scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
    caption: { markup: (p) => renderPageMarkup({ ...doc, pages: [p] }, 0, () => null) },
    ...extra,
  })
const file = (p: ReturnType<typeof write>, path: string) => strFromU8(p.files.get(path)!)
const WAV = `data:audio/wav;base64,${btoa('RIFF....WAVEfmt ')}`
const PNG = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n....')}`
const MP4 = `data:video/mp4;base64,${btoa('....ftypisom')}`

/** a sample with two scenes, a fade, a move, a timed element, a picture, sound and captions */
function sample(): ArtboardDocument {
  return video(
    [
      page(
        [
          { ...createText({ text: 'Hello {world} <b>' }), id: 'title', animation: fx() },
          {
            ...createShape(),
            id: 'mover',
            animation: fx({ effect: 'fly-left', duration: 600, delay: 400 }),
          },
          { ...createShape(), id: 'timed', time: { start: 1000, end: 2500 } },
          createImage({ id: 'pic', src: PNG }),
        ],
        { advanceAfter: 3000 },
      ),
      page([createText({ text: 'Two' })], {
        advanceAfter: 4000,
        transition: { effect: 'fade', duration: 500 },
      }),
    ],
    {
      audio: [
        {
          id: 'm',
          track: 'music',
          src: WAV,
          name: 'Theme',
          start: 1500,
          duration: 5000,
          offset: 2000,
          volume: 0.5,
          fadeIn: 1000,
          fadeOut: 2000,
        },
      ],
      captions: {
        cues: [
          { id: 'a', start: 500, end: 1500, text: 'First line' },
          { id: 'b', start: 1500, end: 3500, text: 'Across the cut' },
        ],
      },
    },
  )
}

/** the generated TSX type-checked against minimal declarations of what it imports */
function typecheck(files: Map<string, Uint8Array>): string[] {
  const decls = `
declare module 'remotion' {
  type FC<P = {}> = (props: P & { children?: any }) => any
  type Seq = { from?: number; durationInFrames?: number; layout?: 'absolute-fill' | 'none'; name?: string; style?: any }
  type Media = { src: string; trimBefore?: number; playbackRate?: number; volume?: number; muted?: boolean; loop?: boolean; style?: any }
  export const AbsoluteFill: FC<{ style?: any; className?: string }>
  export const Sequence: FC<Seq>
  export const Html5Audio: FC<Media>
  export const Html5Video: FC<Media>
  export const Img: FC<Record<string, unknown> & { src: string }>
  export const Composition: FC<{ id: string; component: FC; durationInFrames: number; fps: number; width: number; height: number }>
  export function useCurrentFrame(): number
  export function interpolate(input: number, inputRange: readonly number[], outputRange: readonly number[], options?: { extrapolateLeft?: 'clamp' | 'extend'; extrapolateRight?: 'clamp' | 'extend' }): number
  export function staticFile(path: string): string
  export function registerRoot(root: FC): void
  export function delayRender(label?: string): number
  export function continueRender(handle: number): void
  export const Easing: { bezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number }
}
declare module '@remotion/transitions' {
  type FC<P = {}> = (props: P & { children?: any }) => any
  export type Timing = { readonly timing: true }
  export type Presentation = { readonly presentation: true }
  export const TransitionSeries: FC & {
    Sequence: FC<{ durationInFrames: number; name?: string }>
    Transition: FC<{ presentation?: Presentation; timing: Timing }>
  }
  export function linearTiming(o: { durationInFrames: number; easing?: (t: number) => number }): Timing
}
declare module '@remotion/transitions/fade' {
  export function fade(): import('@remotion/transitions').Presentation
}
declare module '@remotion/transitions/none' {
  export function none(): import('@remotion/transitions').Presentation
}
declare module '@remotion/transitions/wipe' {
  type Side = 'from-left' | 'from-right' | 'from-top' | 'from-bottom'
  export function wipe(o?: { direction?: Side }): import('@remotion/transitions').Presentation
}
declare module '@remotion/transitions/iris' {
  export function iris(o: { width: number; height: number }): import('@remotion/transitions').Presentation
}
declare module 'react' {
  export function useState<T>(init: () => T): [T, (v: T) => void]
  export function useEffect(fn: () => void, deps: unknown[]): void
}
declare module 'react/jsx-runtime' {
  export const jsx: any, jsxs: any, Fragment: any
}
declare namespace JSX {
  type Element = any
  interface IntrinsicElements { [tag: string]: any }
}
`
  const sources = new Map<string, string>([['/p/remotion.d.ts', decls]])
  for (const [path, bytes] of files)
    if (/\.tsx?$/.test(path)) sources.set(`/p/${path}`, strFromU8(bytes))
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    noUnusedLocals: true,
    lib: ['lib.es2020.d.ts', 'lib.dom.d.ts'],
    types: [],
  }
  const host = ts.createCompilerHost(options)
  const read = host.readFile.bind(host)
  const exists = host.fileExists.bind(host)
  host.readFile = (f) => sources.get(f) ?? read(f)
  host.fileExists = (f) => sources.has(f) || exists(f)
  const dirExists = host.directoryExists?.bind(host)
  host.directoryExists = (d) => d.startsWith('/p') || (dirExists?.(d) ?? false)
  host.getSourceFile = ((get) => (f: string, v: ts.ScriptTarget) => {
    const s = sources.get(f)
    return s !== undefined ? ts.createSourceFile(f, s, v, true) : get(f, v)
  })(host.getSourceFile.bind(host))
  const program = ts.createProgram([...sources.keys()], options, host)
  return ts
    .getPreEmitDiagnostics(program)
    .map(
      (d) => `${d.file?.fileName ?? ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`,
    )
}

/** an `interpolate(frame, [frames], [values], CLAMP)` call's points */
function points(call: string): [number, number][] {
  const m = /^interpolate\(frame, \[([^\]]*)\], \[([^\]]*)\], CLAMP\)$/.exec(call)!
  const xs = m[1]!.split(', ').map(Number)
  const ys = m[2]!.split(', ').map(Number)
  return xs.map((x, i) => [x, ys[i]!])
}

describe('the Remotion project export', () => {
  it('a video exports a Remotion project with its files', () => {
    const p = write(sample())
    const paths = [...p.files.keys()].sort()
    expect(paths.filter((f) => !f.startsWith('public/'))).toEqual([
      'README.md',
      'package.json',
      'src/Root.tsx',
      'src/Video.tsx',
      'src/index.ts',
      'src/scenes/Scene1.tsx',
      'src/scenes/Scene2.tsx',
      'tsconfig.json',
    ])
    const pkg = JSON.parse(file(p, 'package.json'))
    // the sample's fade is a TransitionSeries transition
    expect(pkg.dependencies).toEqual({
      '@remotion/cli': REMOTION_VERSION,
      '@remotion/transitions': REMOTION_VERSION,
      react: REACT_VERSION,
      'react-dom': REACT_VERSION,
      remotion: REMOTION_VERSION,
    })
    expect(pkg.name).toBe('launch-clip')
    expect(pkg.scripts.studio).toBe('remotion studio src/index.ts')
    expect(pkg.scripts.render).toBe('remotion render src/index.ts Video out/video.mp4')
    expect(JSON.parse(file(p, 'tsconfig.json')).compilerOptions.jsx).toBe('react-jsx')
    expect(file(p, 'src/index.ts')).toContain('registerRoot(RemotionRoot)')
    const readme = file(p, 'README.md')
    expect(readme).toContain('https://www.remotion.dev/license')
    expect(readme).toContain('project exported from [GladOffice](https://gladoffice.com/):')
    expect(readme).toContain('npx remotion studio src/index.ts')
    expect(readme).toContain('npx remotion render src/index.ts Video out/video.mp4')
    expect(readme).toContain('npm i')
    // the zip holds the same files
    expect(Object.keys(unzipSync(zipRemotion(p))).sort()).toEqual(paths)
  })

  it('the composition lasts the sum of the scene frames and the scenes chain as sequences', () => {
    const p = write(sample())
    const root = file(p, 'src/Root.tsx')
    // 3000 ms + 4000 ms at 30 fps
    expect(root).toContain('durationInFrames={210}')
    expect(p.durationInFrames).toBe(210)
    expect(root).toMatch(/fps=\{30\}/)
    expect(root).toMatch(/width=\{1920\}/)
    expect(root).toMatch(/height=\{1080\}/)
    const v = file(p, 'src/Video.tsx')
    const scenes = [
      ...v.matchAll(/<TransitionSeries.Sequence durationInFrames=\{(\d+)\} name="Scene \d"/g),
    ]
    // the first scene stays under the second's 500 ms transition: 105 + 120 - 15 frames
    expect(scenes.map((m) => Number(m[1]))).toEqual([105, 120])
    expect(v).toContain(
      '<TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 15, easing: Easing.bezier(0.2, 0.7, 0.2, 1) })} />',
    )
    expect(v).toContain('<Scene1 />')
    expect(v).toContain("import { Scene2 } from './scenes/Scene2'")
    expect(v).toContain("import { fade } from '@remotion/transitions/fade'")
    // the presentation draws the fade, not the scene
    expect(file(p, 'src/scenes/Scene2.tsx')).toContain(
      "<AbsoluteFill style={{ overflow: 'hidden' }}>",
    )
  })

  it('scenes without transitions chain as plain sequences', () => {
    const doc = sample()
    delete doc.pages[1]!.transition
    const p = write(doc)
    const v = file(p, 'src/Video.tsx')
    const scenes = [
      ...v.matchAll(/<Sequence from=\{(\d+)\} durationInFrames=\{(\d+)\} name="Scene \d"/g),
    ]
    expect(scenes.map((m) => [Number(m[1]), Number(m[2])])).toEqual([
      [0, 90],
      [90, 120],
    ])
    expect(v).not.toContain('TransitionSeries')
    expect(JSON.parse(file(p, 'package.json')).dependencies).not.toHaveProperty(
      '@remotion/transitions',
    )
  })

  it('a fade and a move become interpolate ranges on the scene frame', () => {
    const s1 = file(write(sample()), 'src/scenes/Scene1.tsx')
    expect(s1).toContain('const frame = useCurrentFrame()')
    // the fade: from 0 at frame 0 to 1 at frame 30 (1000 ms)
    const title = points(
      /data-el-id=\{"title"\}[^\n]*opacity: (interpolate\([^)]*\))/.exec(s1)![1]!,
    )
    expect(title.at(0)).toEqual([0, 0])
    expect(title.find(([f]) => f === 30)).toEqual([30, 1])
    expect(title.filter(([f]) => f < 30).every(([, v]) => v < 1)).toBe(true)
    // the fly-left: hidden until frame 12 (400 ms), moving until frame 30 (1000 ms)
    const mover = /data-el-id=\{"mover"\}[^\n]*/.exec(s1)![0]
    const fade = points(/opacity: (interpolate\([^)]*\))/.exec(mover)![1]!)
    expect(fade.filter(([f]) => f <= 11).every(([, v]) => v === 0)).toBe(true)
    expect(fade.find(([f]) => f === 13)![1]).toBeGreaterThan(0)
    const move = points(/translate: `\$\{(interpolate\([^)]*\))\}px 0px`/.exec(mover)![1]!)
    expect(move.find(([f]) => f === 12)![1]).toBeLessThan(0)
    expect(move.find(([f]) => f === 30)).toEqual([30, 0])
  })

  it("an element's time becomes a sequence", () => {
    const s1 = file(write(sample()), 'src/scenes/Scene1.tsx')
    const at = s1.indexOf('data-el-id={"timed"}')
    const before = s1
      .slice(0, at)
      .split('\n')
      .reverse()
      .find((l) => l.includes('<Sequence'))!
    // 1000 ms to 2500 ms
    expect(before).toContain('<Sequence from={30} durationInFrames={45} layout="none">')
  })

  it("an element's time is its sequence whatever its effects (no entrance)", () => {
    const doc = video([
      page(
        [
          {
            ...createShape(),
            id: 'late',
            time: { start: 2000 },
            animations: [
              fx({ effect: 'path', path: 'M0 0 L100 0', duration: 800 }),
              fx({ effect: 'fade-out', duration: 400, order: 1 }),
            ],
          },
        ],
        { advanceAfter: 4000 },
      ),
    ])
    const s1 = file(write(doc), 'src/scenes/Scene1.tsx')
    const at = s1.indexOf('data-el-id={"late"}')
    const before = s1
      .slice(0, at)
      .split('\n')
      .reverse()
      .find((l) => l.includes('<Sequence'))!
    // Remotion mounts a sequence only from its first frame: 2000 ms to the scene's end
    expect(before).toContain('<Sequence from={60} durationInFrames={60} layout="none">')
  })

  it('audio clips become Html5Audio with trim, volume and fades', () => {
    const v = file(write(sample()), 'src/Video.tsx')
    const seq =
      /<Sequence from=\{(\d+)\} durationInFrames=\{(\d+)\} layout="none" name=\{"Theme"\}>\s*<Html5Audio ([^\n]*) \/>/.exec(
        v,
      )!
    expect([seq[1], seq[2]]).toEqual(['45', '150'])
    const attrs = seq[3]!
    expect(attrs).toMatch(/src=\{staticFile\("media\/sound-1\.wav"\)\}/)
    expect(attrs).toContain('trimBefore={60}')
    // 0 → 0.5 over the 1 s fade in, 0.5 → 0 over the 2 s fade out, on the video's frame
    expect(attrs).toContain(
      'volume={interpolate(frame, [45, 75, 135, 195], [0, 0.5, 0.5, 0], CLAMP)}',
    )
  })

  it('music ducks under the voice in the project', () => {
    const doc = sample()
    const duck = { amount: 20, attack: 0, release: 1000 }
    const voice = { id: 'v', track: 'voice', src: WAV, name: 'Talk', start: 3000, duration: 1000 }
    doc.audio = [{ ...doc.audio![0]!, duck }, voice as AudioClip]
    const p = write(doc)
    expect(typecheck(p.files)).toEqual([])
    // its fades times the dip: 20 dB down from the voice's start, up again in the second after
    expect(file(p, 'src/Video.tsx')).toContain(
      'volume={interpolate(frame, [45, 75, 135, 195], [0, 0.5, 0.5, 0], CLAMP) * interpolate(frame, [90, 91, 120, 150], [1, 0.1, 0.1, 1], CLAMP)}',
    )
  })

  it("a sound's name with quotes, braces and line breaks stays a text", () => {
    const doc = sample()
    const name = 'My "best" {song} \\ <b>\n2'
    doc.audio![0]!.name = name
    const p = write(doc)
    expect(typecheck(p.files)).toEqual([])
    expect(file(p, 'src/Video.tsx')).toContain(`name={${JSON.stringify(name)}}`)
  })

  it('a video clip keeps its offset, rate and mute', () => {
    const clip = {
      id: 'clip',
      type: 'media',
      kind: 'video',
      src: MP4,
      mimeType: 'video/mp4',
      opacity: 1,
      x: 0,
      y: 0,
      width: 640,
      height: 360,
      rotation: 0,
      time: { start: 500, end: 2500 },
      clip: { offset: 1000, rate: 2, muted: true },
    } as unknown as CanvasElement
    const s1 = file(write(video([page([clip], { advanceAfter: 3000 })])), 'src/scenes/Scene1.tsx')
    const tag = /<Html5Video [^\n]*\/>/.exec(s1)![0]
    expect(tag).toMatch(/src=\{staticFile\("media\/1\.mp4"\)\}/)
    expect(tag).toContain('trimBefore={30}')
    expect(tag).toContain('playbackRate={2}')
    expect(tag).toMatch(/\bmuted\b/)
    // inside the element's own Sequence (from 15), the player's Sequence counts from it
    expect(s1).toContain('<Sequence from={15} durationInFrames={60} layout="none">')
    expect(s1).toContain('<Sequence from={0} durationInFrames={60} layout="none">')
  })

  it("a paused clip's fade goes on where the pause left it", () => {
    const command = (at: number, effect: string) => ({
      effect,
      trigger: 'auto',
      duration: 0,
      delay: 0,
      order: at,
      at,
    })
    const clip = {
      id: 'clip',
      type: 'media',
      kind: 'audio',
      src: MP4.replace('video/', 'audio/'),
      mimeType: 'audio/mp4',
      opacity: 1,
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      rotation: 0,
      clip: { fadeIn: 1500 },
      animation: command(0, 'play'),
      animations: [command(1000, 'pause'), command(2000, 'play')],
    } as unknown as CanvasElement
    const v = file(write(video([page([clip], { advanceAfter: 4000 })])), 'src/Video.tsx')
    expect(v.match(/volume=\{interpolate\([^}]*\}/g)).toEqual([
      'volume={interpolate(frame, [0, 45], [0, 1], CLAMP)}',
      'volume={interpolate(frame, [30, 75], [0, 1], CLAMP)}',
    ])
  })

  it('captions show for their cue windows', () => {
    const v = file(write(sample()), 'src/Video.tsx')
    const cues = [
      ...v.matchAll(/<Sequence from=\{(\d+)\} durationInFrames=\{(\d+)\} name="Caption \d">/g),
    ]
    expect(cues.map((m) => [Number(m[1]), Number(m[2])])).toEqual([
      [15, 30],
      [45, 60],
    ])
    expect(v).toContain('{"First line"}')
    expect(v).toContain('{"Across the cut"}')
  })

  it('what does not map is left out and listed', () => {
    const doc = video([
      page(
        [
          {
            ...createText({ text: 'Word by word' }),
            id: 'words',
            name: 'Headline',
            animation: fx({ effect: 'text-rise', split: 'word' }),
          },
          { ...createShape(), id: 'plain', animation: fx() },
        ],
        { advanceAfter: 3000 },
      ),
    ])
    const p = write(doc)
    expect(p.leftOut.map((l) => [l.name, l.what])).toEqual([['Headline', 'segments']])
    expect(file(p, 'README.md')).toMatch(/## Left out\n\n- Headline: text played by letters/)
    // the left-out element is drawn without motion, the plain fade keeps its own
    const s1 = file(p, 'src/scenes/Scene1.tsx')
    expect(/data-el-id=\{"words"\}[^\n]*/.exec(s1)![0]).not.toContain('interpolate')
    expect(/data-el-id=\{"plain"\}[^\n]*/.exec(s1)![0]).toContain('interpolate')
  })

  it('text played letter by letter has a span and a style for each letter', async () => {
    const doc = video([
      page(
        [
          {
            ...createText({ text: 'Up we go' }),
            id: 'words',
            name: 'Headline',
            // a preset whose player, below, says what the letters do
            animation: fx({
              effect: 'pulse',
              duration: 500,
              delay: 1000,
              pptxPreset: 'emph:18:0',
            }),
          },
        ],
        { advanceAfter: 3000 },
      ),
    ])
    const looks = (i?: true): SegmentPlan => ({
      by: 'grapheme',
      n: 6,
      st: 100,
      d: 500,
      ...(i && { i }),
      kf: [
        { o: 0, fs: 1, ul: 0, fc: [0, 0, 0, 1] },
        { o: 0.5, fs: 1, ul: 0, fc: [0, 0, 0, 1] },
        { o: 0.5, fs: 1.5, ul: 1, fc: [255, 0, 0, 1] },
        { o: 1, fs: 1.5, ul: 1, fc: [255, 0, 0, 1] },
      ],
    })
    let seg: SegmentPlan
    let holds = true
    registerArtboardCapabilities({
      pptxPlayer: async () => ({
        presetMotion: () => ({
          plays: () => true,
          holds: () => holds,
          lasts: () => 1000,
          keyframes: () => [],
          runtime: () => ({ seg }),
        }),
      }),
    })
    await loadPresetPlayer(doc.pages)
    const lines = (plan: SegmentPlan, stays = false) => {
      seg = plan
      holds = stays
      const p = write(doc)
      expect(typecheck(p.files)).toEqual([])
      return { p, tsx: file(p, 'src/scenes/Scene1.tsx') }
    }
    const { p, tsx } = lines(looks(true), true)
    expect(p.leftOut).toEqual([])
    const spans = tsx.match(/data-letter=[^\n]*\n\s*\{"[^"]*"\}/g)!
    expect(spans.map((s) => /\{"([^"]*)"\}$/.exec(s)![1])).toEqual(['U', 'p ', 'w', 'e ', 'g', 'o'])
    expect(spans[0]).toMatch(/fontSize: `\$\{interpolate\(frame/)
    expect(spans[0]).toMatch(/textDecorationLine: frame < \d+ \? 'none' : 'underline'/)
    expect(spans[0]).toMatch(/color: frame < 30 \? 'inherit' : `rgba\(/)
    expect(spans[0]).not.toContain('inline-block')
    const moved = lines({
      ...looks(),
      kf: [
        { o: 0, y: 0 },
        { o: 1, y: 9 },
      ],
    })
    expect(moved.tsx).toMatch(/display: "inline-block"[^\n]*translate: /)
    const drawn = lines({
      ...looks(),
      kf: [
        { o: 0, blur: 0 },
        { o: 1, blur: 9 },
      ],
    })
    expect(drawn.p.leftOut.map((l) => l.what)).toEqual(['segments'])
  })

  it('media and fonts are copied into public', () => {
    const fonts = new Map([['fonts/inter-400.woff2', new Uint8Array([1, 2, 3])]])
    const p = write(sample(), {
      fonts,
      fontCss: '@font-face{font-family:"Inter";src:url(fonts/inter-400.woff2) format("woff2")}',
    })
    expect(p.files.get('public/media/1.png')!.length).toBeGreaterThan(4)
    expect(p.files.get('public/media/sound-1.wav')!.length).toBeGreaterThan(4)
    expect(p.files.get('public/fonts/inter-400.woff2')).toEqual(new Uint8Array([1, 2, 3]))
    const s1 = file(p, 'src/scenes/Scene1.tsx')
    expect(s1).toMatch(/<Img [^\n]*src=\{staticFile\("media\/1\.png"\)\}/)
    const v = file(p, 'src/Video.tsx')
    expect(v).toContain('url(" + staticFile("fonts/inter-400.woff2") + ")')
    expect(v).toContain("delayRender('Loading fonts')")
    // nothing is fetched from elsewhere
    for (const [path, bytes] of p.files)
      if (/\.(tsx?|json)$/.test(path)) expect(strFromU8(bytes)).not.toMatch(/https?:\/\//)
  })

  it('an embed is its placeholder card: the project asks no outside address', () => {
    const box = { type: 'embed', x: 0, y: 0, width: 320, height: 180, rotation: 0 }
    const address = 'https://www.youtube.com/embed/abc'
    const els = [
      {
        ...box,
        id: 'frame',
        kind: 'iframe',
        code: `<iframe src="${address}"></iframe>`,
        src: address,
        host: 'youtube.com',
      },
      {
        ...box,
        id: 'snippet',
        kind: 'snippet',
        code: '<script src="https://example.com/x.js"></script>',
        host: 'example.com',
      },
    ] as unknown as CanvasElement[]
    const p = write(video([page(els, { advanceAfter: 2000 })]))
    const scene = file(p, 'src/scenes/Scene1.tsx')
    expect(scene).not.toMatch(/<iframe|<script|srcDoc|https:\/\/(www|example)/i)
    expect(scene.match(/<svg/g)).toHaveLength(2)
    expect(typecheck(p.files)).toEqual([])
  })

  it('the generated TSX parses', () => {
    const p = write(sample(), {
      fonts: new Map([['fonts/a.woff2', new Uint8Array([1])]]),
      fontCss: '@font-face{font-family:"A";src:url(fonts/a.woff2)}',
    })
    expect(typecheck(p.files)).toEqual([])
    expect(file(p, 'src/scenes/Scene1.tsx')).not.toContain('dangerouslySetInnerHTML')
  })
})

describe('colour keyframes in the Remotion export (custom-motion-extras.md 12.9)', () => {
  it('colour keyframes are listed as left out', () => {
    const knob = {
      ...createShape({ fill: '#3a3f4c' }),
      id: 'knob',
      name: 'Knob',
      animation: fx({
        effect: 'keyframes',
        duration: 200,
        params: {
          kf: JSON.stringify([
            { offset: 0, fillColor: '#3a3f4c' },
            { offset: 1, fillColor: '#ffb04a' },
          ]),
        },
      }),
    }
    const p = write(video([page([knob], { advanceAfter: 1000 })]))
    expect(p.leftOut).toEqual([{ id: 'knob', name: 'Knob', what: 'other' }])
  })
})

const deck = (pages: Page[]): ArtboardDocument => ({
  ...createDocument({ width: 1280, height: 720, name: 'Quarterly Review' }),
  kind: 'deck',
  pages,
})

/** a small deck: timed and untimed slides, a hidden one, builds, notes, transitions */
function sampleDeck(): ArtboardDocument {
  return deck([
    page([createText({ text: 'Welcome' })], {
      advanceAfter: 2000,
      notes: 'Greet the room.\nMention the agenda.',
    }),
    page(
      [
        { ...createText({ text: 'Point one' }), id: 'one', animation: fx({ trigger: 'click' }) },
        {
          ...createText({ text: 'Point two' }),
          id: 'two',
          animation: fx({ trigger: 'click', order: 1 }),
        },
      ],
      { transition: { effect: 'wipe', duration: 600, params: { from: 'top' } } },
    ),
    page([createText({ text: 'Hidden' })], { hidden: true }),
    page([createText({ text: 'Thanks' })], {
      advanceAfter: 3000,
      transition: { effect: 'circle', duration: 1000 },
    }),
    page([createText({ text: 'Questions' })], {
      advanceAfter: 1000,
      transition: { effect: 'push', duration: 500, params: { from: 'left' } },
    }),
  ])
}

describe('a deck as a Remotion project (docs/spec/video.md, 13)', () => {
  it('a deck exports a Remotion project: each slide a sequence for its timing', () => {
    const p = write(sampleDeck())
    expect([...p.files.keys()].filter((f) => f.startsWith('src/')).sort()).toEqual([
      'src/Root.tsx',
      'src/Video.tsx',
      'src/index.ts',
      'src/scenes/Scene1.tsx',
      'src/scenes/Scene2.tsx',
      'src/scenes/Scene3.tsx',
      'src/scenes/Scene4.tsx',
    ])
    const v = file(p, 'src/Video.tsx')
    const slides = [
      ...v.matchAll(/<TransitionSeries.Sequence durationInFrames=\{(\d+)\} name="(Slide \d)"/g),
    ].map((m) => [m[2], Number(m[1])])
    // slide 1: 2 s, under slide 2's 0.6 s wipe; slide 2: no timing, two builds a second apart
    // (1 s gap, 1 s fade, 1 s gap, 1 s fade, then 1.5 s hold = 5.5 s) under the 1 s iris;
    // slide 3 (the fourth, the hidden one skipped): 3 s under the 0.5 s push; slide 4: 1 s
    expect(slides).toEqual([
      ['Slide 1', 60 + 18],
      ['Slide 2', 165 + 30],
      ['Slide 3', 90 + 15],
      ['Slide 4', 30],
    ])
    expect(p.durationInFrames).toBe(60 + 165 + 90 + 30)
    expect(file(p, 'src/Root.tsx')).toContain(`durationInFrames={${60 + 165 + 90 + 30}}`)
    const readme = file(p, 'README.md')
    expect(readme).toContain('the presentation as React components, one per slide')
    expect(readme).toContain('its speaker notes as comments at the top')
    expect(readme).toContain('`<TransitionSeries>` transitions from `@remotion/transitions`')
    expect(JSON.parse(file(p, 'package.json')).dependencies['@remotion/transitions']).toBe(
      REMOTION_VERSION,
    )
  })

  it('transitions become TransitionSeries presentations, or play on the slide over none()', () => {
    const p = write(sampleDeck())
    const v = file(p, 'src/Video.tsx')
    const transitions = [...v.matchAll(/<TransitionSeries.Transition [^\n]*\/>/g)].map((m) => m[0])
    expect(transitions[0]).toContain("presentation={wipe({ direction: 'from-top' })}")
    expect(transitions[0]).toContain('durationInFrames: 18')
    expect(transitions[1]).toContain('presentation={iris({ width: 1280, height: 720 })}')
    expect(transitions[2]).toContain(
      'presentation={none()} timing={linearTiming({ durationInFrames: 15 })}',
    )
    expect(v).toContain("import { TransitionSeries, linearTiming } from '@remotion/transitions'")
    expect(v).toContain("import { iris } from '@remotion/transitions/iris'")
    expect(v).toContain("import { none } from '@remotion/transitions/none'")
    expect(v).toContain("import { wipe } from '@remotion/transitions/wipe'")
    // the push slides its slide in from the left on the slide's own frame
    const call =
      /<AbsoluteFill style=\{\{ overflow: 'hidden', translate: `calc\(\$\{(interpolate\([^)]*\))\}% \+ 0px\)/.exec(
        file(p, 'src/scenes/Scene4.tsx'),
      )
    expect(call).not.toBeNull()
    const move = points(call![1]!)
    expect(move[0]).toEqual([0, -100])
    expect(move.at(-1)).toEqual([15, 0])
  })

  it('a transition nothing draws cuts in over none() and is listed', () => {
    const doc = sampleDeck()
    doc.pages[1]!.transition = { effect: 'split', duration: 600 }
    doc.pages[3]!.transition = { effect: 'morph', duration: 600 }
    const p = write(doc)
    expect(p.leftOut).toEqual([
      { id: 'scene-2', name: 'Slide 2', what: 'transition' },
      { id: 'scene-3', name: 'Slide 3', what: 'morph' },
    ])
    expect(file(p, 'src/Video.tsx')).toContain(
      '<TransitionSeries.Transition presentation={none()} timing={linearTiming({ durationInFrames: 18 })} />',
    )
    expect(file(p, 'src/scenes/Scene2.tsx')).toContain(
      "<AbsoluteFill style={{ overflow: 'hidden' }}>",
    )
    const readme = file(p, 'README.md')
    expect(readme).toContain('- Slide 2: a scene transition beyond fade, move, scale and rotate')
    expect(readme).toContain('- Slide 3: a Morph transition: plays as a fade')
  })

  it("click builds play as automatic steps on the slide's frame", () => {
    const s2 = file(write(sampleDeck()), 'src/scenes/Scene2.tsx')
    const one = points(/data-el-id=\{"one"\}[^\n]*opacity: (interpolate\([^)]*\))/.exec(s2)![1]!)
    const two = points(/data-el-id=\{"two"\}[^\n]*opacity: (interpolate\([^)]*\))/.exec(s2)![1]!)
    // the first build at 1 s (frame 30) to 2 s, the second at 3 s (frame 90) to 4 s
    expect(one.filter(([f]) => f <= 30).every(([, v]) => v === 0)).toBe(true)
    expect(one.find(([f]) => f === 60)).toEqual([60, 1])
    expect(two.filter(([f]) => f <= 90).every(([, v]) => v === 0)).toBe(true)
    expect(two.find(([f]) => f === 120)).toEqual([120, 1])
  })

  it('speaker notes become comments that no line of them can end', () => {
    const doc = sampleDeck()
    const ls = String.fromCodePoint(0x2028)
    doc.pages[1]!.notes = `Line one${ls}export const evil = 1\r\n*/ still a comment`
    const p = write(doc)
    expect(file(p, 'src/scenes/Scene1.tsx')).toContain(
      '// Speaker notes:\n//   Greet the room.\n//   Mention the agenda.\n',
    )
    const s2 = file(p, 'src/scenes/Scene2.tsx')
    expect(s2).toContain('//   Line one\n//   export const evil = 1\n//   */ still a comment\n')
    expect(s2).not.toContain(ls)
    expect(file(p, 'src/scenes/Scene3.tsx')).not.toContain('Speaker notes')
    expect(typecheck(p.files)).toEqual([])
  })

  it("slides start on their own time's frame, as the sounds do", () => {
    // ten quarter-second slides (7.5 frames each), one shown for no time, then a last one
    const short = Array.from({ length: 10 }, () => page([], { advanceAfter: 250 }))
    const doc = deck([...short, page([], { advanceAfter: 0 }), page([], { advanceAfter: 1000 })])
    const p = write(doc)
    const starts = [
      ...file(p, 'src/Video.tsx').matchAll(/<Sequence from=\{(\d+)\} durationInFrames=\{(\d+)\}/g),
    ].map((m) => [Number(m[1]), Number(m[2])])
    expect(starts.slice(0, 3)).toEqual([
      [0, 8],
      [8, 7],
      [15, 8],
    ])
    // the empty slide gets one frame at 2.5 s (frame 75); the last one catches up after it
    expect(starts.slice(-2)).toEqual([
      [75, 1],
      [76, 29],
    ])
    expect(p.durationInFrames).toBe(105)
  })

  it("a deck's sounds play on the deck's clock", () => {
    const doc = sampleDeck()
    doc.audio = [{ id: 'bg', track: 'music', src: WAV, name: 'Bed', start: 0, duration: 4000 }]
    expect(file(write(doc), 'src/Video.tsx')).toMatch(
      /<Sequence from=\{0\} durationInFrames=\{120\} layout="none" name=\{"Bed"\}>\s*<Html5Audio src=\{staticFile\("media\/sound-1\.wav"\)\}/,
    )
  })

  it("the deck's TSX type-checks and its tree matches the snapshot", () => {
    const p = write(sampleDeck())
    expect(typecheck(p.files)).toEqual([])
    expect(file(p, 'src/Video.tsx')).toMatchSnapshot()
    expect(file(p, 'src/Root.tsx')).toMatchSnapshot()
  })
})

describe('a fly-through deck as a Remotion project (docs/spec/video.md, 13)', () => {
  /** three slides on a strip, the second reached in a 1 s move */
  const stripDeck = (): ArtboardDocument => {
    const doc = deck([page([createText({ text: 'A' })]), page([createText({ text: 'B' })])])
    doc.flyThrough = {
      kind: 'strip',
      theme: 'meadow',
      stops: { [doc.pages[1]!.id]: { duration: 1000, ease: 'linear' } },
    }
    return doc
  }
  /** a `matrix()` part's points: its interpolate call, or one number held */
  const part = (style: string, i: number) => {
    const m = /transform: `matrix\((.*)\)`/.exec(style)![1]!
    const parts = m.split(/, (?![^[]*\])(?![^(]*\))/)
    const one = parts[i]!
    return one.startsWith('${') ? points(one.slice(2, -1)) : [[0, Number(one)] as [number, number]]
  }

  it("a fly-through's move becomes the slides' interpolated planes on the shared canvas", async () => {
    const doc = stripDeck()
    const plan = planVideo(doc, { pages: [0, 1], perPage: 5000 })
    const p = write(doc, { planes: await flyThroughPlanes(plan.flyThrough!) })
    const v = file(p, 'src/Video.tsx')
    // the move overlaps the slides as a transition would: 150 + 30 and 150 frames, 300 in all
    expect(v).toContain('<TransitionSeries.Sequence durationInFrames={180} name="Slide 1">')
    expect(v).toContain(
      '<TransitionSeries.Transition presentation={none()} timing={linearTiming({ durationInFrames: 30 })} />',
    )
    expect(p.durationInFrames).toBe(300)
    // the camera carries slide 2 in from the right (1280 px a stop) and slide 1 out to the left
    const s2 = /<AbsoluteFill style=\{\{ overflow: 'hidden'[^\n]*/.exec(
      file(p, 'src/scenes/Scene2.tsx'),
    )![0]
    expect(s2).toContain("transformOrigin: '0 0'")
    const in2 = part(s2, 4)
    // out of view at the move's first frame: hidden where it next shows
    expect(in2[0]![1]).toBeGreaterThan(1200)
    expect(in2.find(([f]) => f >= 14 && f <= 16)![1]).toBeCloseTo(640, -2)
    expect(in2.find(([f]) => f === 30)![1]).toBeCloseTo(0, 0)
    const s1 = /<AbsoluteFill style=\{\{ overflow: 'hidden'[^\n]*/.exec(
      file(p, 'src/scenes/Scene1.tsx'),
    )![0]
    const out1 = part(s1, 4)
    expect(out1.find(([f]) => f === 150)![1]).toBeCloseTo(0, 0)
    expect(out1.find(([f]) => f >= 164 && f <= 166)![1]).toBeCloseTo(-640, -2)
    // what still cannot be mapped is listed: the world between the slides
    expect(p.leftOut).toEqual([{ id: 'fly-through', name: 'Fly-through', what: 'flyworld' }])
    expect(typecheck(p.files)).toEqual([])
  })

  it('a stop without a board fills the frame at rest', () => {
    const vs = {
      flyThrough: { kind: 'strip', slides: 'canvas' },
      track: { width: 1280, height: 720, stops: [] },
    } as unknown as VideoFlyThrough
    const rest = [
      { index: 0, start: 0, duration: 1000, clicks: [], stop: 0 },
    ] as unknown as PlannedPage[]
    const drives = sceneDrives(vs, rest, [30], [0])
    expect(planeStyles(vs, () => [], rest, drives)).toEqual([undefined])
  })

  it("a flat world is one layer under the slides, moved by the camera's inverse", async () => {
    const doc = stripDeck()
    const plan = planVideo(doc, { pages: [0, 1], perPage: 5000 })
    const p = write(doc, {
      planes: await flyThroughPlanes(plan.flyThrough!),
      // the camera one stop (1280 px) further right at every t
      world: {
        camera: (t) => [1, 0, 0, 1, -1280 * t, 0],
        stills: new Map(doc.pages.map((pg, i) => [pg.id, `media/world-${i + 1}.png`])),
      },
      media: new Map([
        ['media/world-1.png', new Uint8Array([1])],
        ['media/world-2.png', new Uint8Array([2])],
      ]),
    })
    const v = file(p, 'src/Video.tsx')
    const layer = (n: number) =>
      new RegExp(
        `<Sequence from=\\{(\\d+)\\} durationInFrames=\\{(\\d+)\\} layout="none" name="World ${n}">\\s*<Img src=\\{staticFile\\("media/world-${n}\\.png"\\)\\} style=\\{\\{ ([^\\n]*) \\}\\} />`,
      ).exec(v)!
    // under the slides: the layers come before the TransitionSeries
    expect(v.indexOf('name="World 1"')).toBeLessThan(v.indexOf('<TransitionSeries>'))
    const [, from2, , style2] = layer(2)
    expect(Number(from2)).toBe(150)
    // the second still, taken at stop 1, starts one stop to the right and fades in over the move
    const x2 = part(style2!, 4)
    expect(x2[0]).toEqual([150, 1280])
    expect(x2.find(([f]) => f === 180)).toEqual([180, 0])
    const fade = points(/opacity: (interpolate\([^)]*\))/.exec(style2!)![1]!)
    expect(fade[0]).toEqual([150, 0])
    expect(fade.find(([f]) => f === 180)).toEqual([180, 1])
    // the first still leaves to the left over the same frames
    const x1 = part(layer(1)[3]!, 4)
    expect(x1.find(([f]) => f === 150)![1]).toBe(0)
    expect(x1.at(-1)).toEqual([180, -1280])
    expect(p.files.has('public/media/world-1.png')).toBe(true)
    expect(p.leftOut).toEqual([])
    expect(typecheck(p.files)).toEqual([])
  })

  it('zoom reveal fades the stop’s elements in as the camera arrives', async () => {
    const doc = deck([
      page([createText({ text: 'A' })]),
      page([
        createText({ text: 'Title', role: 'title' }),
        createText({ text: 'Body', opacity: 0.5 }),
      ]),
    ])
    doc.flyThrough = {
      kind: 'strip',
      theme: 'meadow',
      stops: { [doc.pages[1]!.id]: { duration: 1000, ease: 'linear', reveal: true } },
    }
    const plan = planVideo(doc, { pages: [0, 1], perPage: 5000 })
    const [title, body] = doc.pages[1]!.elements
    const p = write(doc, { planes: await flyThroughPlanes(plan.flyThrough!) })
    const s2 = file(p, 'src/scenes/Scene2.tsx')
    const line = (id: string) => s2.split('\n').find((l) => l.includes(`data-el-id={"${id}"}`))!
    // shown whole from a tenth of a move away, gone from half a move: by the camera, not a clock
    // of its own half opacity
    const shares = points(/opacity: \(0\.5\) \* (interpolate\([^)]*\))/.exec(line(body!.id))![1]!)
    expect(shares[0]).toEqual([0, 0])
    expect(shares.find(([f]) => f === 15)![1]).toBe(0)
    expect(shares.find(([f]) => f >= 27)![1]).toBe(1)
    expect(line(title!.id)).not.toContain('opacity: interpolate')
    expect(p.leftOut.map((l) => l.what)).not.toContain('reveal')
    expect(typecheck(p.files)).toEqual([])
  })

  it("a fly-through deck's world stills land in public/media", async () => {
    const { exportRemotion } = await import('./index')
    const { blob } = await exportRemotion(stripDeck())
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const worlds = Object.keys(files).filter((f) => f.startsWith('public/media/world-'))
    expect(worlds.length).toBeGreaterThan(0)
    const scene = strFromU8(files['src/scenes/Scene1.tsx']!)
    expect(scene).toMatch(/staticFile\("media\/world-\d+\.\w+"\)/)
    expect(scene).not.toContain('data:image')
  })

  it("a flat canvas deck's world stills are the layer under its slides", async () => {
    const { exportRemotion } = await import('./index')
    const doc = stripDeck()
    doc.flyThrough = {
      kind: 'canvas',
      layers: [{ colors: ['#123'] }],
      stops: { [doc.pages[1]!.id]: { duration: 1000, ease: 'linear' } },
    }
    const { blob, leftOut } = await exportRemotion(doc)
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const video = strFromU8(files['src/Video.tsx']!)
    expect(video).toMatch(/name="World 1">\s*<Img src=\{staticFile\("media\/world-1\.\w+"\)\}/)
    expect(Object.keys(files).some((f) => f.startsWith('public/media/world-1.'))).toBe(true)
    expect(strFromU8(files['src/scenes/Scene1.tsx']!)).not.toContain('media/world-')
    expect(leftOut).toEqual([])
  })

  it('without the kind planes a fly-through deck cuts and is listed', () => {
    const p = write(stripDeck())
    expect(file(p, 'src/Video.tsx')).not.toContain('TransitionSeries')
    expect(p.leftOut).toEqual([{ id: 'fly-through', name: 'Fly-through', what: 'flythrough' }])
  })
})
