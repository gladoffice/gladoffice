// SPDX-License-Identifier: Apache-2.0
import {
  holdsParagraphs,
  type Block,
  type EditorSaveBlock,
  type SdtShell,
} from '@gladoffice/docx-engine'

/** where a block of a content control over several blocks stands among the saved blocks */
export interface GroupEmit {
  at: number
  idx: number
}

/** the groups whose tags cannot stay on the blocks they came with: a block moved over another of
 *  its control, or controls that would close in the wrong order */
export function movedGroups(groups: Map<number, GroupEmit[]>): Set<number> {
  const spans = [...groups].map(([group, emits]) => ({
    group,
    emits,
    first: emits[0].at,
    last: emits[emits.length - 1].at,
  }))
  const moved = new Set<number>()
  for (const a of spans) {
    if (a.emits.some((emit, i) => i > 0 && emit.idx < a.emits[i - 1].idx)) moved.add(a.group)
    for (const b of spans) {
      if (a.first < b.first && b.first < a.last && a.last < b.last) moved.add(a.group).add(b.group)
    }
  }
  return moved
}

/**
 * The tags to write before and after each block of these groups. Every control, a nested one too,
 * opens at its first block that is left and closes no sooner than its last, with what stands
 * between them inside. Other markup between the blocks (a bookmark's ends) keeps its order.
 */
export function groupTags(emits: GroupEmit[], members: Block[]) {
  const tags = [...emits]
    .sort((a, b) => a.at - b.at)
    .map((emit) => ({ ...emit, openXml: '', closeXml: '', before: '', after: '' }))
  const byIdx = new Map(members.map((block) => [block.docxIndex!, block]))
  const levelsOf = (idx: number) =>
    (byIdx.get(idx)?.sdtShells ?? []).map((level) => ({
      level,
      key: `${level.openBlock}:${level.openOffset}`,
    }))

  const cuts = new Map<number, Map<number, number>>()
  const cut = (block?: number, offset?: number, xml = '') => {
    if (block === undefined || offset === undefined) return
    if (!cuts.has(block)) cuts.set(block, new Map())
    cuts.get(block)!.set(offset, xml.length)
  }
  for (const idx of byIdx.keys()) {
    for (const { level } of levelsOf(idx)) {
      cut(level.openBlock, level.openOffset, level.openXml)
      cut(level.closeBlock, level.closeOffset, level.closeXml)
    }
  }
  const otherMarkup = (idx: number, from: number, to: number) => {
    const xml = byIdx.get(idx)!.originalXml ?? ''
    let out = ''
    let pos = from
    for (const [offset, length] of [...(cuts.get(idx) ?? [])].sort((a, b) => a[0] - b[0])) {
      if (offset < from || offset >= to) continue
      out += xml.slice(pos, offset)
      pos = offset + length
    }
    return out + xml.slice(pos, to)
  }
  const inFile = [...byIdx.keys()].sort((a, b) => a - b)
  for (const group of new Set(members.map((block) => block.sdtShell!.group))) {
    const places = tags.filter((tag) => byIdx.get(tag.idx)!.sdtShell!.group === group)
    const left = new Set(places.map((tag) => tag.idx))
    let passed = 0
    for (const idx of inFile) {
      const { originalXml, sdtShell } = byIdx.get(idx)!
      if (sdtShell!.group !== group) continue
      const end = originalXml?.length ?? 0
      const before = otherMarkup(idx, 0, sdtShell!.openXml.length)
      const after = otherMarkup(idx, end - sdtShell!.closeXml.length, end)
      if (left.has(idx)) {
        places[passed].before += before
        places[passed++].after += after
      } else if (passed) places[passed - 1].after += before + after
      else places[0].before += before + after
    }
  }

  const lastPlace = new Map<string, number>()
  tags.forEach((tag, i) => levelsOf(tag.idx).forEach(({ key }) => lastPlace.set(key, i)))
  const open: Array<{ level: SdtShell; key: string }> = []
  tags.forEach((tag, i) => {
    for (const entry of levelsOf(tag.idx)) {
      if (open.some(({ key }) => key === entry.key)) continue
      open.push(entry)
      tag.openXml += entry.level.openXml
    }
    tag.openXml += tag.before
    tag.closeXml = tag.after
    while (open.length && lastPlace.get(open[open.length - 1].key)! <= i)
      tag.closeXml += open.pop()!.level.closeXml
  })
  return tags
}

/** The saved blocks `from` to `to` that Enter made of one opened paragraph, with what stands between. */
export interface Halves {
  idx: number
  from: number
  to: number
}

/** the halves of a paragraph split in this control stand in the one; of one that holds a single
 *  paragraph each has its own */
export const isRoundHalves = (shell: SdtShell | undefined): boolean =>
  !!shell &&
  (shell.group !== undefined ||
    holdsParagraphs(shell.openXml.slice(shell.openXml.lastIndexOf('<w:sdtPr'))))

/**
 * Puts a control round all halves of its paragraph: the half that is the original brings the tags.
 */
export function shellRoundHalves(
  saveBlocks: EditorSaveBlock[],
  { from, to }: Halves,
  at: number | undefined,
  { originalXml, sdtShell }: Block,
): void {
  if (from === to || at === undefined || at < from || at > to || !originalXml || !sdtShell) return
  const holder = saveBlocks[at]!
  let openXml: string
  let closeXml: string
  if (holder.kind === 'generated') {
    openXml = holder.block.sdtShell?.openXml ?? ''
    closeXml = holder.block.sdtShell?.closeXml ?? ''
    delete holder.block.sdtShell
  } else {
    if (holder.kind !== 'original' && holder.kind !== 'xml') return
    const xml = holder.kind === 'xml' ? holder.xml : originalXml
    const bare = originalXml.slice(
      sdtShell.openXml.length,
      originalXml.length - sdtShell.closeXml.length,
    )
    const start = xml.indexOf(bare)
    if (start < 0) return
    openXml = xml.slice(0, start)
    closeXml = xml.slice(start + bare.length)
    saveBlocks[at] =
      holder.kind === 'xml' ? { ...holder, xml: bare } : { ...holder, kind: 'xml', xml: bare }
  }
  const wrap = (end: number, open: string, close: string) => {
    const block = saveBlocks[end]!
    if (block.kind === 'xml') block.xml = open + block.xml + close
    else if (block.kind === 'generated') {
      const own = block.block.sdtShell
      block.block.sdtShell = {
        ...sdtShell,
        openXml: open + (own?.openXml ?? ''),
        closeXml: (own?.closeXml ?? '') + close,
      }
    }
  }
  wrap(from, openXml, '')
  wrap(to, '', closeXml)
}
