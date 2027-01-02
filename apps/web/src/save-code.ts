// SPDX-License-Identifier: Apache-2.0
/**
 * Where a save of each kind starts, for every format it writes (docs/spec/shell.md, Idle preload
 * of the main editors). The build follows it (config/editor-preload.ts, `saveParts`), and an
 * offline test saves in every format of it (e2e/web/offline-saves.ts). Data only.
 */
import type { EditorKind } from '@gladoffice/platform'
import conversions from '@gladoffice/platform/conversions.json' with { type: 'json' }
import { kindRegistry, openWithChoices, type KindEntry, type ViewerKindOf } from './shell-registry'

/** module or format, and the reason */
type Named = Record<string, string>
/**
 * `formats`: those written by code from `starts`, modules on the page and in every worker that
 * saves. What a save loads it loads from one of them or from what they load: the walk follows no
 * other module of the opening. `leaves`: modules they load that no save runs, or that one does
 * without. `idle`: modules only its `formats` or few documents need, which come after ten idle
 * seconds and which a metered line's first edit does not fetch. `online`: formats whose writer
 * is not kept, so that a save is refused. `never`: formats only opened.
 */
export interface KindSaves {
  formats: readonly string[]
  starts: string[]
  leaves?: Named
  idle?: { formats: readonly string[]; modules: Named }
  online?: Named
  never?: Named
}

/**
 * What a kind can write as a document of its own: what it opens and writes back, its Save As
 * types, the copy kept for a recovery, and a text file in an encoding other than Unicode.
 */
export function savedFormats(kind: string): string[] {
  const { extensions, saves, openOnly } = (kindRegistry as Record<string, KindEntry>)[kind]!
  const others = openWithChoices.filter(({ editors }) => editors.some((editor) => editor === kind))
  const own = [...extensions, saves ?? [], others.flatMap((choice) => choice.extensions)].flat()
  const { targets } = conversions.kinds.find((entry) => entry.kind === kind)!
  const saveAs = targets.filter(({ via }) => via === 'save').map(({ ext }) => ext)
  const written = own.filter((extension) => !openOnly?.includes(extension))
  return [...new Set([...written, ...saveAs, 'recovery', 'encoding'])]
}

const converter = 'the office converter, a large download of its own'
const aac = 'M4A, whose AAC encoder only the installed app keeps (docs/spec/audio.md, Budgets)'
const talkIsM4a = "a recorded talk's voice is M4A"
const livingClip = 'the video export: without it a save keeps a Living Photo as its photo'
const notText = { encoding: 'no text file' }
const newScore = 'opens as a new score'
const soundOnly = 'its sound opens as a new file'
const export_ = 'an export'
const opening = "a file's opening"
const mxl = 'the check of a compressed MusicXML file, which is only opened'
const desktop = 'the desktop app, whose files are on the disk'
// with what it imports 170 KB on the page: too much to keep for a font of ours
const woff2 = 'reads a WOFF2 font of ours: a save that has to embed one needs the connection'
const fontkit = {
  'node_modules/@pdf-lib/fontkit/dist/fontkit.es.js': woff2,
  'node_modules/regenerator-runtime/runtime.js?commonjs-es-import': woff2,
}
/** the panels of Image's adjustments, whose modules a save runs for its adjustment layers */
const adjustmentPanels = Object.fromEntries(
  'BlackWhite ColorBalance Curves GradientMap Levels Sliders Threshold'
    .split(' ')
    .map((name) => [`packages/image-editor/src/adjust/${name}.svelte`, "an adjustment's dialog"]),
)

/** the groups of later sounds (packages/music-core/src/sfx/sfx2/load.ts), one or two in a deck */
const soundGroups = Object.fromEntries(
  (
    'adventure ambience animals cinema devices edit-kit explain film-craft film-kitchen ' +
    'film-life film-machines film-things game-kit home instruments machines materials ' +
    'people-sport percussion places playful signals stings ui-games ui-sets'
  )
    .split(' ')
    .map((group) => [
      `packages/music-core/src/sfx/sfx2/${group}.ts`,
      'a built-in sound past the first 101, which a .pptx holds as a WAV: few decks have one',
    ]),
)

const tiff = 'a gap, 35 KB: a file with a TIFF picture does not open for the first time offline'
const colours = 'colours: without the connection the file opens as plain text'
/**
 * What reads a file of each kind off the page, asked for its parts as a save is: a part that
 * does not load keeps the file closed (docs/spec/shell.md, Idle preload of the main editors).
 */
