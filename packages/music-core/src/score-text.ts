// SPDX-License-Identifier: Apache-2.0
/**
 * The score as compact text (docs/spec/music.md, Agent surface): what the in-app AI's
 * `music_read` and the CLI's `music read` / MCP `music_read` give a model. One notation
 * (docs/spec/music/format-ops.md, setBarNotes): bars, events and patterns are printed
 * as the file writes them (file-text.ts), and `setBarNotes` reads the events back.
 */
import { checkScore } from './check'
import { writeBar, writeEvents, writePattern } from './file-text'
import { sectionContexts, type MusicDoc, type Section } from './model'
import { effectiveParams } from './preset-compat'
import { trackVoice } from './played-track'
import { byline, writeMusicMeta } from './file-meta'

/** The score as compact text: settings, tracks, then each section's bars. */
export function scoreText(doc: MusicDoc, only?: string): string {
  // the metadata setMeta sets, as its fields (format-ops.md, Song metadata); the
  // transcription record is not an op field and stays out
  const { title: _title, transcription: _t, ...metadata } = writeMusicMeta(doc.meta)
  const lines = [
    `Title: ${doc.meta.title}${byline(doc.meta) ? ` by ${byline(doc.meta)}` : ''}`,
    ...(Object.keys(metadata).length ? [`Metadata: ${JSON.stringify(metadata)}`] : []),
    `Tempo ${doc.global.bpm} BPM, ${doc.global.key}, ${doc.global.timeSig.join('/')}; form: ${doc.form.join(' ')}${doc.global.fills ? '; drum fills at section ends' : ''}`,
    // the lyric versions a lyric[<id>]= mark names (docs/format/gladmusic.md, Lyric versions)
    doc.lyrics
      ? `Lyric versions (default ${doc.lyrics.default}): ${Object.entries(doc.lyrics.versions)
          .map(([id, v]) => `${id} (${v.lang}${v.name ? `, "${v.name}"` : ''})`)
          .join(', ')}`
      : 'Lyric versions: none (setLyrics with lang adds one; or addLyricVersion)',
    // Instrument sounds as data (setMaster keepSounds)
    `Instrument sounds: ${doc.tracks.some((t) => t.instrument.voice) ? 'kept in the file' : "the app's presets"}`,
    'Tracks:',
    ...doc.tracks.map((t) => {
      const mix = `${t.mix.gainDb} dB, pan ${t.mix.pan}, reverb ${t.mix.reverbSend}${t.mix.mute ? ', muted' : ''}${t.mix.solo ? ', solo' : ''}`
      const role = t.kind === 'notes' ? 'notes' : `auto ${t.role}`
      // a kept voice's own parameters, as it plays them (Instrument sounds as data)
      const params = t.instrument.voice ? trackVoice(t).params : effectiveParams(t)
      return `- ${t.id} "${t.name}" (${role}): ${t.instrument.preset} ${JSON.stringify(params)}; ${mix}${t.pattern ? `; pattern ${writePattern(t.pattern)}` : ''}${t.clef ? `; clef ${t.clef}` : ''}${t.transpose ? `; sounds ${t.transpose} semitones from where it is written` : ''}`
    }),
    `Master: ${JSON.stringify(doc.master)}`,
    // docs/spec/music/reference.md
    doc.reference
      ? `Reference: ${doc.reference.name}, bar 1 at ${doc.reference.offsetMs} ms, volume ${doc.reference.volume}${doc.reference.muted ? ', muted' : ''}`
      : 'Reference: none',
  ]
  const notes = doc.tracks.filter((t) => t.kind === 'notes')
  const section = (s: Section) => {
    // ops address a section by id: the id comes first and is named as such
    lines.push(`Section id "${s.id}", name "${s.name}" (${s.bars.length} bars)`)
    for (const [track, pattern] of Object.entries(s.patterns ?? {}))
      lines.push(`  ${track} in this section: ${writePattern(pattern)}`)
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
      // the bar string: its changes, chord symbols and end marks
      const marks = writeBar(bar)
      lines.push(`  bar ${i + 1}${marks ? ` | ${marks}` : ''}`)
      for (const t of notes) {
        const events = bar.notes[t.id]
        if (events) lines.push(`    ${t.id}: ${writeEvents(events, contexts[i]!.key)}`)
      }
      for (const [track, pattern] of Object.entries(bar.patterns ?? {}))
        lines.push(`    ${track} in this bar: ${writePattern(pattern)}`)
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
