// SPDX-License-Identifier: Apache-2.0
// Every deck of fixtures/slides, and of the directories CORPUS_DIRS names: a save without an edit
// gives back the bytes of every part, and a slide given an animation, a narration or a
// transition has its children in the schema's order.
import { readdirSync, readFileSync } from 'node:fs'
import { delimiter, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { XMLParser } from 'fast-xml-parser'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import {
  addNarration,
  openPptx,
  patchSlideXml,
  PPTX_ZIP_LIMITS,
  savePptx,
  setSlideAnimations,
  setSlideTransition,
  type OpenedPptx,
} from '../../src/glad'

const dirs = [
  fileURLToPath(new URL('../../../../fixtures/slides', import.meta.url)),
  ...(process.env.CORPUS_DIRS ?? '').split(delimiter).filter(Boolean),
]
const decks = dirs.flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.pptx$/i.test(name))
    .map((name) => join(dir, name)),
)

type Node = Record<string, Node[]> & { ':@'?: unknown }
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false })
const nameOf = (node: Node) => Object.keys(node).find((key) => key !== ':@')!
const SLIDE = ['p:cSld', 'p:clrMapOvr', 'p:transition', 'p:timing', 'p:extLst']

/** What is wrong with the order of a slide's children; '' when it is the schema's */
function disorder(xml: string): string {
  const own = (nodes: Node[]): string[] =>
    nodes.map((node) => {
      const name = nameOf(node)
      const choice = name === 'mc:AlternateContent' && node[name]![0]
      return choice ? nameOf(choice[nameOf(choice)]![0]!) : name
    })
  const sld = (parser.parse(xml) as Node[]).find((node) => node['p:sld'])!['p:sld']!
  const names = own(sld)
  const ranks = names.map((name) => SLIDE.indexOf(name))
  if (ranks.some((rank, i) => rank < 0 || (i > 0 && rank <= ranks[i - 1]!))) return names.join(' ')
  const cSld = own(sld.find((node) => node['p:cSld'])!['p:cSld']!)
  return cSld.some((name) => SLIDE.includes(name) && name !== 'p:extLst') ? cSld.join(' ') : ''
}

const wave = { bytes: new Uint8Array(200), ext: 'wav', durationMs: 1000 }
const WRITERS: Record<string, (opened: OpenedPptx, index: number) => unknown> = {
  animation: ({ deck }, i) => {
    const xml = deck.slides[i]!.elements[0]?.anchor.originalXml ?? ''
    const spid = Number(/<p:cNvPr\b[^>]*\bid="(\d+)"/.exec(xml)?.[1])
    if (spid)
      setSlideAnimations(deck.slides[i]!, [
        { spid, effect: 'fade', trigger: 'onClick', durationMs: 500, delayMs: 0 },
      ])
  },
  narration: (opened, i) => addNarration(opened, i, wave),
  transition: ({ deck }, i) => setSlideTransition(deck.slides[i]!, 'fade'),
}

const parts = async (bytes: Uint8Array) => {
  const { files } = await JSZip.loadAsync(bytes)
  const names = Object.keys(files).filter((name) => !files[name]!.dir)
  return new Map(
    await Promise.all(names.map(async (n) => [n, await files[n]!.async('nodebuffer')] as const)),
  )
}

async function changedParts(bytes: Uint8Array, opened: OpenedPptx): Promise<string[]> {
  const [was, now] = [await parts(bytes), await parts(await savePptx(opened))]
  return [...new Set([...was.keys(), ...now.keys()])].filter(
    (name) => !(was.has(name) && now.has(name) && was.get(name)!.equals(now.get(name)!)),
  )
}

/** one line for each fault of a deck; a deck the engine refuses has none */
async function faults(file: string): Promise<string[]> {
  const bytes = readFileSync(file)
  if (bytes.length > PPTX_ZIP_LIMITS.maxTotalBytes) return []
  const opened = await openPptx(bytes).catch(() => null)
  if (!opened) return []
  const out = (await changedParts(bytes, opened)).map((name) => `${name} changed`)
  for (const [writer, write] of Object.entries(WRITERS)) {
    const edited = await openPptx(bytes)
    for (const i of edited.deck.slides.keys()) {
      write(edited, i)
      const after = disorder(patchSlideXml(edited.deck.slides[i]!))
      if (after) out.push(`slide ${i + 1}, ${writer}: ${after}`)
    }
  }
  return out
}

it('a part another program wrote its own way keeps its bytes until it is edited', async () => {
  const zip = await JSZip.loadAsync(readFileSync(decks.find((d) => d.endsWith('05-charts.pptx'))!))
  const rewrite = async (name: string, change: (xml: string) => string) => {
    const xml = await zip.file(name)!.async('string')
    zip.file(name, change(xml))
    expect(change(xml)).not.toBe(xml)
  }
  const otherPrefix = (xml: string) => xml.replace(/(<\/?|xmlns:)a\b(?=[:=])/g, '$1ns0')
  await rewrite('ppt/theme/theme1.xml', otherPrefix)
  await rewrite('ppt/slides/slide1.xml', otherPrefix)
  await rewrite('[Content_Types].xml', (xml) =>
    xml.replace('</Types>', '<Override PartName="/ppt/none.xml" ContentType="a/b"/></Types>'),
  )
  const bytes = await zip.generateAsync({ type: 'nodebuffer' })
  expect(await changedParts(bytes, await openPptx(bytes))).toEqual([])

  const opened = await openPptx(bytes)
  setSlideTransition(opened.deck.slides[0]!, 'fade')
  expect(await changedParts(bytes, opened)).toEqual(['ppt/slides/slide1.xml'])
  expect(patchSlideXml(opened.deck.slides[0]!)).toMatch(/<a:/)
})

it('a save writes back what nobody edited, and a written slide is in order', async () => {
  const found: string[] = []
  for (const file of decks)
    for (const fault of await faults(file).catch((e: Error) => [e.message]))
      found.push(`${relative(process.cwd(), file)}: ${fault}`)
  expect(found).toEqual([])
}, 1_800_000)
