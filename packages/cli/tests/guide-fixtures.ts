// SPDX-License-Identifier: Apache-2.0
// One fixture file per guide domain for guide-completeness.test.ts: made with the CLI's own create
// commands (or the smallest valid file where a domain has none), holding the ids the guide
// examples name. Test-only. Each domain's builder is its own function: change only yours.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument, PDFName, PDFRef, StandardFonts } from 'pdf-lib'
import { PNG } from 'pngjs'
import { expect } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import { withWavLabels } from '@gladoffice/audio-core/wav-labels'
import { loadCatalog } from '../src/commands/guide-run'
import type { GuideDomain } from '../src/op-catalog'
import { run } from './helpers'

export const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }

interface Fixture {
  /** the CLI command whose `apply` runs the domain's ops */
  command: string
  /** the file to apply to, relative to the fixture folder */
  file: string
  /** placeholder ids the examples use (e_TEXT) → the fixture's real ids */
  ids?: Record<string, string>
  /** groups whose ops need another kind of document: the group → the file their examples apply to */
  groupFiles?: Record<string, string>
  /** ops whose examples need another document: the op → the file its examples apply to */
  opFiles?: Record<string, string>
}

type Cli = (argv: string[], cwd: string) => ReturnType<typeof run>

async function ok(cli: Cli, argv: string[], dir: string): Promise<void> {
  const r = await cli([...argv, '--json'], dir)
  expect(r.code, `${argv.join(' ')}: ${r.stdout}${r.stderr}`).toBe(0)
}

function ops(dir: string, list: unknown[], name = 'setup.json'): string {
  writeFileSync(join(dir, name), JSON.stringify(list))
  return name
}

const halves = (x: number, _y: number, width: number) =>
  x < width / 2 ? [220, 60, 40] : [40, 90, 200]
/** a light blue sky over rough brown land */
const landscape = (x: number, y: number) =>
  y < 80 ? [110 + y, 160 + y / 2, 235] : [70, 75, 35].map((v) => v + ((x * 7919 + y * 104729) % 50))

function png(dir: string, name: string, width: number, height: number, paint = halves): void {
  const p = new PNG({ width, height })
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) p.data.set([...paint(x, y, width), 255], (y * width + x) * 4)
  writeFileSync(join(dir, name), PNG.sync.write(p))
}

async function pdfFile(dir: string, name: string, pages: number, form = false): Promise<void> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++) {
    const page = pdf.addPage([612, 792])
    page.drawText(`Page ${i + 1}`, { x: 72, y: 720, font })
    // what the redaction examples remove
    if (i === 0) page.drawText('Jane Doe', { x: 72, y: 690, font })
    if (i === 2) page.drawText('555-0100', { x: 72, y: 690, font })
    // what the markup examples find
    if (i === 0) page.drawText('Net revenue rose 4%', { x: 72, y: 750, font })
    if (i === 2) page.drawText('A draft figure', { x: 72, y: 750, font })
  }
  if (form) {
    const [first, second] = pdf.getPages()
    const f = pdf.getForm()
    f.createTextField('FullName').addToPage(first!, { x: 72, y: 660, width: 200, height: 20 })
    f.createTextField('Email').addToPage(first!, { x: 72, y: 630, width: 200, height: 20 })
    f.createTextField('Phone').addToPage(first!, { x: 72, y: 600, width: 200, height: 20 })
    f.createCheckBox('Agree').addToPage(first!, { x: 72, y: 570, width: 14, height: 14 })
    const country = f.createDropdown('Country')
    country.addOptions(['France', 'Japan'])
    f.createTextField('City').addToPage(second!, { x: 72, y: 660, width: 200, height: 20 })
    country.addToPage(second!, { x: 72, y: 620, width: 120, height: 20 })
  }
  writeFileSync(join(dir, name), await pdf.save())
}

