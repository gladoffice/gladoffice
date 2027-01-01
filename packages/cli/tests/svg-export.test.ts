// SPDX-License-Identifier: Apache-2.0
// `gladoffice svg export` (docs/spec/svg-editor.md, Samples, (f)): a frame as PNG or WebP,
// the animation as Lottie JSON or dotLottie.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportFile } from '../src/commands/svg-run'
import { exportSize } from '../src/formats/svg-export'
import { findBrowser } from '../src/formats/diagrams'
import { hostedFontsDir } from '../src/resources'
import type { ParsedArgs } from '../src/args'
import type { CommandContext } from '../src/registry'
import type { Warning } from '../src/result'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

/** an animated drawing made with svg create and svg apply; with `text`, a text layer too */
async function drawing(dir: string, text = false): Promise<string> {
  const path = join(dir, 'ball.svg')
  expect(
    (await cli(['svg', 'create', '--out', path, '--width', '640', '--height', '360'], dir)).code,
  ).toBe(0)
  const ops = [
    { op: 'addEllipse', id: 'ball', cx: 100, cy: 180, rx: 40, ry: 40, fill: '#ff8800' },
    ...(text
      ? [{ op: 'addText', id: 'label', x: 20, y: 40, text: 'Hi', fontFamily: 'Inter' }]
      : []),
    { op: 'setTiming', duration: 1000 },
    {
      op: 'setKeys',
      node: 'ball',
      property: 'x',
      keys: [
        { time: 0, value: 60 },
        { time: 1000, value: 500 },
      ],
    },
  ]
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  const applied = await cli(['svg', 'apply', path, '--ops', join(dir, 'ops.json')], dir)
  expect(applied.code, applied.stderr).toBe(0)
  return path
}

