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
import { renderPageMarkup } from '../html/render'
import { REACT_VERSION, REMOTION_VERSION, writeRemotion, zipRemotion } from './write'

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
    expect(pkg.dependencies).toEqual({
      '@remotion/cli': REMOTION_VERSION,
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
      ...v.matchAll(/<Sequence from=\{(\d+)\} durationInFrames=\{(\d+)\} name="Scene \d"/g),
    ]
    // the first scene stays under the second's 500 ms transition
    expect(scenes.map((m) => [Number(m[1]), Number(m[2])])).toEqual([
      [0, 105],
      [90, 120],
    ])
    expect(v).toContain('<Scene1 />')
    expect(v).toContain("import { Scene2 } from './scenes/Scene2'")
    // the fade transition plays on the incoming scene
    expect(file(p, 'src/scenes/Scene2.tsx')).toMatch(
      /<AbsoluteFill style=\{\{ overflow: 'hidden', opacity: interpolate\(frame, \[0, [^\]]*15\], \[0, [^\]]*1\], CLAMP\) \}\}>/,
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