export const FIXTURES: Record<GuideDomain, (dir: string, cli: Cli) => Promise<Fixture>> = {
  async slides(dir, cli) {
    // the pptx-ops examples name placeholder ids (e_TEXT, e_SHAPE, …): a deck with one element
    // of each kind on slide 0 and a blank slide 1, the placeholders mapped to the ids read back
    png(dir, 'photo.png', 32, 24)
    const box = (x: number, y: number, cx = 1828800, cy = 914400) => ({ x, y, cx, cy })
    await ok(
      cli,
      [
        'create',
        '--type',
        'pptx',
        '--ops',
        ops(dir, [
          {
            op: 'addElement',
            target: { slide: 0 },
            kind: 'textbox',
            offset: box(914400, 685800, 7315200),
            paragraphs: [{ runs: [{ text: 'Acme Corp 2023' }] }],
          },
          { op: 'addElement', target: { slide: 0 }, kind: 'rect', offset: box(914400, 2286000) },
          {
            op: 'addPicture',
            target: { slide: 0 },
            bytes: 'photo.png',
            offset: box(4572000, 2286000),
          },
          {
            op: 'addTable',
            target: { slide: 0 },
            rows: 3,
            cols: 3,
            offset: box(914400, 5029200, 3657600),
          },
          {
            op: 'addElement',
            target: { slide: 0 },
            kind: 'ellipse',
            offset: box(7000000, 2286000, 914400),
          },
          {
            op: 'addElement',
            target: { slide: 0 },
            kind: 'ellipse',
            offset: box(7000000, 3500000, 914400),
          },
          {
            op: 'addChart',
            target: { slide: 0 },
            kind: 'bar',
            categories: ['Q1', 'Q2'],
            series: [{ name: 'Revenue', values: [1, 2] }],
            offset: box(5486400, 4572000, 2743200, 1828800),
          },
          { op: 'addBlankSlide', target: { slide: 0 } },
        ]),
        '--out',
        'deck.pptx',
      ],
      dir,
    )
    type El = { id: string; type: string; name?: string; children?: El[] }
    const read = async () =>
      (await cli(['slides', 'read', 'deck.pptx', '--json'], dir)).json().detail.pages[0]
        .elements as El[]
    const drawn = await read()
    const ellipses = drawn.filter((e) => e.name?.startsWith('Shape') && e.name !== 'Shape 3')
    const smartArt = (layout: string, items: unknown[], y: number) => ({
      op: 'addSmartArt',
      target: { slide: 0 },
      layout,
      items,
      real: true,
      offset: box(914400, y, 7315200),
    })
    await ok(
      cli,
      [
        'slides',
        'apply',
        'deck.pptx',
        '--ops',
        ops(dir, [
          {
            op: 'addConnector',
            target: { slide: 0 },
            from: drawn.find((e) => e.name === 'Shape 3')!.id,
            to: drawn.find((e) => e.type === 'picture')!.id,
          },
          smartArt('process', ['Plan', 'Build'], 7000000),
          smartArt(
            'hierarchy',
            [{ text: 'Head', children: [{ text: 'One' }, { text: 'Two' }] }],
            8000000,
          ),
          { op: 'groupElements', target: { slide: 0 }, els: ellipses.map((e) => e.id) },
        ]),
      ],
      dir,
    )
    const els = await read()
    const text = els.find((e) => e.type === 'text')!.id
    const anim = { op: 'addAnimation', target: { slide: 0, el: text }, effect: 'fade' }
    await ok(
      cli,
      [
        'slides',
        'apply',
        'deck.pptx',
        '--ops',
        ops(dir, [
          anim,
          anim,
          anim,
          { op: 'addComment', target: { slide: 0 }, text: 'A note.', author: 'Reviewer' },
          { op: 'setSlideSize', cx: 9144000, cy: 6858000 },
          { op: 'addSection', atSlideIndex: 0, name: 'Intro' },
          { op: 'addSection', atSlideIndex: 1, name: 'Body' },
          // a second layout, no slide on it, for the layout examples
          { op: 'addLayout', copy: 'Blank', name: 'Quote' },
        ]),
      ],
      dir,
    )
    // `slides read` does not list sections: the id from the file
    const presentation = strFromU8(
      unzipSync(readFileSync(join(dir, 'deck.pptx')))['ppt/presentation.xml']!,
    )
    const sectionId = /<p14:section [^>]*id="([^"]+)"/.exec(presentation)![1]!
    const by = (test: (e: El) => boolean) => els.find(test)!.id
    const group = els.find((e) => e.type === 'group')!
    const [diagram, orgChart] = els.filter((e) => e.type === 'passthrough')
    // formatting of the diagram's own, for resetSmartArt to take off
    const fill = {
      op: 'setFill',
      target: { slide: 0, el: diagram!.id },

      fill: '#C00000',
    }
    await ok(cli, ['slides', 'apply', 'deck.pptx', '--ops', ops(dir, [fill])], dir)
    const ids = {
      e_TEXT: by((e) => e.type === 'text'),
      e_SHAPE: by((e) => e.name === 'Shape 3'),
      e_PICTURE: by((e) => e.type === 'picture'),
      e_LINE: by((e) => e.name?.includes('Connector') === true),
      e_TABLE: by((e) => e.type === 'table'),
      e_CHART: by((e) => e.type === 'chart'),
      e_GROUP: group.id,
      e_DIAGRAM: diagram!.id,
      e_ORGCHART: orgChart!.id,
      e_CHILD: group.children![0]!.id,
      SECTION_ID: sectionId,
    }
    return { command: 'slides', file: 'deck.pptx', ids }
  },

  async docs(dir, cli) {
    writeFileSync(
      join(dir, 'a.md'),
      [
        '# Title',
        '',
        'First paragraph with some words.',
        '',
        'Second paragraph.',
        '',
        '- one',
        '- two',
        '',
        '| a | b |',
        '| - | - |',
        '| 1 | 2 |',
        '| 3 | 4 |',
        '',
        'Last paragraph.',
        '',
      ].join('\n'),
    )
    await ok(cli, ['create', '--type', 'docx', '--from', 'a.md', '--out', 'a.docx'], dir)
    png(dir, 'photo.png', 64, 48)
    return { command: 'docs', file: 'a.docx' }
  },

  async sheets(dir, cli) {
    writeFileSync(
      join(dir, 'table.json'),
      JSON.stringify([
        ['item', 'qty', 'price'],
        ['Apple', 2, 1.5],
        ['Pear', 5, 0.8],
        ['Plum', 3, 2.25],
      ]),
    )
    await ok(cli, ['create', '--type', 'xlsx', '--from', 'table.json', '--out', 'book.xlsx'], dir)
    return { command: 'sheet', file: 'book.xlsx' }
  },

  async design(dir, cli) {
    // a video, so the video group's examples run too; the other groups take it as any design
    await ok(
      cli,
      ['design', 'create', '--blank', '1280x720', '--kind', 'video', '--out', 'd.glad'],
      dir,
    )
    await ok(
      cli,
      [
        'design',
        'apply',
        'd.glad',
        '--ops',
        ops(dir, [
          {
            op: 'addElement',
            page: 0,
            element: {
              type: 'text',
              id: 'title',
              text: 'Title',
              x: 80,
              y: 60,
              width: 600,
              height: 80,
            },
          },
          {
            op: 'addElement',
            page: 0,
            element: { type: 'shape', id: 'box', x: 80, y: 200, width: 300, height: 200 },
          },
          {
            op: 'addElement',
            page: 0,
            element: {
              type: 'text',
              id: 'body',
              text: 'Body text for {{Name}}',
              x: 420,
              y: 200,
              width: 400,
              height: 120,
            },
          },
        ]),
      ],
      dir,
    )
    png(dir, 'photo.png', 64, 48)
    // the fly-through is a deck's (or a website page's): its examples run on a blank deck
    await ok(
      cli,
      ['design', 'create', '--blank', '1920x1080', '--kind', 'deck', '--out', 'deck.glad'],
      dir,
    )
    // the layout ops are a website's or an app's: their examples run on a blank website
    await ok(
      cli,
      ['design', 'create', '--blank', '1440x900', '--kind', 'site', '--out', 'site.glad'],
      dir,
    )
    await ok(
      cli,
      [
        'design',
        'apply',
        'site.glad',
        '--ops',
        ops(dir, [
          {
            op: 'addElement',
            page: 0,
            element: {
              type: 'text',
              id: 'title',
              text: 'Title',
              x: 80,
              y: 60,
              width: 600,
              height: 80,
            },
          },
        ]),
      ],
      dir,
    )
    return {
      command: 'design',
      file: 'd.glad',
      groupFiles: { flyThrough: 'deck.glad', layout: 'site.glad', masters: 'deck.glad' },
    }
  },

  async text(dir) {
    writeFileSync(join(dir, 'a.txt'), ['alpha', 'beta', 'gamma', 'delta', 'epsilon', ''].join('\n'))
    return { command: 'text', file: 'a.txt' }
  },

  async music(dir, cli) {
    await ok(cli, ['music', 'create', '--out', 'song.gladmusic'], dir)
    // the starter's melody is empty: four quarter notes in bars 1 and 2 of section "a"
    const melody = [72, 74, 76, 77, 79, 77, 76, 74].map((pitch) => ({ pitch, dur: { base: 4 } }))
    const clip = { format: 'gladmusic-clip', version: 1, kind: 'notes', events: melody }
    await ok(
      cli,
      [
        'music',
        'apply',
        'song.gladmusic',
        '--ops',
        // two lyric versions, English the shown one, for the lyric examples
        ops(dir, [
          { op: 'paste', section: 'a', bar: 1, clip },
          { op: 'addLyricVersion', lang: 'en' },
          { op: 'addLyricVersion', lang: 'de' },
          { op: 'selectLyricVersion', version: 'en' },
        ]),
      ],
      dir,
    )
    writeFileSync(join(dir, 'tune.abc'), 'X:1\nT:Tune\nM:4/4\nL:1/4\nK:C\nC D E F |\n')
    // transcribeAudio's hum: four sung notes, G4 A4 B4 C5, half a second each
    const rate = 16_000
    const hum = new Float32Array(rate * 2)
    ;[67, 69, 71, 72].forEach((midi, n) => {
      const f = 440 * 2 ** ((midi - 69) / 12)
      for (let i = 0; i < rate * 0.44; i++)
        hum[n * (rate / 2) + i] =
          0.3 * Math.min(1, i / 200) * Math.sin((2 * Math.PI * f * i) / rate)
    })
    writeFileSync(join(dir, 'hum.wav'), writeWav([hum], rate))
    // detectTempo's take: eight sung quarters at 120 BPM
    const take = new Float32Array(rate * 4.5)
    ;[60, 62, 64, 65, 67, 65, 64, 62].forEach((midi, n) => {
      const f = 440 * 2 ** ((midi - 69) / 12)
      for (let i = 0; i < rate * 0.42; i++)
        take[n * (rate / 2) + i] = 0.3 * Math.sin((2 * Math.PI * f * i) / rate)
    })
    const takeWav = writeWav([take], rate)
    writeFileSync(join(dir, 'take.wav'), takeWav)
    // the setReference example describes this very file, so a copied example matches it
    const example = (await loadCatalog('music')).ops.find((e) => e.op === 'setReference')!
    const { hash, size } = JSON.parse(example.examples![0]!) as { hash: string; size: number }
    expect({ hash, size }).toEqual({
      hash: createHash('sha256').update(takeWav).digest('hex'),
      size: takeWav.length,
    })
    return { command: 'music', file: 'song.gladmusic', ids: { 'attachment:0': 'tune.abc' } }
  },

  async '3d'(dir, cli) {
    await ok(
      cli,
      [
        'model3d',
        'create',
        '--out',
        'scene.glb',
        '--ops',
        ops(dir, [
          { op: 'add', id: 'n1', node: { kind: 'primitive', shape: 'box', params: { width: 1 } } },
          {
            op: 'add',
            id: 'n2',
            node: {
              kind: 'primitive',
              shape: 'sphere',
              params: { radius: 0.5 },
              position: [1, 0, 0],
            },
          },
        ]),
      ],
      dir,
    )
    return { command: 'model3d', file: 'scene.glb' }
  },

  async svg(dir, cli) {
    await ok(cli, ['svg', 'create', '--out', 'd.svg', '--width', '800', '--height', '600'], dir)
    await ok(
      cli,
      [
        'svg',
        'apply',
        'd.svg',
        '--ops',
        ops(dir, [
          { op: 'addEllipse', id: 'sun', cx: 600, cy: 120, rx: 60, ry: 60, fill: '#ffcc00' },
          { op: 'addRect', id: 'a', x: 100, y: 100, width: 120, height: 120, fill: '#3366ff' },
          { op: 'addRect', id: 'b', x: 160, y: 160, width: 120, height: 120, fill: '#33aa66' },
          { op: 'addEllipse', id: 'ball', cx: 400, cy: 100, rx: 30, ry: 30, fill: '#ff8800' },
          // a path for the path examples (offsetPath)
          { op: 'addPath', id: 'logo', d: 'M500 400 L560 400 L560 460 Z', fill: '#663399' },
          // two keys for setEasing
          {
            op: 'setKeys',
            node: 'ball',
            property: 'y',
            keys: [
              { time: 0, value: 100 },
              { time: 500, value: 400 },
            ],
          },
          // the mask layer of the mask example
          { op: 'addRect', id: 'fade', x: 0, y: 0, width: 40, height: 40, fill: '#808080' },
          // a picture for traceImage
          {
            op: 'addImage',
            id: 'photo',
            href: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
            x: 0,
            y: 0,
            width: 40,
            height: 40,
          },
          // a leg for the bones examples: hip, thigh and shin (addIk makes the foot)
          { op: 'addBone', id: 'hip', from: { x: 400, y: 300 } },
          {
            op: 'addBone',
            id: 'thigh',
            parent: 'hip',
            from: { x: 400, y: 300 },
            to: { x: 400, y: 380 },
          },
          {
            op: 'addBone',
            id: 'shin',
            parent: 'thigh',
            from: { x: 400, y: 380 },
            to: { x: 400, y: 460 },
          },
        ]),
      ],
      dir,
    )
    // applyMotion needs a rigged library asset (the asset checker's fixture)
    writeFileSync(
      join(dir, 'person.svg'),
      readFileSync(
        join(
          import.meta.dirname,
          '../../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg',
        ),
      ),
    )
    // importVector reads an Illustrator file by its PDF part
    await pdfFile(dir, 'logo.ai', 1)
    return { command: 'svg', file: 'd.svg', opFiles: { applyMotion: 'person.svg' } }
  },

  async audio(dir, cli) {
    const rate = 8000
    const tone = new Float32Array(20 * rate)
    for (let i = 0; i < tone.length; i++) tone[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / rate)
    // one label for the label examples (setLabel l1)
    const labels = [{ id: 'l1', at: 2 * rate, end: 4 * rate, text: 'Intro' }]
    writeFileSync(join(dir, 'a.wav'), withWavLabels(writeWav([tone, tone.slice()], rate), labels))
    writeFileSync(join(dir, 'music.wav'), writeWav([tone.slice(0, 5 * rate)], rate))
    // a project with a second track, and a score to put in its place
    const music = ops(dir, [{ op: 'addTrack', name: 'Music', file: 'music.wav' }])
    await ok(cli, ['audio', 'apply', 'a.wav', '--ops', music, '--out', 'mix.gladaudio'], dir)
    await ok(cli, ['music', 'create', '--out', 'song.gladmusic'], dir)
    return {
      command: 'audio',
      file: 'a.wav',
      opFiles: { replaceSound: 'mix.gladaudio', setTrackCurve: 'mix.gladaudio' },
    }
  },

  async subtitles(dir) {
    // the examples name cues 3, 7, 12 and 310, a text to split and a word to replace
    const texts: Record<number, string> = {
      3: 'The colour of the sky',
      7: 'I never said that. Not once.',
    }
    const clock = (s: number) => `${new Date(s * 1000).toISOString().slice(11, 19)},000`
    const cues = Array.from({ length: 310 }, (_, i) => {
      const start = clock((i + 1) * 8)
      return `${i + 1}\n${start} --> ${clock((i + 1) * 8 + 4)}\n${texts[i + 1] ?? `Line ${i + 1}`}\n`
    })
    writeFileSync(join(dir, 'film.srt'), cues.join('\n'))
    return { command: 'subtitles', file: 'film.srt' }
  },

  async image(dir, cli) {
    png(dir, 'photo.png', 1280, 960)
    png(dir, 'logo.png', 64, 64)
    png(dir, 'landscape.png', 160, 120, landscape)
    // three layers over the picture, for distributeLayers
    const shape = { op: 'shapeLayer', shape: 'rectangle', y: 10, width: 80, height: 80 }
    const layers = ops(
      dir,
      [10, 200, 900].map((x) => ({ ...shape, x })),
    )
    await ok(cli, ['image', 'apply', 'photo.png', '--ops', layers, '--out', 'layers.psd'], dir)
    return {
      command: 'image',
      file: 'photo.png',
      // newImage makes a file that does not exist yet
      opFiles: {
        newImage: 'new.png',
        distributeLayers: 'layers.psd',
        replaceSky: 'landscape.png',
      },
    }
  },

  async pdf(dir, cli) {
    await pdfFile(dir, 'doc.pdf', 8, true)
    await pdfFile(dir, 'appendix.pdf', 2)
    await pdfFile(dir, 'cover.pdf', 1)
    // a Redact mark saved in the file, for pdf_redactions_apply
    await pdfFile(dir, 'marked.pdf', 1)
    const marked = await PDFDocument.load(readFileSync(join(dir, 'marked.pdf')))
    const rect = [70, 685, 140, 702]
    const mark = marked.context.obj({ Type: 'Annot', Subtype: 'Redact', Rect: rect })
    marked.getPage(0).node.addAnnot(marked.context.register(mark))
    writeFileSync(join(dir, 'marked.pdf'), await marked.save())
    // two figures without alternative text, numbered as pdf_accessibility_set's example has them
    const figures = await PDFDocument.create()
    const { context } = figures
    const page = figures.addPage([612, 792])
    const drawn =
      '/Figure <</MCID 0>> BDC 0 0 9 9 re f EMC /Figure <</MCID 1>> BDC 9 9 9 9 re f EMC'
    page.node.set(PDFName.of('Contents'), context.register(context.flateStream(drawn)))
    const [root, one, two] = [context.nextRef(), PDFRef.of(42), PDFRef.of(57)]
    for (const [ref, K] of [
      [one, 0],
      [two, 1],
    ] as const)
      context.assign(ref, context.obj({ S: 'Figure', P: root, Pg: page.ref, K }))
    context.assign(root, context.obj({ Type: 'StructTreeRoot', K: [one, two] }))
    figures.catalog.set(PDFName.of('StructTreeRoot'), root)
    writeFileSync(join(dir, 'figures.pdf'), await figures.save())
    // a heading and a line with a bold end, as pdf_texts_write's example has them
    const texts = await PDFDocument.create()
    const [plain, bold] = [
      await texts.embedFont('Helvetica'),
      await texts.embedFont('Helvetica-Bold'),
    ]
    const sheet = texts.addPage([612, 792])
    sheet.drawText('Annual report', { x: 72, y: 700, size: 20, font: plain })
    sheet.drawText('See ', { x: 72, y: 600, size: 12, font: plain })
    const x = 72 + plain.widthOfTextAtSize('See ', 12)
    sheet.drawText('the table', { x, y: 600, size: 12, font: bold })
    writeFileSync(join(dir, 'texts.pdf'), await texts.save())
    // the pictures the signature, watermark and background examples name
    png(dir, 'signature.png', 200, 60)
    png(dir, 'logo.png', 64, 64)
    png(dir, 'paper.png', 64, 64)
    // a note, a rectangle and a watermark for the examples that change or remove them
    await ok(
      cli,
      [
        'pdf',
        'apply',
        'doc.pdf',
        '--out',
        'annotated.pdf',
        '--ops',
        ops(dir, [
          {
            op: 'pdf_notes_add',
            page: 2,
            rect: { left: 500, bottom: 700, right: 520, top: 720 },
            contents: 'Why?',
          },
          {
            op: 'pdf_shape_add',
            page: 1,
            shape: 'rectangle',
            rect: { left: 72, bottom: 600, right: 300, top: 700 },
          },
          { op: 'pdf_watermark_add', text: 'DRAFT' },
        ]),
      ],
      dir,
    )
    const read = (
      await cli(['pdf', 'read', 'annotated.pdf', '--with', 'notes,decorations', '--json'], dir)
    ).json().detail
    // an attached file for the save and remove examples
    writeFileSync(join(dir, 'data.csv'), 'a,b\n1,2\n')
    await ok(
      cli,
      [
        'pdf',
        'apply',
        'doc.pdf',
        '--out',
        'attached.pdf',
        '--ops',
        ops(dir, [{ op: 'pdf_attachment_add', file: 'data.csv' }], 'attach.json'),
      ],
      dir,
    )
    const named = (page: number) => read.notes.find((n: { page: number }) => n.page === page).name
    const annotated = Object.fromEntries(
      [
        'pdf_notes_reply',
        'pdf_annotation_remove',
        'pdf_annotation_update',
        'pdf_decoration_remove',
      ].map((op) => [op, 'annotated.pdf']),
    )
    return {
      command: 'pdf',
      file: 'doc.pdf',
      opFiles: {
        pdf_redactions_apply: 'marked.pdf',
        pdf_accessibility_set: 'figures.pdf',
        pdf_texts_write: 'texts.pdf',
        pdf_extract: 'attached.pdf',
        pdf_attachment_remove: 'attached.pdf',
        ...annotated,
      },
      ids: { 'note-1': named(2), 'square-1': named(1), 'decoration-1': read.decorations[0].id },
    }
  },
}
