// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import type { CommandDef } from '../registry'
import { FAIL_ON_OPTION } from '../check'
import { LIBRARY_SORTS } from '@gladoffice/music-library/sort'

export const MUSIC_STYLES = ['pop', 'ballad', 'ambient', 'piano'] as const
export type MusicStyle = (typeof MUSIC_STYLES)[number]

export const musicCommand: CommandDef = {
  name: 'music',
  summary:
    "Read, edit, check, create and render GladOffice music (.gladmusic): the score as text, every op of the music editor, the checker, a new song from the starter, WAV, MP3 and FLAC audio, the score as PDF, SVG or PNG, chord suggestions, a bar plan that puts a film's anchors on downbeats (conform), and the music library (search, open a copy).",
  usage:
    'music read <file.gladmusic> [--section id] [--timeline] | music apply <file.gladmusic> --ops <file|-> [--dry-run] [--quiet] [--out <path>] [--force] | music conform [file.gladmusic] --anchors <file|-> [--pulse s] [--tempo bpm] [--apply] [--out <path>] [--force] | music check <file.gladmusic> [--sound] | music create --out <file.gladmusic> [--title t] [--key k] [--bpm n] [--meter n/d] [--chords "C G | Am F"] [--style s] [--abc <file.abc>] [--force] | music render <file.gladmusic> --out <path> [--format wav|mp3|m4a|flac|pdf|svg|png] [--bits 16|24] [--start s] [--end s] [--tail] [--stems [--include-muted]] [--reference <file.wav|flac>] [--mix score|both|reference] [--no-accompaniment] [--page n] [--allow-missing-fonts] [--force] | music harmonize <file.gladmusic> --section id [--bar n] [--to-bar n] [--track id] [--voice n] | music search [query] [--style l] [--mood l] [--use l] [--tag l] [--instrument l] [--place l] [--author l] [--tempo l] [--length l] [--loop] [--sort default|popularity|name|author|length|tempo] [--limit n] [--lang x] | music open <piece-id> --out <file.gladmusic|file.mxl> [--force]',
  options: [
    FAIL_ON_OPTION,
    {
      name: 'section',
      value: 'id',
      description: 'read: only this section; harmonize: the section (required)',
    },
    {
      name: 'timeline',
      description: "read: each played bar's start second, meter and tempo, in form order",
    },
    {
      name: 'sound',
      description:
        "check: also render the score and measure it (seconds of work, more for a long score or a large orchestra): loudness in LUFS, true peak in dBTP, each track's level against the mix, and per section its loudness, the tracks that play and long silences",
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    { name: 'quiet', description: 'apply: counts by op name instead of one record per op' },
    {
      name: 'anchors',
      value: 'file',
      description:
        'conform: JSON [{t, role: hit|accent|stop, silenceBefore?}] (seconds), a file or "-" for stdin',
    },
    {
      name: 'pulse',
      value: 'seconds',
      description: 'conform: an eighth note in seconds (default: found from the anchors)',
    },
    {
      name: 'apply',
      description:
        'conform: write the plan into the file, all ops or none; without it nothing is written',
    },
    ...BATCH_OPTIONS,
    {
      name: 'out',
      value: 'path',
      description:
        'apply, conform --apply: write here instead of in place (importScore needs --out or --force); create/open: the new .gladmusic (required); render: the audio or score file (required)',
    },
    { name: 'force', description: 'overwrite the output file' },
    { name: 'title', value: 'text', description: 'create: the song title (default Untitled)' },
    {
      name: 'key',
      value: 'key',
      description: 'create: the key, "D major", "A minor" (default C major)',
    },
    {
      name: 'bpm',
      value: 'n',
      description:
        'create: the tempo in BPM (default by style: pop 100, ballad 72, ambient 70, piano 90)',
    },
    {
      name: 'meter',
      value: 'n/d',
      description: 'create: the time signature, 3/4, 6/8 (default 4/4)',
    },
    {
      name: 'chords',
      value: 'chords',
      description:
        'create: chord symbols, one bar each ("C G Am F"), or bars split by | with their chords spread over the beats ("C | G | Am F"); default C G Am F twice',
    },
    {
      name: 'style',
      value: 'style',
      description: `create: the band, ${MUSIC_STYLES.join(', ')} (default pop); search: style ids, groups or regions, comma-separated`,
    },
    {
      name: 'abc',
      value: 'file',
      description: 'create: the song from an ABC notation file instead of the starter',
    },
    {
      name: 'format',
      value: 'format',
      description:
        'render: wav, mp3, m4a (AAC-LC, 192 kbit/s), flac (audio), pdf, svg or png (the score; png needs a local Chrome, Chromium or Edge); default: the --out extension; ogg is not available here',
    },
    {
      name: 'no-accompaniment',
      description: 'render pdf, svg or png: the notes tracks only, without the auto tracks',
    },
    {
      name: 'page',
      value: 'n',
      description:
        'render png: this page of the PDF alone, to --out; without it a score of several pages writes <stem>-1.png, <stem>-2.png, …',
    },
    {
      name: 'allow-missing-fonts',
      description:
        'render pdf: write it even when no font here draws some characters (they are left out and listed in detail.missing); without it the render refuses',
    },
    {
      name: 'bits',
      value: '16|24',
      description: 'render: WAV (default 16) or FLAC (default 24) bit depth',
    },
    { name: 'start', value: 'seconds', description: 'render: from this time (default 0)' },
    {
      name: 'end',
      value: 'seconds',
      description: "render: up to this time (default: the score's end, with a 20 ms fade)",
    },
    {
      name: 'tail',
      description: "render without --end: keep the release and reverb tail after the score's end",
    },
    {
      name: 'stems',
      description:
        'render audio: every track as its own file, "<stem> 01 <track>.<ext>" beside --out, all from the first bar and of one length, at its level in the mix with its own reverb; the master compressor and limiter are left out; muted tracks too only with --include-muted',
    },
    {
      name: 'include-muted',
      description: "render --stems: also the muted tracks and those another track's solo silences",
    },
    {
      name: 'reference',
      value: 'file',
      description:
        "render audio: the song's reference recording (WAV or FLAC), at its offset and volume",
    },
    {
      name: 'mix',
      value: 'score|both|reference',
      description:
        'render with --reference: the score alone, the score and the recording (default), or the recording alone, aligned to bar 1 and as long as the score',
    },
    { name: 'bar', value: 'n', description: 'harmonize: first bar, 1-based (default 1)' },
    { name: 'to-bar', value: 'n', description: 'harmonize: last bar (default the last)' },
    {
      name: 'track',
      value: 'id',
      description: 'harmonize: the melody track (default the first notes track)',
    },
    { name: 'voice', value: 'n', description: "harmonize: the melody's voice, 1-8 (default 1)" },
    {
      name: 'mood',
      value: 'list',
      description: 'search: moods, comma-separated (calm, happy, warm, epic…)',
    },
    {
      name: 'use',
      value: 'list',
      description: 'search: uses, comma-separated (video, podcast, game, study…)',
    },
    {
      name: 'tag',
      value: 'list',
      description:
        'search: tags, comma-separated (game-battle, game-boss, rpg, pixel, wedding, christmas, romantic…)',
    },
    {
      name: 'instrument',
      value: 'list',
      description: 'search: instrument presets, comma-separated (piano, guitar, strings…)',
    },
    {
      name: 'place',
      value: 'list',
      description: 'search: countries or cultures, comma-separated (china, ireland, brazil…)',
    },
    {
      name: 'author',
      value: 'list',
      description:
        'search: composer ids (bach, chopin…), other-classical, models (Claude Fable 5.2, Claude Opus 5.6…, each at every effort), human or ai; comma-separated',
    },
    {
      name: 'tempo',
      value: 'list',
      description:
        'search: tempo bands, comma-separated (slow, medium, fast); conform: quarter notes a minute (an eighth = 30 / tempo s)',
    },
    {
      name: 'length',
      value: 'list',
      description: 'search: length bands, comma-separated (short, medium, long, extended)',
    },
    { name: 'loop', description: 'search: only pieces that loop seamlessly' },
    {
      name: 'sort',
      value: 'order',
      description: `search: ${LIBRARY_SORTS.join(', ')} (default: category order, or search relevance)`,
    },
    { name: 'limit', value: 'n', description: 'search: at most this many pieces (default 20)' },
    {
      name: 'lang',
      value: 'lang',
      description: 'search: names and descriptions in this language where translated (default en)',
    },
  ],
  run: (args, ctx) => import('./music-run').then((m) => m.run(args, ctx)),
}