export const openCode: Partial<Record<EditorKind, KindSaves>> = {
  docs: {
    formats: [],
    starts: [
      'apps/docs/src/renderer/parse-worker.ts',
      'packages/markdown-docx/src/markup-worker.ts',
    ],
    leaves: {
      'packages/docx-engine/src/tiff.ts': tiff,
      'packages/docx-engine/src/metafile.ts':
        "EMF and WMF: the page reads the file instead, with the decoder in Sheets' offline list",
    },
  },
  ...Object.fromEntries(
    ['slides', 'design'].map((kind) => [
      kind,
      {
        formats: [],
        starts: ['packages/pptx-artboard/src/pptxImport.worker.ts'],
        leaves: { 'packages/docx-engine/src/tiff.ts': tiff },
      },
    ]),
  ),
  code: {
    formats: [],
    starts: ['apps/code/src/languages.ts', 'packages/markdown-docx/src/markup-worker.ts'],
    leaves: {
      'packages/markdown-docx/src/editor.ts': "Docs' reading; the preview takes the tokens alone",
      'apps/code/src/legacy-languages.ts': colours,
      ...Object.fromEntries(
        ['json', 'xml', 'yaml', 'python'].map((language) => [
          `node_modules/@codemirror/lang-${language}/dist/index.js`,
          colours,
        ]),
      ),
    },
  },
  pdf: { formats: [], starts: ['apps/pdf/src/engine/pdfium/pdfium.worker.ts'] },
  music: { formats: [], starts: ['apps/music/src/import-worker.ts'] },
  image: { formats: [], starts: ['packages/image-editor/src/formats/formats.worker.ts'] },
  cad: { formats: [], starts: ['packages/viewer-cad/src/parse-worker.ts'] },
  paged: { formats: [], starts: ['packages/viewer-paged/src/djvu-worker.ts'] },
  model: { formats: [], starts: ['packages/viewer-model/src/obj.worker.ts'] },
}

const glad = {
  formats: ['glad', 'recovery'],
  starts: [
    'packages/artboard/src/mount.ts',
    'packages/artboard/src/export/glad-package.ts',
    'packages/artboard/src/export/glad-jobs.ts',
    'packages/artboard/src/export/glad.worker.ts',
    'packages/artboard/src/fonts/embedding.ts',
  ],
  leaves: {
    'packages/artboard/src/export/hyperframes/import.ts': opening,
    'packages/artboard/src/export/hyperframes/index.ts': export_,
    'packages/artboard/src/export/remotion/index.ts': export_,
    'packages/artboard/src/export/handouts.ts': export_,
    'packages/artboard/src/export/docx.ts': export_,
    'packages/artboard/src/export/pdf.ts': export_,
    'packages/artboard/src/export/dialog-exports.ts': export_,
    'packages/artboard/src/export/pptx-pages.ts': export_,
    'packages/artboard/src/components/dialogs/export-formats.ts': export_,
    'packages/artboard/src/library-insert.ts': 'what a library inserts',
    'packages/pdf-text/src/subset.ts':
      'cuts a font no save has embedded before, 195 KB: made offline, a save leaves it a name',
    ...fontkit,
  },
  never: notText,
}

