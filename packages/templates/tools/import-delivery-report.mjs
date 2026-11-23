// SPDX-License-Identifier: MIT
/** The REPORT.md of tools/import-delivery.mjs (IMPORT.md) and the deco count it records. */
import { basename } from 'node:path'

/** the elements of template `t` that carry a deco kind */
export function countDeco(t) {
  let n = 0
  const visit = (els) => {
    for (const el of els ?? []) {
      if (el.deco) n++
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of t.pages) visit(p.elements)
  return n
}

/** REPORT.md of the import: `stepNames` in order, the state and the model work left */
export function reportMarkdown(state, work, unsureCount, templates, stepNames) {
  const ids = state.newIds ?? []
  const byCat = {}
  for (const t of templates) byCat[t.category] = (byCat[t.category] ?? 0) + 1
  const lines = []
  const L = (s = '') => lines.push(s)
  L(`# Import of Dot's deliveries ${state.deliveries.map((d) => d.label).join(', ')}`)
  L()
  L(
    `Base commit reported by Dot: ${[...new Set(state.deliveries.map((d) => d.baseCommit))].join(', ')}`,
  )
  L()
  L('## Steps')
  L()
  L('| step | status | time | result |')
  L('| --- | --- | ---: | --- |')
  for (const name of stepNames.filter((n) => n !== 'report')) {
    const s = state.steps[name]
    L(
      `| ${name} | ${s?.status ?? 'not run'} | ${s?.ms !== undefined ? `${(s.ms / 1000).toFixed(1)} s` : ''} | ${(s?.note ?? '').replace(/\n/g, ' ').replace(/\|/g, '/')} |`,
    )
  }
  L()
  L(`## Templates: ${ids.length}`)
  L()
  L(
    Object.entries(byCat)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', '),
  )
  L()
  if (state.collisions?.length) {
    L(`## Collisions (not imported): ${state.collisions.length}`)
    L()
    for (const c of state.collisions) L(`- ${c}`)
    L()
  }
  const relaid = Object.entries(state.relaid ?? {})
  const conflicts = state.relayoutConflicts ?? []
  if (relaid.length || conflicts.length) {
    L(`## Relaid templates: ${relaid.length}`)
    L()
    L(
      "Dot's new layout of the listed pages. `overwritten`: ours was the base or a version Dot delivered; `merged`: Dot's pages taken where ours still equalled the base; `same`: ours was Dot's already.",
    )
    L()
    L('| template | delivery | how | pages changed |')
    L('| --- | --- | --- | --- |')
    for (const [id, r] of relaid.sort(([a], [b]) => a.localeCompare(b)))
      L(`| ${id} | ${r.delivery} | ${r.how} | ${r.pagesChanged.join(', ')} |`)
    L()
    L(`Pages relaid: ${relaid.reduce((n, [, r]) => n + r.pagesChanged.length, 0)}`)
    L()
    if (conflicts.length) {
      L(`### Conflicts (not written): ${conflicts.length}`)
      L()
      L(
        'Ours changed what Dot relaid since the base; merge by hand (base: the base commit, theirs: the unpacked delivery, ours: the repository).',
      )
      L()
      for (const c of conflicts) L(`- ${c.id} (${c.delivery}): ${c.conflicts.join('; ')}`)
      L()
    }
    if (state.sizes) {
      L('### Translation sizes (`translations.mjs check --fix-sizes`, Chromium)')
      L()
      for (const [lang, r] of Object.entries(state.sizes))
        L(
          `- ${lang}: ${r.templates} template(s), ${r.set} size(s) set, ${r.overflow} text(s) still overflow`,
        )
      for (const line of state.sizesOverflow ?? []) L(`  - ${line}`)
      L()
    }
  }
  const cutouts = state.restyle?.cutouts ?? []
  if (cutouts.length) {
    L(`## Cut-outs for us to make: ${cutouts.length}`)
    L()
    L(
      "Dot's report section 需要 Tom 抠图: the template already places the picture where its cut-out goes (IMAGES.md §13). Cut it out (`tools/images/cutout.mjs <picture> --place <template>:<element>:<page number>`), then point the element at the cut-out.",
    )
    L()
    L('| template | page | element | picture | Dot wrote |')
    L('| --- | --- | --- | --- | --- |')
    for (const c of cutouts)
      L(
        `| ${c.template} | ${c.page ?? ''} | ${c.element ?? ''} | ${c.picture ?? ''} | ${c.line.replace(/\s*[|\t]\s*/g, ' / ')} |`,
      )
    L()
  }
  const replacing = state.deliveries.filter((d) => d.replaces?.length)
  if (replacing.length) {
    L('## Corrections: templates a later delivery of the batch replaces')
    L()
    L('Applied in delivery order; the last version is imported and matches the ledger.')
    L()
    for (const d of replacing)
      L(
        `- ${d.label}: ${d.replaces.length}: ${d.replaces.map((r) => basename(r, '.json')).join(', ')}`,
      )
    L()
  }
  const old = ids.filter((id) => state.authorFixed.includes(id) || !state.decoBefore[id])
  L('## Old and new standard')
  L()
  L(`- Author rewritten to the <model> <effort> format: ${state.authorFixed.length}`)
  L(
    `- Delivered without any deco kind (deco inferred here): ${ids.filter((id) => !state.decoBefore[id]).length}`,
  )
  L(`- Old standard by either sign: ${old.length}`)
  L(`- Unsure deco kinds for the review job: ${unsureCount} (deco-unsure.jsonl)`)
  L()
  const rows = state.restyle?.notRestylable ?? {}
  L(`## Partly restylable: ${Object.keys(rows).length}`)
  L()
  L(
    "Recorded in not-restylable.json (template → reasons); Dot's list also joins partly-restylable.json.",
  )
  L(
    'Pictures of the templates Dot listed are in library-exclude.pending.json for the picture library.',
  )
  L()
  for (const [id, why] of Object.entries(rows).sort()) L(`- ${id}: ${why.join('; ')}`)
  L()
  const hints = state.bakedHints ?? {}
  L(`## Prompts that mention a frame, border, ornament or texture: ${Object.keys(hints).length}`)
  L()
  L('A hint for review only (words in non-negated prompt sentences), not a verdict.')
  L()
  for (const [id, words] of Object.entries(hints).sort()) L(`- ${id}: ${words.join(', ')}`)
  L()
  const r = state.restyle ?? {}
  L('## Picture subjects')
  L()
  L(`- From the report's 配图主题 section: ${r.subjects?.length ?? 0} (picture-subjects.tsv)`)
  L(
    `- Generated pictures without a Subject: sentence: ${r.noSubject?.length ?? 0}, of which not in the report: ${r.noSubjectUnlisted?.length ?? 0}`,
  )
  for (const n of (r.noSubjectUnlisted ?? []).slice(0, 200)) L(`  - ${n}`)
  L()
  L('## Model work still to do (model-work.json)')
  L()
  L(`- styles and looks (neither field): ${work.styles.length}`)
  L(`- tags en, then zh and fr: ${work.tags.length}`)
  if (state.deliveredTranslations?.length)
    L(`- translations Dot delivered (no job): ${state.deliveredTranslations.length} file(s)`)
  L(`- language unknown (und): ${work.lang.length}`)
  L(`- deco unsure: ${unsureCount}`)
  L(`- roles render review sample: ${work.rolesSample.length}`)
  L(
    `- translations: ${Object.entries(work.translations)
      .map(([k, v]) => `${k} ${v.length}`)
      .join(', ')}`,
  )
  L(
    '- lexicon: run scripts/lexicon-concepts.mjs after the tags merge; new concepts need terms in every lexicon language',
  )
  L()
  return lines.join('\n') + '\n'
}
