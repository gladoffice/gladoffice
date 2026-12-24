// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { LIBRARY_SORTS } from '@gladoffice/music-library/sort'
import { FEATURE_3D } from '@gladoffice/platform/features'
import { SVG_ASSET_CATEGORIES, SVG_ASSET_STYLES } from '@gladoffice/platform/library-search-tools'
import { OPS_JSON, READ_THEN_APPLY, type ToolSpec } from './tool-spec'

/** The table's media tools: music, image, 3D, SVG and audio (in table order). */
export const MEDIA_TOOLS: ToolSpec[] = [
  {
    name: 'music_read',
    command: 'music',
    verb: 'read',
    readOnly: true,
    description:
      "A .gladmusic score: a summary and the score as text (the music editor AI's view): the lyric versions (id, language, name, default) and whether the instrument sounds are kept, tracks, then each section bar by bar, its chords and each track's notes exactly as the file writes them (events such as C5/4;mf D5/8~@0.8 r/8, v2: before voice 2), the text setBarNotes takes back. music_apply targets its section ids and 1-based bars and notes.",
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [
      { key: 'section', description: 'only this section id' },
      {
        key: 'timeline',
        kind: 'boolean',
        description: "each played bar's start second, meter and tempo, in form order",
      },
    ],
  },
  {
    name: 'music_apply',
    command: 'music',
    verb: 'apply',
    description:
      'Edit a .gladmusic score with a batch of ops, listed in guide("music"): read guide("music", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'detail.check counts the checker findings. importScore requires a new out path. ' +
      'transcribeAudio, sent alone, writes a hummed or sung melody from a WAV or FLAC file at a bar; detectTempo, sent alone, writes the tempo heard in one.',
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'music-ops',
        description: 'JSON array of music ops, every entry with "op"',
        required: true,
      },
      'dry-run',
      {
        key: 'quiet',
        kind: 'boolean',
        description: 'counts by op name instead of one record per op',
      },
      'out',
      'force',
    ],
  },
  {
    name: 'music_conform',
    command: 'music',
    verb: 'conform',
    description:
      "A bar plan for a film's anchors (seconds): every hit on a downbeat, close hits and accents on the 2+3 group starts of eighth-note bars (5/8, 6/8…), an off-grid stop reached by a ritardando bar, silenceBefore as a rest bar whose tails are cut. Returns per bar its start and end seconds, meter, grouping and tempo, each anchor's beat and error, and the music_apply ops that write it as new sections; apply writes them into file.",
    positionals: [
      { key: 'file', description: 'path of the .gladmusic (needed for apply)', optional: true },
    ],
    options: [
      {
        key: 'anchors',
        kind: OPS_JSON,
        description: 'JSON array [{t, role: "hit"|"accent"|"stop", silenceBefore?}], t in seconds',
        required: true,
      },
      { key: 'pulse', kind: 'number', description: 'an eighth note, seconds (default: found)' },
      { key: 'tempo', kind: 'number', description: 'quarter notes a minute (default: found)' },
      { key: 'apply', kind: 'boolean', description: 'write the plan into file, all ops or none' },
      'out',
      'force',
    ],
  },
  {
    name: 'image_read',
    command: 'image',
    verb: 'read',
    readOnly: true,
    images: true,
    description:
      'An image as text: size, layers (index from the bottom), selection, history, preview PNG path (part preview attaches it); ocr: its text, each word with a pixel box.',
    positionals: [{ key: 'file', description: 'path of the image' }],
    options: [
      {
        key: 'part',
        choices: ['layers', 'selection', 'history', 'pixels', 'preview'],
      },
      { key: 'ocr', kind: 'boolean', description: 'recognize the text (OCR) instead' },
      { key: 'ocr_lang', option: 'ocr-lang', description: 'OCR languages: eng+deu (eng)' },
    ],
  },
  {
    name: 'image_apply',
    command: 'image',
    verb: 'apply',
    description:
      'Edit an image with a batch of ops, listed in guide("image"): read guide("image", <group>) for their fields first. The cut-out model runs here, smartDenoise when the denoise model is installed, and text in GladOffice fonts; editText, OCR, upscale and animation ops, and the other ops guide("image") marks as the app\'s, are refused. ops [] with out converts.',
    positionals: [{ key: 'file', description: 'path of the image' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'image-ops',
        description: 'JSON array of image ops',
        required: true,
      },
      'dry-run',
      {
        key: 'out',
        description:
          'png jpg webp gif tif psd gladimage tga bmp; required for a picture over 4096 px',
      },
      { key: 'quality', kind: 'number', description: 'jpg webp 1-100' },
      { key: 'lossless', kind: 'boolean', description: 'webp' },
      { key: 'colors', kind: 'number', description: 'png 0|2-256, gif' },
      { key: 'dither', kind: 'boolean', description: 'with colors' },
      'force',
      { key: 'folder', kind: 'boolean', description: 'gladimage: the folder form' },
    ],
  },
  {
    name: 'music_check',
    command: 'music',
    verb: 'check',
    readOnly: true,
    description:
      'Check a .gladmusic score: bars not full, notes out of range, unknown chords or keys, values out of range, open slurs and hairpins; each finding with section, bar, note and track. With sound also the rendered score in figures, to judge the mix (detail.sound).',
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [
      {
        key: 'sound',
        kind: 'boolean',
        description:
          'render and measure too, seconds of work or more: loudness (LUFS), true peak (dBTP), tracks ([id, LU against the mix of the tracks before reverb and master], loudest first; null: not heard, or a section under 0.5 s), and per section in play order its bars as played, seconds, loudness, playing tracks and silences of 1 s or more (bar of the section)',
      },
    ],
  },
  {
    name: 'music_create',
    command: 'music',
    verb: 'create',
    description:
      'Create a song (.gladmusic) from the starter: chords with pad, arpeggio, bass and drums playing and an empty melody track to write with music_apply; or from ABC notation (abc). Ready-made music: music_library_search.',
    options: [
      {
        key: 'out',
        description: 'output .gladmusic path, or .mxl for its MusicXML score',
        required: true,
      },
      'title',
      { key: 'key', description: '"D major", "A minor" (default C major)' },
      { key: 'bpm', kind: 'number', description: 'tempo (default by style)' },
      { key: 'meter', description: '3/4, 6/8 (default 4/4)' },
      {
        key: 'chords',
        description:
          '"C G Am F" one bar each, or bars split by | ("C | G | Am F"); default C G Am F twice',
      },
      {
        key: 'style',
        choices: ['pop', 'ballad', 'ambient', 'piano'],
        description: 'the band (default pop)',
      },
      {
        key: 'abc',
        kind: 'inline-abc',
        description:
          'the song as ABC notation (its first tune) instead of the starter; then only title applies',
      },
      'force',
    ],
  },
  {
    name: 'music_render',
    command: 'music',
    verb: 'render',
    description:
      "Render a .gladmusic score to WAV, MP3, M4A (AAC-LC, 192 kbit/s) or FLAC with the music editor's synthesizer (detail has seconds, peak and RMS dBFS and silent), or its notation to PDF, SVG or PNG as the editor prints it (PNG needs a local Chrome, Chromium or Edge). Ogg is not available here.",
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [
      {
        key: 'out',
        description: 'output .wav, .mp3, .m4a, .flac, .pdf, .svg or .png path',
        required: true,
      },
      {
        key: 'format',
        choices: ['wav', 'mp3', 'm4a', 'flac', 'pdf', 'svg', 'png'],
        description: 'default: the out extension',
      },
      {
        key: 'no_accompaniment',
        option: 'no-accompaniment',
        kind: 'boolean',
        description: 'pdf, svg, png: the notes tracks only',
      },
      {
        key: 'page',
        kind: 'integer',
        description:
          'png: this page alone, to out; without it a score of several pages writes <stem>-1.png, <stem>-2.png, … (detail.files)',
      },
      {
        key: 'allow_missing_fonts',
        option: 'allow-missing-fonts',
        kind: 'boolean',
        description: 'pdf: write it even when no font here draws some characters (detail.missing)',
      },
      { key: 'bits', kind: 'integer', description: 'WAV 16 or 24 (default 16); FLAC (default 24)' },
      { key: 'start', kind: 'number', description: 'seconds' },
      {
        key: 'end',
        kind: 'number',
        description: "seconds (default: the score's end, with a 20 ms fade)",
      },
      {
        key: 'tail',
        kind: 'boolean',
        description: "without end: keep the release and reverb tail after the score's end",
      },
      {
        key: 'stems',
        kind: 'boolean',
        description:
          'audio: every track as its own file beside out, "<stem> 01 <track>.<ext>" (detail.files), all from the first bar and of one length, at its level in the mix with its own reverb, without the master compressor and limiter; not with start, end, reference or mix',
      },
      {
        key: 'include_muted',
        option: 'include-muted',
        kind: 'boolean',
        description: 'with stems: also the muted tracks',
      },
      {
        key: 'reference',
        description:
          "audio: path of the song's reference recording (WAV or FLAC), at its offset and volume",
      },
      {
        key: 'mix',
        choices: ['score', 'both', 'reference'],
        description:
          'with reference: the score alone, both (default) or the recording alone, aligned to bar 1 and as long as the score',
      },
      'force',
    ],
  },
  {
    name: 'music_harmonize',
    command: 'music',
    verb: 'harmonize',
    readOnly: true,
    description:
      'Chords suggested from the melody of a section: per slot bar, beat, degree, score and alternatives. Changes nothing; the harmonize or setChord ops apply them.',
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [
      { key: 'section', description: 'section id', required: true },
      { key: 'bar', kind: 'integer', min: 1, description: 'first bar' },
      { key: 'to_bar', option: 'to-bar', kind: 'integer', min: 1, description: 'last bar' },
      { key: 'track', description: 'melody track' },
      { key: 'voice', kind: 'integer', min: 1, max: 8 },
    ],
  },
  {
    name: 'music_library_search',
    command: 'music',
    verb: 'search',
    readOnly: true,
    description:
      'Search the GladOffice music library (about 1,300 instrumental pieces for videos, slides, podcasts, games…) by words (names, styles, countries, moods, uses, tags such as boss fight, dungeon, wedding or Christmas, instruments) and filters; each filter is a comma-separated list, any value matching. Then music_library_open.',
    positionals: [{ key: 'query', description: 'words, any language', optional: true }],
    options: [
      { key: 'style', description: 'style ids, groups or regions' },
      {
        key: 'mood',
        description: 'calm, happy, playful, epic… (no match lists the moods there are)',
      },
      { key: 'use', description: 'video, podcast, game…' },
      {
        key: 'tag',
        description:
          'game scenes (game-battle, game-boss, game-dungeon, game-town, game-victory…), game genres (rpg, pixel…), occasions (wedding, christmas…), topics, feelings (romantic, sad…)',
      },
      { key: 'instrument', description: 'piano, guitar…' },
      { key: 'place', description: 'china, ireland…' },
      {
        key: 'author',
        description:
          'composer ids (bach, chopin…), other-classical, models (Claude Fable 5.2, Claude Opus 5.6…, each at every effort), or the groups human and ai',
      },
      { key: 'tempo', description: 'slow, medium, fast' },
      { key: 'length', description: 'short, medium, long, extended' },
      { key: 'loop', description: 'only seamless loops' },
      { key: 'sort', choices: LIBRARY_SORTS },
      'limit',
      { key: 'lang', description: 'names in this language' },
    ],
  },
  {
    name: 'music_library_open',
    command: 'music',
    verb: 'open',
    description:
      'Copy a music library piece into a new .gladmusic file, or with an .mxl out as MusicXML: its verified source score where the library has one, else exported from the piece.',
    positionals: [{ key: 'id', description: 'a piece id from music_library_search' }],
    options: [
      { key: 'out', description: 'output .gladmusic path', required: true },
      'force',
      {
        key: 'lang',
        description: "the piece's lyric version in this language becomes the default",
      },
    ],
  },
  {
    name: 'model3d_read',
    command: 'model3d',
    verb: 'read',
    readOnly: true,
    description:
      'A 3D scene (.glb; also reads .gltf, .obj, .stl): settings, node count and triangles, the node tree (id, kind, name, transform in metres and degrees unless default, shape or recipe and params, material, light or camera) and any animation (duration, fps, clips, key counts per track). model3d_apply targets its ids.',
    positionals: [{ key: 'file', description: 'path of the .glb' }],
    options: [
      'node',
      { key: 'keys', description: "one node's animation keys in full" },
      { key: 'limit', description: 'list at most this many nodes, the rest counted (default 200)' },
    ],
  },
  {
    name: 'model3d_apply',
    command: 'model3d',
    verb: 'apply',
    description:
      'Edit a 3D scene (.glb) with a batch of ops, listed in guide("3d"): read guide("3d", <group>) for their fields first (gallery, recipe: parametric objects; animation: keys and clips). ' +
      READ_THEN_APPLY +
      'Writes GLB; detail.check counts checker findings.',
    positionals: [{ key: 'file', description: 'path of the .glb' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'model3d-ops',
        description: 'JSON array of ops, each with "op"',
        required: true,
      },
      'dry-run',
      { key: 'out', description: 'write this .glb instead of in place' },
      'force',
    ],
  },
  {
    name: 'model3d_check',
    command: 'model3d',
    verb: 'check',
    readOnly: true,
    description:
      'Check a 3D scene: objects below the ground, identical objects stacked, no light or camera, a scene too heavy for the editor; findings name their node ids.',
    positionals: [{ key: 'file', description: 'path of the .glb' }],
  },
  {
    name: 'model3d_library_search',
    command: 'model3d',
    verb: 'search',
    readOnly: true,
    description: `Search the CC0 3D model library: ids, names, categories, sizes in metres, triangles. Use an id as {"op":"addModel3d","page":0,"src":"model:<id>"} in design_apply${FEATURE_3D ? ', or "library":"<id>" in a 3D scene node' : ''}. Says so when not installed.`,
    positionals: [
      { key: 'query', description: 'words of the name or tags, such as "office chair"' },
    ],
    options: [
      {
        key: 'category',
        description:
          'furniture, office, electronics, kitchen, food, buildings, street, nature, vehicles, space, people, animals, props or shapes',
      },
      { key: 'limit', kind: 'integer', description: 'results at most (default 20)' },
    ],
  },
  {
    name: 'model3d_create',
    command: 'model3d',
    verb: 'create',
    description:
      'Create a 3D scene (.glb), empty or with a first batch of model3d_apply ops; a rejected op writes nothing.',
    options: [
      { key: 'out', description: 'output .glb path', required: true },
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'model3d-ops',
        description: 'JSON array of ops, each with "op"',
      },
      'force',
    ],
  },
  {
    name: 'svg_read',
    command: 'svg',
    verb: 'read',
    readOnly: true,
    description:
      'An SVG drawing (.svg) as JSON: artboard, layer tree (geometry, style, transform, bone), bones, IK and tracks (keys [time, value, easing]); long path data is cut unless in ids. svg_apply targets its ids.',
    positionals: [{ key: 'file', description: 'path of the .svg' }],
    options: [
      {
        key: 'ids',
        kind: 'list',
        description: 'only these layers, path data in full',
      },
      { key: 'time', kind: 'number', description: 'values at this ms' },
    ],
  },
  {
    name: 'svg_apply',
    command: 'svg',
    verb: 'apply',
    description:
      'Edit an SVG drawing (.svg) with a batch of ops, listed in guide("svg"): read guide("svg", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      "Writes an SVG any browser plays, the editor's model inside.",
    positionals: [{ key: 'file', description: 'path of the .svg' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'svg-ops',
        description: 'JSON array of ops, each with "op"',
        required: true,
      },
      'dry-run',
      { key: 'out', description: 'write this .svg instead of in place' },
      'force',
    ],
  },
  {
    name: 'svg_create',
    command: 'svg',
    verb: 'create',
    description: 'Create an empty SVG drawing (.svg) to fill with svg_apply.',
    options: [
      { key: 'out', description: 'output .svg path', required: true },
      { key: 'width', kind: 'number', description: 'px', required: true },
      { key: 'height', kind: 'number', description: 'px', required: true },
      { key: 'background', description: '#rrggbb' },
      'force',
    ],
  },
  {
    name: 'svg_asset_search',
    command: 'svg',
    verb: 'assets',
    readOnly: true,
    description:
      'Find GladOffice SVG assets (icons, illustrations, characters) by words in any language, of one style or category if given. Hits: id, name, tags, style, category, aspect, and path (.svg) or bundle (JSON, SVG at assets[id]). Then svg_asset_insert. People: humaaans, open-peeps, kenney-toon, kenney-shape first.',
    positionals: [{ key: 'query', description: 'any language' }],
    options: [
      'lang',
      'limit',
      { key: 'style', choices: [...SVG_ASSET_STYLES] },
      { key: 'category', choices: [...SVG_ASSET_CATEGORIES] },
    ],
  },
  {
    name: 'svg_asset_insert',
    command: 'svg',
    verb: 'insert-asset',
    description:
      'Insert an SVG asset into an .svg (one group of shapes, centred; detail.id for svg_apply) or a .glad (an SVG picture into image element id, else on page, width px, top left x, y or centred).',
    positionals: [{ key: 'file', description: '.svg or .glad' }],
    options: [
      { key: 'asset', description: 'from svg_asset_search', required: true },
      { key: 'id', description: '.glad image element' },
      { key: 'page', kind: 'integer', description: '.glad, 0-based' },
      { key: 'width', kind: 'number', description: '.glad, px' },
      { key: 'x', kind: 'number', description: '.glad, px' },
      { key: 'y', kind: 'number', description: '.glad, px' },
      'lang',
      'dry-run',
      { key: 'out', description: 'write here instead of in place' },
      'force',
    ],
  },
  {
    name: 'audio_read',
    command: 'audio',
    verb: 'read',
    readOnly: true,
    description:
      'A sound file (WAV, FLAC, MP3, M4A, Ogg…) or .gladaudio project: rate, channels, length, labels, and per track its id, clips, pan, colour, loudness (LUFS), peak, quiet stretches and sections (runs of similar level: from, to, rmsDb, peakDb, clicks). Never the samples.',
    positionals: [{ key: 'file', description: 'path' }],
  },
  {
    name: 'audio_apply',
    command: 'audio',
    verb: 'apply',
    description:
      'Edit a sound file or .gladaudio project with a batch of ops (seconds), listed in guide("audio"): read guide("audio", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'A sound file saves the mix; a project keeps its tracks.',
    positionals: [{ key: 'file', description: 'path' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'audio-ops',
        description: 'JSON array of ops, each with "op"',
        required: true,
      },
      'dry-run',
      {
        key: 'quiet',
        kind: 'boolean',
        description: 'counts of the ops by name instead of one record per op',
      },
      {
        key: 'out',
        description: '.wav, .flac, .mp3 (the mix) or .gladaudio (default: in place)',
      },
      { key: 'folder', kind: 'boolean', description: 'as a folder' },
      { key: 'bits', kind: 'integer', description: '16 or 24 (default: the source)' },
      'force',
    ],
  },
  {
    name: 'audio_check',
    command: 'audio',
    verb: 'check',
    readOnly: true,
    description:
      'Check a sound file or .gladaudio project: clipping, loudness against a target, silence at the start or end, DC offset.',
    positionals: [{ key: 'file', description: 'path' }],
    options: [{ key: 'target', kind: 'number', description: 'LUFS (default -16)' }],
  },
  {
    name: 'audio_render',
    command: 'audio',
    verb: 'render',
    description:
      'Write the mix of a sound file or .gladaudio project as WAV, FLAC, MP3 (project meta as tags) or M4A (AAC-LC, 192 kbit/s).',
    positionals: [{ key: 'file', description: 'path' }],
    options: [
      { key: 'out', description: 'output .wav, .flac, .mp3 or .m4a path', required: true },
      {
        key: 'format',
        choices: ['wav', 'flac', 'mp3', 'm4a'],
        description: 'default: the out extension',
      },
      { key: 'bits', kind: 'integer', description: '16 or 24 (default: the source)' },
      {
        key: 'bitrate',
        kind: 'integer',
        description: 'MP3 kbit/s',
      },
      { key: 'labels', kind: 'boolean', description: 'a file per range label' },
      'force',
    ],
  },
  {
    name: 'audio_pack',
    command: 'audio',
    verb: 'pack',
    description: 'Pack a .gladaudio project folder into one .gladaudio file.',
    positionals: [{ key: 'folder', description: 'path of the project folder' }],
    options: [{ key: 'out', description: 'output .gladaudio path', required: true }, 'force'],
  },
  {
    name: 'audio_unpack',
    command: 'audio',
    verb: 'unpack',
    description: 'Unpack a .gladaudio file into a new or empty folder, or update a project folder.',
    positionals: [
      { key: 'file', description: 'path of the .gladaudio file' },
      { key: 'folder', description: 'output folder' },
    ],
  },
  {
    name: 'subtitles_read',
    command: 'subtitles',
    verb: 'read',
    readOnly: true,
    description:
      'A subtitle file (SRT, WebVTT, ASS, SSA, SBV, TTML, LRC): its cues with id, start and end (seconds), text and characters a second; more.from when there are more.',
    positionals: [{ key: 'file', description: 'path' }],
    options: [
      { key: 'from', kind: 'integer', description: 'the first cue id' },
      { key: 'count', kind: 'integer', description: 'cues at most (default 500)' },
    ],
  },
  {
    name: 'subtitles_apply',
    command: 'subtitles',
    verb: 'apply',
    description:
      'Edit a subtitle file with a batch of ops (seconds), listed in guide("subtitles"): read guide("subtitles", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'What no op touches stays byte for byte; a new file starts with addCue.',
    positionals: [{ key: 'file', description: 'path' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'subtitles-ops',
        description: 'JSON array of ops, each with "op"',
        required: true,
      },
      'dry-run',
      { key: 'out', description: 'default: in place; another extension writes that format' },
      'force',
    ],
  },
  {
    name: 'subtitles_check',
    command: 'subtitles',
    verb: 'check',
    readOnly: true,
    description:
      'Check a subtitle file: overlaps, flashes, reading speed, line length, empty cues, times that cannot be.',
    positionals: [{ key: 'file', description: 'path' }],
  },
  {
    name: 'tts',
    command: 'tts',
    description:
      "Speak Chinese or English text offline into a 24 kHz mono WAV, optionally with word-timed captions. Returns the length and word times (s). For speech in a sound file, use audio_apply's tts op.",
    options: [
      { key: 'text', description: 'what to say', required: true },
      { key: 'out', description: '.wav path', required: true },
      { key: 'voice', description: 'voice id (default: the first of the language)' },
      { key: 'speed', kind: 'number', description: '0.5 to 2 (default 1)' },
      { key: 'lang', choices: ['zh', 'en'], description: 'default: from the text' },
      { key: 'captions', description: '.srt, .vtt or .ass path' },
      'force',
    ],
  },
]