export const saveCode: Record<Exclude<EditorKind, ViewerKindOf>, KindSaves> = {
  docs: {
    formats: 'docx docm dotx dotm gladdoc txt md markdown html htm encoding recovery'.split(' '),
    starts: [
      'apps/docs/src/web/capture-as.ts',
      'apps/docs/src/web/save-encode.ts',
      'apps/docs/src/web/markdown-session.ts',
      'apps/docs/src/web/text-format-adapter.ts',
      'apps/docs/src/renderer/doc-bytes.ts',
      'apps/docs/src/renderer/docx-build-jobs.ts',
      'apps/docs/src/renderer/docx-build.worker.ts',
      'apps/docs/src/renderer/font-embed-save.ts',
      'apps/docs/src/renderer/model3d-open.ts',
      'packages/docx-engine/src/glad/sha256-hex.ts',
    ],
    leaves: {
      'packages/docs-core/src/model3d/lazy.ts': "the 3D ops and the drawing of a model's picture",
      'packages/docx-engine/src/metafile.ts': opening,
      'packages/docx-engine/src/tiff.ts': opening,
      'packages/markdown-docx/src/docx.ts': 'a Markdown file as Word, which Docs writes itself',
      ...fontkit,
    },
    idle: {
      formats: ['gladdoc', 'md', 'markdown', 'html', 'htm'],
      modules: {
        'packages/markdown-docx/src/index.ts': 'the Markdown and HTML writer, 130 KB',
        'apps/docs/src/web/gladdoc-format.ts': 'the .gladdoc writer, 30 KB',
      },
    },
    online: { doc: converter, odt: converter, rtf: converter },
  },
  sheets: {
    formats: ['xlsx', 'xlsm', 'gladsheet', 'csv', 'tsv', 'json', 'encoding', 'recovery'],
    starts: [
      'apps/sheets/src/web/bridge.ts',
      'apps/sheets/src/web/save-refused.ts',
      'apps/sheets/src/web/gladsheet-format.ts',
      'apps/sheets/src/web/engine-tasks.ts',
      'apps/sheets/src/web/engine.worker.ts',
      // the shell's own Save As asks it whether the format draws text (lib/workspace/fonts.ts);
      // the other kinds that keep it have it in their opening or their font embedding
      'packages/fonts/src/substitution.ts',
    ],
    leaves: {
      'packages/platform/src/native-sheets.ts': desktop,
      'packages/sheets-core/src/number-format-ids.ts': opening,
      'packages/sheets-core/src/json-table.ts': opening,
      'packages/xlsx-gateway/src/gateway/xlsx-pivot.ts': opening,
      'packages/xlsx-gateway/src/glad/csv-import.ts': opening,
      'packages/ooxml-repair/src/doc-info.ts': opening,
      'apps/sheets/src/web/print-pages.ts': 'printing',
      'apps/sheets/src/renderer/font-report.ts': 'the missing-fonts notice',
      'packages/fonts/src/hosted.ts': 'the missing-fonts notice',
      'packages/fonts/src/device.ts': 'the missing-fonts notice',
    },
    online: { xls: converter, ods: converter },
  },
  slides: {
    ...glad,
    formats: [...glad.formats, 'pptx', 'pptm', 'ppsx'],
    starts: [
      ...glad.starts,
      'packages/artboard/src/export/pptx-write.ts',
      'packages/artboard/src/export/pptx-file.ts',
      'packages/pptx-artboard/src/save-elements.ts',
      'packages/pptx-artboard/src/pptxSave.worker.ts',
    ],
    leaves: {
      ...glad.leaves,
      'packages/artboard/src/export/video/index.ts': livingClip,
      'packages/artboard/src/export/video/encoder.ts': livingClip,
      'packages/artboard/src/export/video/living-picture.ts': livingClip,
      // without it the save goes on and names the Voice recording as left out
      'packages/audio-core/src/encoders/m4a.ts': aac,
      'packages/audio-core/src/encoders/mp3.ts': talkIsM4a,
      'packages/audio-core/src/flac.ts': talkIsM4a,
      'packages/audio-core/src/project-media.ts': talkIsM4a,
    },
    idle: {
      formats: [],
      modules: {
        'packages/artboard/src/talk/narration.ts':
          "a recorded talk as PowerPoint's narration, with Mediabunny: few decks have one",
        ...soundGroups,
      },
    },
    online: { ppt: converter, odp: converter },
  },
  design: glad,
  pdf: {
    formats: ['pdf', 'recovery'],
    starts: [
      'apps/pdf/src/app/document/finishedSave.ts',
      'apps/pdf/src/engine/pdfdoc/finish-off-page.ts',
      'apps/pdf/src/engine/pdfdoc/finish-save.worker.ts',
      'apps/pdf/src/engine/pdfium/undrawn-text.ts',
      'apps/pdf/src/engine/fonts/fallback.ts',
      'apps/pdf/src/engine/fonts/embedded-text.ts',
    ],
    leaves: {
      'packages/pdf-text/src/index.ts': woff2,
      'packages/pdf-text/src/faces.ts': woff2,
    },
    never: notText,
  },
  code: {
    // one writer for every extension, which only chooses the colouring
    formats: [...kindRegistry.code.extensions, 'csv', 'tsv', 'encoding', 'recovery'],
    starts: ['apps/code/src/mount.svelte.ts'],
    leaves: {
      'apps/code/src/html-word.ts': export_,
      'packages/ebook/src/html-epub.ts': export_,
      'packages/markdown-docx/src/index.ts': export_,
      'packages/ooxml-repair/src/index.ts': "an export's pictures",
    },
    idle: {
      formats: ['json', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv', 'srt', 'vtt'],
      modules: { 'apps/code/src/convert/data.ts': 'Save As between the data formats, 40 KB' },
    },
  },
  music: {
    formats: ['gladmusic', 'recovery'],
    starts: ['apps/music/src/mount.svelte.ts'],
    leaves: {
      'apps/music/src/import-score.ts':
        "a file's opening, and the check of a long score's recovery copy, which the page makes without it",
      'packages/music-core/src/interchange/mscx.ts': opening,
      'apps/music/src/reference/recording.ts': 'a reference recording',
      'apps/music/src/score-export.ts': export_,
      'apps/music/src/stems.ts': export_,
      'apps/music/src/audio-encode.ts': export_,
      'packages/music-core/src/wav.ts': export_,
      'packages/audio-core/src/sound-write.ts': export_,
      'node_modules/fflate/esm/browser.js': export_,
      'packages/zip-gate/src/glad/index.ts': mxl,
      'packages/platform/src/zip-parts.ts': mxl,
      'packages/platform/src/content-digest-off-page.ts': "the shell's, kept with its own parts",
    },
    never: { musicxml: newScore, mid: newScore, midi: newScore, abc: newScore, ...notText },
  },
  image: {
    formats: 'png jpg jpeg webp avif gif tif tiff psd gladimage tga bmp ico recovery'.split(' '),
    starts: [
      'packages/image-editor/src/shell.svelte.ts',
      'packages/image-editor/src/codec.ts',
      'packages/image-editor/src/animation/encode.ts',
      'packages/image-editor/src/formats/run.ts',
      'packages/image-editor/src/formats/formats.worker.ts',
    ],
    leaves: {
      'packages/image-editor/src/formats/pdf-page.ts': opening,
      'packages/image-editor/src/formats/heic.ts': opening,
      'packages/image-editor/src/formats/raw-preview.ts': opening,
      'packages/image-editor/src/formats/orient.ts': opening,
      'packages/image-editor/src/text/commit.ts': opening,
      ...adjustmentPanels,
      'packages/platform/src/desktop-folder.ts': desktop,
      'packages/platform/src/desktop-git.ts': desktop,
      'packages/platform/src/desktop-network.ts': desktop,
    },
    idle: {
      formats: ['avif'],
      modules: { 'packages/image-editor/src/formats/avif-encode.ts': 'the AVIF encoder, 830 KB' },
    },
    never: { svg: 'opens as pixels and asks for another type', ...notText },
  },
  svg: {
    formats: ['svg', 'recovery'],
    starts: ['apps/svg/src/mount.ts', 'apps/svg/src/io/svg-copy-worker.ts'],
    leaves: {
      'packages/ui/src/svelte/ToastHost.svelte': 'a notice, tried again with the next one',
      'apps/svg/src/io/headless-export.ts': export_,
    },
    never: { encoding: 'always written in UTF-8' },
  },
  audio: {
    formats: ['wav', 'flac', 'mp3', 'ogg', 'opus', 'gladaudio', 'gladsound', 'recovery'],
    starts: [
      'apps/audio/src/project.ts',
      'apps/audio/src/sound-info.ts',
      'apps/audio/src/encode/save.ts',
      'apps/audio/src/encode/worker.ts',
      'packages/audio-core/src/encoders/encode.ts',
    ],
    leaves: {
      'apps/audio/src/score.ts': 'a song made sound, when it opens or its Music tab saves',
      'apps/audio/src/encode/pcm.ts': 'where there is no Worker, which every browser has',
      'apps/audio/src/encode/m4a.ts': aac,
      'packages/audio-core/src/encoders/m4a.ts': aac,
      'packages/audio-core/src/encoders/aac-choice.ts': aac,
      'packages/platform/src/desktop-folder.ts': desktop,
      'packages/platform/src/desktop-git.ts': desktop,
      'packages/platform/src/desktop-network.ts': desktop,
    },
    online: { m4a: aac },
    never: { mp4: soundOnly, webm: soundOnly, mov: soundOnly, m4v: soundOnly, ...notText },
  },
  subtitles: {
    formats: 'srt vtt ass ssa sbv ttml dfxp lrc encoding recovery'.split(' '),
    // file.ts is in the opening, whose modules the walk does not follow
    starts: ['apps/subtitles/src/mount.svelte.ts', 'packages/subtitles-core/src/file.ts'],
  },
  scene3d: {
    formats: ['glb', 'obj', 'stl', 'recovery'],
    starts: ['apps/scene3d/src/mount.svelte.ts', 'packages/scene3d-core/src/io/save.ts'],
    never: notText,
  },
}
