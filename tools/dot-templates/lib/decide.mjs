// SPDX-License-Identifier: Apache-2.0
/**
 * Old against new for Dot's T2 redos (packages/templates/IMPORT.md, Package T, Redos): the
 * automatic signals of each version and the decision, which a person (or a review model
 * looking at the contact sheet) may override in the batch's decisions.json. A redo replaces
 * the old template only when it is equal or better on every signal. Pure.
 */

/**
 * The signals of one version: the validator's problems, the audit's warnings, the critic's
 * blocking findings and all its warnings and errors, and the picture frames (for the new
 * version the fills: library picks, weak ones, stand-ins, empty slots).
 */
export function signalsOf({
  valid = [],
  audit = [],
  blocking = [],
  issues = [],
  frames = 0,
  fills = null,
  subject,
}) {
  const loud = Array.isArray(issues) ? issues.filter((i) => i.severity !== 'info').length : 0
  const s = {
    valid: valid.length,
    audit: audit.length,
    blocking: blocking.length,
    findings: loud,
    pictures: frames,
  }
  if (subject !== undefined) s.subject = Math.round(subject * 100) / 100
  if (fills) {
    const library = fills.filter((f) => !f.standIn)
    s.fill = {
      slots: fills.length,
      empty: fills.filter((f) => !f.picture).length,
      weak: library.filter((f) => f.picture && f.weak).length,
      library: library.length,
      standIns: fills.filter((f) => f.standIn).length,
    }
  }
  return s
}

/** below this share of the old name's and description's words, a redo may have left its subject */
const SUBJECT_KEPT = 0.2

const STOP = new Set([
  'with',
  'from',
  'that',
  'this',
  'your',
  'their',
  'into',
  'over',
  'for',
  'and',
  'the',
])
const words = (s) =>
  String(s ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && !STOP.has(w))

/** Every text of a template, with its name, description and tags. */
function allText(t) {
  const out = [t.name, t.description, ...(t.tags ?? [])]
  const visit = (els) => {
    for (const el of els ?? []) {
      if (typeof el.text === 'string') out.push(el.text)
      for (const r of el.runs ?? []) out.push(r.text)
      visit(el.children)
    }
  }
  for (const p of t.pages ?? []) visit(p.elements)
  return out.join(' ')
}

/**
 * The share of the old version's name and description words (4+ letters) that the redo
 * still uses anywhere: a redo keeps the subject (T2 TASK.md, 1), so a low share asks for a look.
 */
export function subjectKept(oldT, newT) {
  const want = [...new Set(words(`${oldT.name} ${oldT.description}`))]
  if (!want.length) return 1
  const have = new Set(words(allText(newT)))
  const stem = (w) => w.slice(0, Math.max(4, w.length - 2))
  const stems = new Set([...have].map(stem))
  return want.filter((w) => have.has(w) || stems.has(stem(w))).length / want.length
}

/**
 * The decision for one redo: `{ auto, decision, reasons }`, `auto` and `decision` being
 * `new` (the redo replaces the old file, same id) or `old` (the old one stays). `gate` are
 * the new version's gate problems (any refuses it); `override` (`new` or `old`) is a
 * reviewer's verdict from decisions.json, which wins over the signals but not over a
 * failed gate.
 */
export function decideRedo(oldS, newS, { gate = [], override } = {}) {
  const reasons = []
  if (gate.length) reasons.push(`the redo fails the gate (${gate.length} problem(s))`)
  if (newS.valid > oldS.valid)
    reasons.push(`validator: ${newS.valid} problem(s), old ${oldS.valid}`)
  if (newS.blocking > oldS.blocking)
    reasons.push(`critic: ${newS.blocking} blocking, old ${oldS.blocking}`)
  if (newS.audit > oldS.audit) reasons.push(`audit: ${newS.audit} warning(s), old ${oldS.audit}`)
  if (newS.fill?.empty) reasons.push(`${newS.fill.empty} slot(s) without a library picture`)
  if (newS.fill && newS.fill.library && newS.fill.weak * 2 > newS.fill.library)
    reasons.push(
      `${newS.fill.weak} of ${newS.fill.library} library pictures match their query weakly`,
    )
  if (newS.subject !== undefined && newS.subject < SUBJECT_KEPT)
    reasons.push(
      `the redo uses ${Math.round(newS.subject * 100)} % of the old name's and description's words: check that it keeps the subject`,
    )
  const auto = reasons.length ? 'old' : 'new'
  if (!reasons.length) {
    reasons.push(
      `equal or better: critic ${newS.blocking} blocking (old ${oldS.blocking}), ${newS.findings} finding(s) (old ${oldS.findings}); audit ${newS.audit} (old ${oldS.audit})`,
    )
  }
  let decision = auto
  if (!gate.length && (override === 'new' || override === 'old') && override !== auto) {
    decision = override
    reasons.push(`overridden by the review: ${override}`)
  }
  return { auto, decision, reasons }
}

/**
 * The batch's decision file: every redo's signals and decision, keeping the `override`
 * and `note` a reviewer wrote into the previous file.
 */
export function decisionFile(previous, batch, rows, now = new Date()) {
  const templates = {}
  for (const r of rows) {
    const before = previous?.templates?.[r.id] ?? {}
    templates[r.id] = {
      decision: r.decision,
      auto: r.auto,
      reasons: r.reasons,
      old: r.old,
      new: r.new,
      ...(r.sheet ? { sheet: r.sheet } : {}),
      ...(before.override ? { override: before.override } : {}),
      ...(before.note ? { note: before.note } : {}),
    }
  }
  return {
    batch,
    decidedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    help: 'Set "override" to "new" or "old" (and a "note") after looking at the sheet, then run the import again: the override wins over the automatic signals, never over a failed gate.',
    templates,
  }
}
