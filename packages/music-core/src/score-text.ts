// SPDX-License-Identifier: Apache-2.0
/**
 * The score as compact text (docs/spec/music.md, Agent surface): what the in-app AI's
 * `music_read` and the CLI's `music read` / MCP `music_read` give a model.
 */
import { checkScore } from './check'
import {
  barEvents,
  effectiveParams,
  eventPitches,
  sectionContexts,
  type MusicDoc,
  type NoteEvent,
  type Section,
} from './model'
import { parseKey, pitchName } from './theory'

const DURATION = (e: NoteEvent) => `${e.dur.base}${'.'.repeat(e.dur.dots ?? 0)}`

/**
 * One bar's events as `F#5/4 r/8 D5/2~` (~ is a tie); `parseBarsText` (score-text-parse.ts)
 * reads it back.
 */
function eventsText(events: NoteEvent[], key: ReturnType<typeof parseKey>): string {
  return events
    .map((e) => {
      const pitches =
        e.pitch === null
          ? 'r'
          : eventPitches(e)
              .map((p) => pitchName(p, key!))
              .join('+')
      const note = `${e.grace ? `(${pitches})` : pitches}/${DURATION(e)}${e.tie ? '~' : ''}`
      const marks = [
        e.tuplet ? `t${e.tuplet.n}:${e.tuplet.m} unit=${e.tuplet.unit}` : '',
        e.voice ? `v${e.voice}` : '',
        e.grace ?? '',
        e.dyn ? `dyn=${e.dyn}` : '',
        e.hairpin ? `hairpin=${e.hairpin}` : '',
        e.art?.length ? `art=${e.art.join(',')}` : '',
        e.pedal ? `pedal=${e.pedal}` : '',
        ...(e.slur?.end ?? []).map((k) => `slur=${k})`),
        ...(e.slur?.start ?? []).map((k) => `slur=(${k}`),
        e.hairpinText
          ? `hairpinText=${JSON.stringify(e.hairpinText.text)}${e.hairpinText.dashes ? '-' : ''}`
          : '',
        e.trem
          ? `trem=${e.trem.marks}${e.trem.pair ? ',pair' : ''}${e.trem.unmeasured ? ',unmeasured' : ''}`
          : '',
        e.orn
          ? `orn=${e.orn.type}${e.orn.upper !== undefined ? `:${pitchName(e.orn.upper, key!)}` : ''}${e.orn.lower !== undefined ? `:${pitchName(e.orn.lower, key!)}` : ''}${e.orn.line ? '~' : ''}`
          : '',
        e.tech ? `tech=${e.tech}` : '',
        e.ottava ? `ottava=${e.ottava}` : '',
        e.words?.length ? `words=${e.words.map((w) => JSON.stringify(w)).join(',')}` : '',
        e.rehearsal !== undefined
          ? `rehearsal=${/[\s"|]/.test(e.rehearsal) ? JSON.stringify(e.rehearsal) : e.rehearsal}`
          : '',
        // schema 4: a syllable per verse; "-" when a hyphen follows it, "_" for a melisma
        ...(e.lyric ?? []).map(
          (l) =>
            `lyric${(l.verse ?? 1) === 1 ? '' : l.verse}=${JSON.stringify(l.text)}${l.syllabic === 'begin' || l.syllabic === 'middle' ? '-' : ''}${l.extend ? '_' : ''}`,
        ),
        e.blend ? 'blend' : '',
      ].filter(Boolean)
      return [note, ...marks].join(' ')
    })
    .join(' ')
}

function patternText(value: unknown): string {
  return value === null ? 'silent' : JSON.stringify(value)
}

/** The score as compact text: settings, tracks, then each section's bars. */
export function scoreText(doc: MusicDoc, only?: string): string {
  const lines = [
    `Title: ${doc.meta.title}${doc.meta.composer ? ` by ${doc.meta.composer}` : ''}`,
    `Tempo ${doc.global.bpm} BPM, ${doc.global.key}, ${doc.global.timeSig.join('/')}; form: ${doc.form.join(' ')}`,
    'Tracks:',
    ...doc.tracks.map((t) => {
      const mix = `${t.mix.gainDb} dB, pan ${t.mix.pan}, reverb ${t.mix.reverbSend}${t.mix.mute ? ', muted' : ''}${t.mix.solo ? ', solo' : ''}`
      const role = t.kind === 'notes' ? 'notes' : `auto ${t.role}`
      return `- ${t.id} "${t.name}" (${role}): ${t.instrument.preset} ${JSON.stringify(effectiveParams(t))}; ${mix}${t.pattern ? `; pattern ${JSON.stringify(t.pattern)}` : ''}${t.clef ? `; clef ${t.clef}` : ''}`
    }),
    `Master: ${JSON.stringify(doc.master)}`,
  ]
  const notes = doc.tracks.filter((t) => t.kind === 'notes')
  const section = (s: Section) => {
    // ops address a section by id: the id comes first and is named as such
    lines.push(`Section id "${s.id}", name "${s.name}" (${s.bars.length} bars)`)
    for (const [track, pattern] of Object.entries(s.patterns ?? {}))
      lines.push(`  ${track} in this section: ${patternText(pattern)}`)
    if (s.mix)
      lines.push(
        `  mix in this section: ${Object.entries(s.mix)
          .map(([track, m]) =>
            [
              track,
              m.mute ? 'muted' : '',
              m.gainDb ? `${m.gainDb > 0 ? '+' : ''}${m.gainDb} dB` : '',
              m.cutTails ? 'tails cut' : '',
            ]
              .filter(Boolean)
              .join(' '),
          )
          .join(', ')}`,
      )
    if (s.cutTails) lines.push('  tails cut at its start: every track and the reverb')
    const contexts = sectionContexts(doc, s)
    s.bars.forEach((bar, i) => {
      const key = parseKey(contexts[i]!.key) ?? parseKey('C major')!
      const chords = (bar.chords ?? []).map((c) => `${c.symbol}@${c.beat}`).join(' ') || '-'
      const { notes: _notes, patterns: _patterns, chords: _chords, ...changes } = bar
      const marks = Object.entries(changes)
        .map(
          ([k, v]) =>
            `${k}=${Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(k === 'timeSig' ? '/' : ',') : typeof v === 'object' ? JSON.stringify(v) : v}`,
        )
        .join(' ')
      lines.push(`  bar ${i + 1} | chords ${chords}${marks ? ` | ${marks}` : ''}`)
      for (const t of notes)
        if (bar.notes[t.id])
          lines.push(
            `    ${t.id}: ${eventsText(barEvents(doc, bar, t.id, contexts[i]!.ticks), key)}`,
          )
      for (const [track, pattern] of Object.entries(bar.patterns ?? {}))
        lines.push(`    ${track} in this bar: ${patternText(pattern)}`)
    })
  }
  for (const s of doc.sections) if (!only || s.id === only) section(s)
  const issues = checkScore(doc)
  lines.push(
    issues.length
      ? `Issues: ${issues.map((i) => `${i.code}${i.section ? ` ${i.section}` : ''}${i.bar ? ` bar ${i.bar}` : ''}: ${i.message}`).join('; ')}`
      : 'Issues: none',
  )
  return lines.join('\n')
}
