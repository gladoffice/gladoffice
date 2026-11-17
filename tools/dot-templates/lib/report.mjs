// SPDX-License-Identifier: Apache-2.0
/**
 * The per-batch report of a Dot T import (packages/templates/IMPORT.md, Package T, Report):
 * what was refused and why, each template's picture fills and stand-ins, the redos'
 * decisions and the contact sheets. Pure: returns Markdown.
 */

const list = (xs) => (xs.length ? xs.map((x) => `  - ${x}`).join('\n') : '  - none')

export function reportMarkdown(r) {
  const out = [`# Dot templates ${r.label} (${r.series}${r.dryRun ? ', dry run' : ''})`, '']
  out.push(
    `- delivery: \`${r.zip}\` (${r.problems.length ? 'REFUSED' : 'verified against SHA256SUMS and summary.json'})`,
  )
  out.push(
    `- templates: ${r.rows.length} delivered, ${r.rows.filter((x) => x.written).length} written into the catalogue, ${r.rows.filter((x) => x.refused.length).length} refused`,
  )
  out.push(
    `- picture slots: ${r.fills.length} (${r.fills.filter((f) => !f.standIn).length} library, ${r.fills.filter((f) => f.standIn).length} AI briefs queued with a library stand-in, ${r.fills.filter((f) => f.weak).length} weak matches)`,
  )
  if (r.sheets.length)
    out.push(
      `- contact sheets: ${[...new Set(r.sheets.map((s) => s.sheet))].map((s) => `\`sheets/${s}\``).join(', ')}`,
    )
  if (r.steps.length) out.push(`- steps: ${r.steps.join('; ')}`)
  out.push('')
  if (r.problems.length) out.push('## Delivery refused', '', list(r.problems), '')
  const refused = r.rows.filter((x) => x.refused.length)
  if (refused.length) {
    out.push('## Refused templates (not imported)', '')
    for (const x of refused) out.push(`- \`${x.id}\``, list(x.refused))
    out.push('')
  }
  if (r.series === 'T2') {
    out.push('## Redos: old against new', '')
    out.push(
      '| template | decision | auto | sheet | old: blocking / findings / audit / pictures | new: blocking / findings / audit / slots (weak, stand-ins) | why |',
    )
    out.push('|---|---|---|---|---|---|---|')
    for (const x of r.rows.filter((y) => y.decision)) {
      const o = x.old
      const n = x.new
      out.push(
        `| \`${x.id}\` | **${x.decision.decision}** | ${x.decision.auto} | ${x.sheet ?? ''} | ${o.blocking} / ${o.findings} / ${o.audit} / ${o.pictures} | ${n.blocking} / ${n.findings} / ${n.audit} / ${n.fill?.slots ?? 0} (${n.fill?.weak ?? 0}, ${n.fill?.standIns ?? 0}) | ${x.decision.reasons.join('; ')} |`,
      )
    }
    out.push(
      '',
      'Look at the sheets; to change a decision set `override` in `decisions.json` and run the import again.',
      '',
    )
  }
  out.push('## Picture fills', '')
  out.push('| template | page | element | fill | query | picture | match |')
  out.push('|---|---|---|---|---|---|---|')
  for (const f of r.fills)
    out.push(
      `| \`${f.template}\` | ${f.page} | ${f.element} | ${f.standIn ? 'AI brief (stand-in)' : 'library'} | ${f.query} | ${f.picture ? `\`${f.picture}\`` : '**none**'} | ${f.match}${f.weak ? ' weak' : ''} |`,
    )
  out.push('')
  if (r.removedTranslations.length)
    out.push(
      '## Translations removed with the old versions (to translate again)',
      '',
      list(r.removedTranslations.map((p) => `\`${p}\``)),
      '',
    )
  if (r.final.length) out.push('## Final validation', '', '```', ...r.final, '```', '')
  if (r.dotReport) out.push("## Dot's report", '', r.dotReport.replace(/^#/gm, '###'), '')
  return out.join('\n')
}