describe('svg export', () => {
  it("svg export writes Lottie and dotLottie as the app's headless export", async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const lottie = await cli(
      ['svg', 'export', path, '--format', 'lottie', '--out', 'out.json'],
      dir,
    )
    expect(lottie.code, lottie.stderr).toBe(0)
    expect(lottie.json().warnings).toBeUndefined()
    const text = readFileSync(join(dir, 'out.json'), 'utf8')
    const json = JSON.parse(text)
    expect(json).toMatchObject({ w: 640, h: 360, op: 30 })
    expect(json.layers.length).toBeGreaterThan(0)
    // the app's file byte for byte: its Lottie JSON, indented by two spaces
    const { exportSvgAs } = await import('@gladoffice/svg/io/headless-export')
    const { openDrawing } = await import('../src/formats/svg')
    const { project } = await openDrawing(new Uint8Array(readFileSync(path)), path)
    const app = await exportSvgAs(project, 'lottie', { name: 'ball', t: (key) => key })
    expect(text).toBe(new TextDecoder().decode(app.bytes))
    expect(text.startsWith('{\n  "')).toBe(true)

    const dot = await cli(
      ['svg', 'export', path, '--format', 'dotlottie', '--out', 'out.lottie'],
      dir,
    )
    expect(dot.code, dot.stderr).toBe(0)
    const files = unzipSync(new Uint8Array(readFileSync(join(dir, 'out.lottie'))))
    // the animation is named from the input file, as the editor names it from its tab
    expect(JSON.parse(strFromU8(files['manifest.json']!)).animations).toEqual([
      expect.objectContaining({ id: 'ball' }),
    ])
    expect(files['animations/ball.json']).toBeDefined()
    // convert's lottie route is the same export
    const routed = await cli(['convert', path, '--to', 'lottie'], dir)
    expect(routed.code, routed.stderr).toBe(0)
    const again = unzipSync(new Uint8Array(readFileSync(join(dir, 'ball.lottie'))))
    expect(Object.keys(again).sort()).toEqual(Object.keys(files).sort())
    expect(strFromU8(again['animations/ball.json']!)).toBe(
      strFromU8(files['animations/ball.json']!),
    )

    // what the Lottie subset leaves out is a result warning; the file is still written
    const other = tempDir()
    const withText = await drawing(other, true)
    const warned = await cli(
      ['svg', 'export', withText, '--format', 'lottie', '--out', 'x.json'],
      other,
    )
    expect(warned.code).toBe(0)
    expect(warned.json().warnings).toEqual([
      expect.objectContaining({
        code: 'lottie_export',
        message: expect.stringMatching(/Text node/),
      }),
    ])
  })

  it('svg export --format optimized writes the same bytes as the dialog', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const done = await cli(
      ['svg', 'export', path, '--format', 'optimized', '--out', 'small.svg'],
      dir,
    )
    expect(done.code, done.stderr).toBe(0)
    const text = readFileSync(join(dir, 'small.svg'), 'utf8')
    expect(text).toContain('@keyframes')
    expect(text).not.toMatch(/gladoffice|data-name/)
    expect(text.length).toBeLessThan(readFileSync(path, 'utf8').length)
    // the Export dialog's optimizer and defaults
    const { optimizedSvg } = await import('@gladoffice/svg/io/svg-optimize')
    const { DEFAULT_OPTIMIZE_OPTIONS } = await import('@gladoffice/svg/io/svg-optimize-options')
    const { openDrawing } = await import('../src/formats/svg')
    const { project } = await openDrawing(new Uint8Array(readFileSync(path)), path)
    expect(text).toBe(await optimizedSvg(project, DEFAULT_OPTIMIZE_OPTIONS))

    // the dialog's option names, as JSON or a JSON file
    const pretty = await cli(
      [
        'svg',
        'export',
        path,
        '--format',
        'optimized',
        '--out',
        'pretty.svg',
        '--svgo',
        '{"pretty": true}',
      ],
      dir,
    )
    expect(pretty.code, pretty.stderr).toBe(0)
    expect(readFileSync(join(dir, 'pretty.svg'), 'utf8')).toMatch(/\n {2}</)
    writeFileSync(join(dir, 'svgo.json'), '{"plugins": {"makeItSmall": true}}')
    const refused = await cli(
      ['svg', 'export', path, '--format', 'optimized', '--out', 'x.svg', '--svgo', 'svgo.json'],
      dir,
    )
    expect(refused.code).not.toBe(0)
    expect(refused.stderr + refused.stdout).toContain('plugins.makeItSmall')

    // convert's svg route is the same export
    const routed = await cli(['convert', path, '--to', 'svg', '--out', 'routed.svg'], dir)
    expect(routed.code, routed.stderr).toBe(0)
    expect(readFileSync(join(dir, 'routed.svg'), 'utf8')).toBe(text)
  })

  it.skipIf(!hostedFontsDir(env))(
    "svg export --text gives the Optimized SVG's text as outlines or with its fonts embedded",
    async () => {
      const dir = tempDir()
      const path = await drawing(dir, true)
      const write = (out: string, ...more: string[]) =>
        cli(['svg', 'export', path, '--format', 'optimized', '--out', out, ...more], dir)
      expect((await write('names.svg')).code).toBe(0)
      expect(readFileSync(join(dir, 'names.svg'), 'utf8')).toMatch(/<text[^>]*>Hi</)
      expect((await write('outline.svg', '--text', 'outline')).code).toBe(0)
      const outline = readFileSync(join(dir, 'outline.svg'), 'utf8')
      expect(outline).not.toMatch(/<text/)
      expect(outline).not.toBe(readFileSync(join(dir, 'names.svg'), 'utf8'))
      expect((await write('embed.svg', '--text', 'embed')).code).toBe(0)
      expect(readFileSync(join(dir, 'embed.svg'), 'utf8')).toMatch(/@font-face/)
      const refused = await write('x.svg', '--text', 'fonts')
      expect(refused.code).not.toBe(0)
      expect(refused.stderr + refused.stdout).toContain('--text fonts is not embed, outline, names')
      // convert's svg route takes it too
      const routed = await cli(
        ['convert', path, '--to', 'svg', '--text', 'outline', '--out', 'routed.svg'],
        dir,
      )
      expect(routed.code, routed.stderr).toBe(0)
      expect(readFileSync(join(dir, 'routed.svg'), 'utf8')).toBe(outline)
      // text no GladOffice font draws keeps its font name, and the answer says so
      expect((await write('a.svg', '--text', 'outline')).json().warnings).toBeUndefined()
      writeFileSync(
        join(dir, 'more.json'),
        JSON.stringify([{ op: 'addText', x: 9, y: 90, text: 'Yo', fontFamily: 'Nope Sans' }]),
      )
      await cli(['svg', 'apply', path, '--ops', join(dir, 'more.json')], dir)
      for (const mode of ['outline', 'embed'])
        expect((await write(`${mode}2.svg`, '--text', mode)).json().warnings).toEqual([
          expect.objectContaining({
            code: 'fonts_not_embedded',
            message: expect.stringMatching(/: Nope Sans$/),
          }),
        ])
    },
  )

  it("convert runs svg export with its options: Lottie JSON, a PDF's time, a frame's size", async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const json = await cli(['convert', path, '--to', 'json', '--out', 'ball.json'], dir)
    expect(json.code, json.stderr).toBe(0)
    expect(JSON.parse(readFileSync(join(dir, 'ball.json'), 'utf8'))).toHaveProperty('layers')
    const pdf = await cli(['convert', path, '--to', 'pdf', '--time', '500'], dir)
    expect(pdf.code, pdf.stderr).toBe(0)
    expect(pdf.json().detail).toMatchObject({ format: 'pdf', time: 500 })
    if (!findBrowser()) return
    const webp = await cli(['convert', path, '--to', 'webp', '--width', '320'], dir)
    expect(webp.code, webp.stderr).toBe(0)
    expect(webp.json().detail).toMatchObject({ format: 'webp', width: 320, height: 180 })
    // the picture formats with no SVG export of their own go through the image editor's
    for (const [to, magic] of [
      ['jpg', 'ffd8'],
      ['tif', '4d4d'],
      ['bmp', '424d'],
    ] as const) {
      const r = await cli(['convert', path, '--to', to, '--width', '320'], dir)
      expect(r.code, r.stderr).toBe(0)
      expect(r.json().detail).toMatchObject({ from: 'svg', width: 320, height: 180 })
      expect(readFileSync(join(dir, `ball.${to}`)).toString('hex', 0, 2)).toBe(magic)
    }
  })

  /** two rectangles, each in an artboard of its own */
  async function icons(dir: string): Promise<string> {
    const path = join(dir, 'icons.svg')
    const board = `fill="none" data-gladoffice-artboard=""`
    writeFileSync(
      path,
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">
        <rect id="a" x="10" y="10" width="40" height="20" stroke="#000" stroke-width="2"/>
        <rect id="b" x="120" y="10" width="30" height="30"/>
        <rect id="Home" width="60" height="60" ${board}/>
        <rect id="Bell" x="100" width="60" height="60" ${board}/>
      </svg>`,
    )
    return path
  }

  it('svg export --ids writes only those layers, cropped to what they draw', async () => {
    const dir = tempDir()
    const path = await icons(dir)
    const svg = await cli(
      ['svg', 'export', path, '--format', 'optimized', '--ids', 'a', '--out', 'a.svg'],
      dir,
    )
    expect(svg.code, svg.stderr).toBe(0)
    const text = readFileSync(join(dir, 'a.svg'), 'utf8')
    expect(text).toMatch(/viewBox="0 0 42 22"/)
    expect(text.match(/<(rect|path)/g)).toHaveLength(1)
    const pdf = await cli(['convert', path, '--to', 'pdf', '--ids', 'b', '--out', 'b.pdf'], dir)
    expect(pdf.code, pdf.stderr).toBe(0)
    expect(pdf.json().detail.pagePt).toEqual({ width: 22.5, height: 22.5 })
    const missing = ['svg', 'export', path, '--format', 'pdf', '--ids', 'x', '--out', 'x.pdf']
    expect((await cli(missing, dir)).json().code).toBe('target_not_found')
    const moving = ['svg', 'export', path, '--format', 'gif', '--ids', 'a', '--out', 'x.gif']
    expect((await cli(moving, dir)).json().code).toBe('invalid_argument')
  })

  it('svg read lists the artboards, and svg export --artboards writes each under its name', async () => {
    const dir = tempDir()
    const path = await icons(dir)
    const { artboards } = (await cli(['svg', 'read', path], dir)).json().detail
    expect(artboards).toMatchObject([
      { name: 'Home', x: 0, y: 0, width: 60, height: 60 },
      { name: 'Bell', x: 100, y: 0, width: 60, height: 60 },
    ])
    const folder = await cli(
      ['svg', 'export', path, '--format', 'optimized', '--artboards', '--out', 'set'],
      dir,
    )
    expect(folder.code, folder.stderr).toBe(0)
    expect(readdirSync(join(dir, 'set')).sort()).toEqual(['Bell.svg', 'Home.svg'])
    expect(readFileSync(join(dir, 'set', 'Bell.svg'), 'utf8')).toMatch(/viewBox="0 0 60 60"/)
    const zip = await cli(['convert', path, '--to', 'pdf', '--artboards', '--out', 'set.pdf'], dir)
    expect(zip.code, zip.stderr).toBe(0)
    expect(Object.keys(unzipSync(readFileSync(join(dir, 'set.zip'))))).toEqual([
      'Home.pdf',
      'Bell.pdf',
    ])
    const both = ['--format', 'pdf', '--artboards', '--ids', 'a', '--out', 'y']
    expect((await cli(['svg', 'export', path, ...both], dir)).json().code).toBe('invalid_argument')
    // only beside the asked output, never in the system's temporary folder
    const inside = await run(
      ['svg', 'export', path, '--format', 'pdf', '--artboards', '--out', 'in', '--json'],
      { cwd: dir, env: { ...env, GLADOFFICE_ALLOWED_ROOTS: dir } },
    )
    expect(inside.code, inside.stderr).toBe(0)
    expect(readdirSync(join(dir, 'in')).sort()).toEqual(['Bell.pdf', 'Home.pdf'])
    expect(readdirSync(dir).filter((name) => name.startsWith('artboard-'))).toEqual([])
    const none = [
      'svg',
      'export',
      join(dir, 'a.svg'),
      '--format',
      'pdf',
      '--artboards',
      '--out',
      'z',
    ]
    writeFileSync(
      join(dir, 'a.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0H9V9"/></svg>',
    )
    expect((await cli(none, dir)).json().code).toBe('target_not_found')
  })

  it('svg export refuses a format its output name does not have', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const wrong = await cli(['svg', 'export', path, '--format', 'png', '--out', 'ball.webp'], dir)
    expect(wrong.code).toBe(1)
    expect(wrong.stderr + wrong.stdout).toMatch(/a png export is a \.png file/)
    const unknown = await cli(['svg', 'export', path, '--format', 'bmp', '--out', 'ball.bmp'], dir)
    expect(unknown.code).toBe(1)
    const two = await cli(
      ['svg', 'export', path, '--format', 'png', '--out', 'a.png', '--width', '10', '--scale', '2'],
      dir,
    )
    expect(two.code).toBe(1)
  })

  it('a frame is sized by width, height or scale, the other side in proportion', () => {
    const artboard = { width: 640, height: 360 }
    expect(exportSize(artboard, { width: 480 })).toEqual({ width: 480, height: 270 })
    expect(exportSize(artboard, { height: 480 })).toEqual({ width: 853, height: 480 })
    expect(exportSize(artboard, { scale: 2 })).toEqual({ width: 1280, height: 720 })
    expect(exportSize(artboard, {})).toEqual(artboard)
  })

  it('a frame hands the browser the pose at its time over the chosen ground', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const calls: { svg: string; width: number; height: number; type: string }[] = []
    const warnings: Warning[] = []
    const ctx: CommandContext = { cwd: dir, env, log: () => {}, warn: (w) => warnings.push(w) }
    const args = (flags: Record<string, string>): ParsedArgs => ({
      positionals: ['export', path],
      flags,
    })
    const fake = () => async (svg: string, width: number, height: number, type: string) => {
      calls.push({ svg, width, height, type })
      return [new Uint8Array([1, 2, 3])]
    }
    await exportFile(
      path,
      args({ format: 'webp', out: 'a.webp', time: '1000', width: '480', background: '#ffffff' }),
      ctx,
      fake,
    )
    expect(calls[0]).toMatchObject({ width: 480, height: 270, type: 'image/webp' })
    expect(calls[0]!.svg).toMatch(/fill="#ffffff"/)
    // at 1000 ms the ball has moved to x = 500 (its centre)
    expect(calls[0]!.svg).toMatch(/cx="500"|translate\(500|500/)
    expect([...readFileSync(join(dir, 'a.webp'))]).toEqual([1, 2, 3])
    // no browser: the reason, and nothing written
    await expect(
      exportFile(path, args({ format: 'png', out: 'b.png' }), ctx, () => null),
    ).rejects.toThrow(/needs Chrome, Chromium or Edge/)
  })

  describe.skipIf(!hostedFontsDir(env))('the fonts of a frame', () => {
    /** the SVG the browser draws for a PNG of `content` */
    async function frame(content: string): Promise<string> {
      const dir = tempDir()
      const path = join(dir, 'words.svg')
      writeFileSync(
        path,
        `<svg xmlns="http://www.w3.org/2000/svg" width="90" height="40">${content}</svg>`,
      )
      const ctx: CommandContext = { cwd: dir, env, log: () => {}, warn: () => {} }
      let drawn = ''
      const fake = () => async (svg: string) => {
        drawn = svg
        return [new Uint8Array([1])]
      }
      const flags = { format: 'png', out: 'words.png' }
      await exportFile(path, { positionals: ['export', path], flags }, ctx, fake)
      return drawn
    }
    const faces = (svg: string, family: string) =>
      [...svg.matchAll(/@font-face\s*\{[^}]*\}/g)].filter(([rule]) => rule.includes(family)).length

    it('a frame carries the GladOffice fonts of its text', async () => {
      const svg = await frame('<text y="30" font-family="Lora">Ab</text>')
      expect(svg).toMatch(/@font-face\{[^}]*Lora[^}]*url\(["']?data:/)
    })

    it("a frame keeps the drawing's own face of a family and adds none of ours", async () => {
      const own = '@font-face{font-family:"Lora";src:url(data:font/woff2;base64,d09GMg==)}'
      const svg = await frame(
        `<style>${own}</style><text y="30" font-family="Lora">Ab</text><text y="20" font-family="Inter">Ab</text>`,
      )
      expect(svg).toContain('d09GMg==')
      expect(faces(svg, 'Lora')).toBe(1)
      expect(faces(svg, 'Inter')).toBeGreaterThan(0)
    })

    it('a frame names the font of a script its text font lacks', async () => {
      const svg = await frame('<text y="30" font-family="Lora, serif">A中文</text>')
      expect(faces(svg, 'Noto Sans SC')).toBeGreaterThan(0)
      expect(svg).toMatch(
        /font-family="Lora, (?:'|&apos;|&#39;)Noto Sans SC(?:'|&apos;|&#39;), serif"/,
      )
    })

    it('--text embed names the font of a script its text font lacks', async () => {
      const dir = tempDir()
      const path = join(dir, 'words.svg')
      writeFileSync(
        path,
        '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="40"><text y="30" font-family="Lora, serif">A中文</text></svg>',
      )
      const ctx: CommandContext = { cwd: dir, env, log: () => {}, warn: () => {} }
      const flags = { format: 'optimized', text: 'embed', out: 'embed.svg' }
      await exportFile(path, { positionals: ['export', path], flags }, ctx)
      const svg = readFileSync(join(dir, 'embed.svg'), 'utf8')
      expect(faces(svg, 'Noto Sans SC')).toBeGreaterThan(0)
      expect(svg).toMatch(/<text[^>]*font-family="Lora, 'Noto Sans SC', serif"/)
      // written once more, it holds no second face or name
      const again = { ...flags, out: 'again.svg' }
      const from = join(dir, 'embed.svg')
      await exportFile(from, { positionals: ['export', from], flags: again }, ctx)
      const second = readFileSync(join(dir, 'again.svg'), 'utf8')
      expect(faces(second, 'Noto Sans SC')).toBe(faces(svg, 'Noto Sans SC'))
      expect(second).toMatch(/<text[^>]*font-family="Lora, 'Noto Sans SC', serif"/)
    })
  })

  it('svg export steps the WebP quality down to fit --max-bytes, then lossless, else fails', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const ctx: CommandContext = { cwd: dir, env, log: () => {}, warn: () => {} }
    const asked: number[][] = []
    // the encoded size at each quality (1: lossless)
    const sizes: Record<number, number> = { 0.8: 50, 0.7: 40, 0.6: 30, 0.5: 25, 1: 20 }
    const fake =
      () => async (_svg: string, _w: number, _h: number, _t: string, q: readonly number[]) => {
        asked.push([...q])
        return q.map((quality) => new Uint8Array(sizes[quality]!))
      }
    const exportWith = (flags: Record<string, string>) =>
      exportFile(path, { positionals: ['export', path], flags }, ctx, fake)

    // without a cap: quality 80 only
    const plain = await exportWith({ format: 'webp', out: 'a.webp' })
    expect(asked.at(-1)).toEqual([0.8])
    expect(plain.detail).toMatchObject({ bytes: 50, quality: 0.8 })
    // the first quality that fits
    const stepped = await exportWith({ format: 'webp', out: 'b.webp', 'max-bytes': '35' })
    expect(asked.at(-1)).toEqual([0.8, 0.7, 0.6, 0.5, 1])
    expect(stepped.detail).toMatchObject({ bytes: 30, quality: 0.6 })
    expect(readFileSync(join(dir, 'b.webp')).length).toBe(30)
    // then lossless
    const lossless = await exportWith({ format: 'webp', out: 'c.webp', 'max-bytes': '22' })
    expect(lossless.detail).toMatchObject({ bytes: 20, quality: 'lossless' })
    // nothing fits: nothing is written, and the message says the smallest
    await expect(exportWith({ format: 'webp', out: 'd.webp', 'max-bytes': '10' })).rejects.toThrow(
      /d\.webp: 20 bytes at the smallest, more than --max-bytes 10; nothing was written/,
    )
    expect(existsSync(join(dir, 'd.webp'))).toBe(false)
    // a PNG has no quality: it fits as it is or fails
    await expect(exportWith({ format: 'png', out: 'e.png', 'max-bytes': '10' })).rejects.toThrow(
      /more than --max-bytes 10/,
    )
    expect(asked.at(-1)).toEqual([0.8])
  })

  it.skipIf(!findBrowser())('svg export draws a frame at a time as PNG and WebP', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const png = await cli(
      [
        'svg',
        'export',
        path,
        '--format',
        'png',
        '--out',
        'f.png',
        '--time',
        '500',
        '--scale',
        '0.5',
      ],
      dir,
    )
    expect(png.code, png.stderr).toBe(0)
    const bytes = readFileSync(join(dir, 'f.png'))
    expect(bytes.subarray(1, 4).toString()).toBe('PNG')
    expect(bytes.readUInt32BE(16)).toBe(320)
    const webp = await cli(
      ['svg', 'export', path, '--format', 'webp', '--out', 'f.webp', '--width', '480'],
      dir,
    )
    expect(webp.code, webp.stderr).toBe(0)
    const head = readFileSync(join(dir, 'f.webp'))
    expect(head.subarray(0, 4).toString()).toBe('RIFF')
    expect(head.subarray(8, 12).toString()).toBe('WEBP')
    // a cap below every lossy quality: the browser's lossless WebP (VP8L) when it fits
    const capped = await cli(
      [
        'svg',
        'export',
        path,
        '--format',
        'webp',
        '--out',
        'g.webp',
        '--width',
        '64',
        '--max-bytes',
        '100000',
      ],
      dir,
    )
    expect(capped.code, capped.stderr).toBe(0)
    expect(capped.json().detail).toMatchObject({ quality: 0.8 })
  })
})
