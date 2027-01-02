// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { dirname, join } from 'node:path/posix'
import { describe, expect, it } from 'vitest'
import {
  dialogShared,
  editorHelpers,
  opCheck,
  sharedHelpers,
  shapeGeometry,
  uiShapes,
} from '../config/shared-helpers'
import { sharedLibraryChunk } from '../config/shared-library-chunk'
import { audioLikely, docsLikely } from '../src/kind-build-rules'

const repo = resolve(__dirname, '../../..')

describe('shared helpers in the svelte chunk', () => {
  it('the Trusted Types policy joins the svelte chunk with the other shared helpers, and none of them imports anything', () => {
    const files = [
      'packages/ui/src/scroll-into-view.ts',
      'packages/platform/src/yield-to-main.ts',
      'packages/platform/src/trusted-types.ts',
      // the worker task runner Audio, Music and Image open with: its own 1 KB chunk put
      // Audio's first open one request over its budget once the Beta editors shared it
      'packages/platform/src/worker-task.ts',
      // the menu placement every right-click menu uses: its own 3 KB chunk put Slides,
      // Design and Music one request over their budgets (and cost the shell a request)
      'packages/ui/src/menu-position.ts',
      // the stored preferences' safe reads and writes: the shell, Docs and the editor helpers
      'packages/platform/src/local-pref.ts',
      // the byte compare of the shell's storage and Audio's saves: in the platform's entry
      // chunk it brought that 9 KB chunk into Audio's first open, the only one without it
      'packages/platform/src/same-bytes.ts',
      // which window holds the desktop app's IPC: a chunk of its own put the desktop build's
      // initial JavaScript over its budget
      'packages/platform/src/desktop-window.ts',
      // the input method check of the shell, command search and the AI panel
      'packages/ui/src/composing.ts',
    ]
    // the front signal of every tab joins SVG's format-version chunk instead: left to Rollup
    // it brought a 70 KB shell chunk into SVG's first open, in this chunk it put Image's and
    // Code's over their budgets
    expect(sharedHelpers.test('/repo/packages/platform/src/front.ts')).toBe(false)
    expect(sharedLibraryChunk('/repo/packages/platform/src/front.ts')).toBe('format-version')
    for (const file of files) {
      expect(sharedHelpers.test(`/repo/${file}`)).toBe(true)
      expect(readFileSync(resolve(repo, file), 'utf8')).not.toMatch(
        /^\s*import\s(?!type\s)[^'"]*['"]/m,
      )
    }
    expect(sharedHelpers.test('/repo/packages/platform/src/trusted-types.test.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/platform/src/timed-worker.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/ui/tests/menu-position.test.ts')).toBe(false)
  })
})

describe("the editors' shared helpers", () => {
  it("join the FileMenu chunk the editors open with, not the shell's initial svelte chunk", () => {
    // the reuse audit's helpers: each was a chunk of its own (one request more in many
    // first opens), and in the svelte chunk they cost the shell's first load 0.7 KB Brotli
    const files = [
      'packages/platform/src/escape.ts',
      'packages/platform/src/base64.ts',
      'packages/platform/src/cut-text.ts',
      'packages/platform/src/lazy-agent-surface.ts',
      'packages/ui/src/editable-target.ts',
      'packages/i18n/src/lazy-strings.ts',
      // the toast bus every editor opens with, and the loader of first-use parts (Docs, the
      // artboard editor) that reports to it: each a chunk of its own otherwise
      'packages/ui/src/toast-bus.ts',
      'packages/ui/src/svelte/lazy-part.svelte.ts',
      // the one-time stylesheet helper of the menu bar and the dialog frame styles
      'packages/ui/src/styles-once.ts',
      // the lazy dictionary whose labels follow their language (Settings, late strings, lists)
      'packages/ui/src/svelte/reactive-strings.svelte.ts',
      // the AI mark's loader, which must survive a failed load of the mark's own chunk
      'packages/ui/src/ai-mark-load.ts',
      'packages/ui/src/optional-load.ts',
    ]
    for (const file of files) {
      expect(editorHelpers.test(`/repo/${file}`)).toBe(true)
      expect(sharedHelpers.test(`/repo/${file}`)).toBe(false)
      expect(sharedLibraryChunk(`/repo/${file}`)).toBe('FileMenu')
      // nothing outside @gladoffice/i18n, which is in the svelte chunk, and this chunk
      const imports = [
        ...readFileSync(resolve(repo, file), 'utf8').matchAll(
          /^\s*import\s(?!type\s)[^'"]*['"]([^'"]+)['"]/gm,
        ),
      ].map((match) => match[1])
      expect(
        imports.every((name) =>
          [
            './index',
            './optional-load',
            '@gladoffice/ui/toast-bus',
            '@gladoffice/i18n/lazy-strings',
            // in the svelte chunk, which every opening loads
            '@gladoffice/platform/local-pref',
            './letter-key',
          ].includes(name),
        ),
      ).toBe(true)
    }
    // the one AI mark (ai.md, AI mark) stays out of this chunk: the image editor, which shows no
    // AI control, loads it at first open
    for (const file of ['packages/ui/src/ai-mark.ts', 'packages/ui/src/svelte/AiMark.svelte'])
      expect(sharedLibraryChunk(`/repo/${file}`), file).toBe('AiMark')
    // the render tool's catalog entry rides with the export settings: Docs, PDF and Code
    // load both, so it is no file of its own in their first opens
    for (const file of [
      'packages/platform/src/agent-render-tool.ts',
      'packages/platform/src/export-settings.ts',
    ])
      expect(sharedLibraryChunk(`/repo/${file}`), file).toBe('export-settings')
    // the app's rule for middle, Ctrl and ⌘ clicks: one lazy chunk the shell and every editor
    // frame load after their first paint (docs/spec/shell.md, Links to routes; coordinator,
    // owner-delegated, 2026-11-20); it imports only the platform and its own rule
    // with the libraries' search lexicon hook and the shell's call that provides it (libraries.md, 9)
    for (const file of [
      'packages/ui/src/in-app-clicks.ts',
      'apps/web/src/middle-click.ts',
      'packages/platform/src/search-lexicon.ts',
      'apps/web/src/library-search.ts',
      // what a click needs at once, and the first paint does not (quality.md, Bug reports)
      'packages/platform/src/report-page.ts',
      'packages/platform/src/report-text.ts',
      'packages/platform/src/format-categories.ts',
      'apps/web/src/lib/theme-reveal.ts',
    ]) {
      expect(editorHelpers.test(`/repo/${file}`)).toBe(false)
      expect(sharedLibraryChunk(`/repo/${file}`)).toBe('middle-click')
      const imports = [
        ...readFileSync(resolve(repo, file), 'utf8').matchAll(
          /^\s*import\s(?!type\s)[^'"]*['"]([^'"]+)['"]/gm,
        ),
      ].map((match) => match[1])
      expect(
        imports.every(
          (name) =>
            name === '@gladoffice/platform' ||
            name === '@gladoffice/platform/local-pref' ||
            name === '@gladoffice/ui/in-app-clicks' ||
            name === '@gladoffice/platform/search-lexicon' ||
            // the report's own modules, and the part of it every opening has already
            name === './error-report' ||
            name === './report-text' ||
            name === './format-categories',
        ),
      ).toBe(true)
    }
    for (const file of ['CommandPalette', 'Dialogs'])
      expect(sharedLibraryChunk(`/repo/apps/web/src/components/${file}.svelte`)).toBe(
        'command-palette',
      )
    // the package folders' table, in memory before a first save asks it (gladdoc.md, Ownership)
    expect(sharedLibraryChunk('/repo/apps/web/src/package-formats.ts')).toBe('command-palette')
    // the strip of what an import found joins the lock code every session's first file loads
    for (const file of [
      'components/ImportStrip.svelte',
      'components/TabMenu.svelte',
      'components/TabPlayback.svelte',
      'components/EditorChoiceStrip.svelte',
      'import-report.ts',
      'lib/workspace/copy-limit.ts',
    ])
      expect(sharedLibraryChunk(`/repo/apps/web/src/${file}`), file).toBe('file-lock')
    for (const file of ['unknown-file.ts', 'hyperframes.ts'])
      expect(sharedLibraryChunk(`/repo/apps/web/src/${file}`), file).toBe('unknown-file')
    // the playback report of Music, Audio, the video viewer and the artboard (shell.md): a
    // chunk of its own, so the openings that never play do not carry it; it imports nothing
    const playback = 'packages/platform/src/playback.ts'
    expect(editorHelpers.test(`/repo/${playback}`)).toBe(false)
    expect(sharedLibraryChunk(`/repo/${playback}`)).toBe('playback')
    expect(readFileSync(resolve(repo, playback), 'utf8')).not.toMatch(
      /^\s*import\s(?!type\s)[^'"]*['"]/m,
    )
    // a long save's keep-alive, which Audio opens with and the Subtitle editor shares
    const beat = 'packages/platform/src/with-beat.ts'
    expect(sharedLibraryChunk(`/repo/${beat}`)).toBe('playback')
    expect(readFileSync(resolve(repo, beat), 'utf8')).not.toMatch(/^\s*import\s/m)
    // the sound output Music, Audio and the music library open, and its failure's words on use
    for (const pkg of ['platform', 'ui']) {
      const output = `packages/${pkg}/src/sound-output.ts`
      expect(sharedLibraryChunk(`/repo/${output}`)).toBe('playback')
      expect(readFileSync(resolve(repo, output), 'utf8')).not.toMatch(/^\s*import\s(?!type\s)/m)
    }
    expect(sharedLibraryChunk('/repo/packages/ui/src/sound-output/strings.ts')).not.toBe('playback')
    // the platform's errors and text decoding, out of its entry chunk: the viewers, the image
    // editor and the SVG editor open with them alone; they import nothing but each other
    for (const file of [
      'packages/platform/src/errors.ts',
      'packages/platform/src/browser-limit.ts',
      'packages/platform/src/text.ts',
    ]) {
      expect(sharedLibraryChunk(`/repo/${file}`)).toBe('platform-text')
      const imports = [
        ...readFileSync(resolve(repo, file), 'utf8').matchAll(
          /^(?:import|export)\s(?!type\s)[^;'"]*\sfrom\s'([^']+)'/gm,
        ),
      ].map((match) => match[1])
      expect(
        imports.every((name) => name === './browser-limit'),
        file,
      ).toBe(true)
    }
    // the Motion setting: the shell and the artboard's player read it, Audio does not; in the
    // svelte chunk it put Audio's first open over its budget (build 28: 811 ms of 810). It
    // imports only local-pref, which is in the svelte chunk every opening loads.
    const motion = 'packages/platform/src/motion-level.ts'
    expect(sharedHelpers.test(`/repo/${motion}`)).toBe(false)
    expect(sharedLibraryChunk(`/repo/${motion}`)).toBe('platform-text')
    expect(
      [
        ...readFileSync(resolve(repo, motion), 'utf8').matchAll(
          /^import\s(?!type\s)[^;'"]*\sfrom\s'([^']+)'/gm,
        ),
      ].map((match) => match[1]),
    ).toEqual(['./local-pref'])
    expect(readFileSync(resolve(repo, 'packages/platform/src/local-pref.ts'), 'utf8')).not.toMatch(
      /motion/i,
    )
    expect(sharedLibraryChunk('/repo/packages/platform/src/text-legacy.ts')).toBeUndefined()
    // the package part path loads on use only (PowerPoint and 3D import)
    expect(editorHelpers.test('/repo/packages/platform/src/part-path.ts')).toBe(false)
    expect(editorHelpers.test('/repo/packages/platform/tests/escape.test.ts')).toBe(false)
  })
})

describe("Audio's effect chunk", () => {
  it('the Audio editor preloads the project reader after its opening, so a project opens offline', () => {
    const likely = (id: string) => audioLikely.some(({ module }) => module.test(id))
    expect(likely('/repo/apps/audio/src/project.ts')).toBe(true)
    // a save re-encodes an edited clip's source as FLAC (project-media.ts)
    expect(likely('/repo/packages/audio-core/src/flac.ts')).toBe(true)
    expect(likely('/repo/apps/audio/src/project.test.ts')).toBe(false)
  })

  it('the effect dialog and the ducking settings join the effect runner, one chunk on first use', () => {
    for (const file of [
      'apps/audio/src/EffectDialog.svelte',
      'apps/audio/src/EffectDialog.svelte?svelte&type=style&lang.css',
      'apps/audio/src/DuckingFields.svelte',
      'apps/audio/src/effect-run.ts',
    ])
      expect(sharedLibraryChunk(`/repo/${file}`)).toBe('effect-run')
    // fetched while idle after the opening, so both work offline
    for (const file of ['EffectDialog.svelte', 'DuckingFields.svelte', 'effect-run.ts'])
      expect(audioLikely.some(({ module }) => module.test(`/repo/apps/audio/src/${file}`))).toBe(
        true,
      )
    // the Effects menu's list stays in the first open; the Worker is bundled on its own
    expect(sharedLibraryChunk('/repo/apps/audio/src/effects.ts')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/apps/audio/src/effect.worker.ts')).toBeUndefined()
  })
})

describe('the shortcut-table chunk', () => {
  it("Code & Text's and Audio's shortcuts lists, their key tables and the table helper are one chunk", () => {
    for (const file of [
      'apps/code/src/ShortcutsList.svelte',
      'apps/code/src/shortcut-rows.ts',
      'apps/audio/src/ShortcutsList.svelte',
      'apps/audio/src/shortcut-rows.ts',
      'packages/ui/src/shortcut-table.ts',
    ])
      expect(sharedLibraryChunk(`/repo/${file}`), file).toBe('shortcut-table')
    // the other editors' lists keep their own chunks
    expect(sharedLibraryChunk('/repo/apps/music/src/ShortcutsList.svelte')).toBeUndefined()
  })
})

describe('the sound-tags chunk', () => {
  it('the tag reader, the one Info writer and the save encoder are one chunk, and nothing else joins it', () => {
    // review r10 P3: sound-write had no chunk of its own and loaded after tags-file
    for (const file of ['tags-file.ts', 'sound-write.ts', 'channel-mask.ts', 'sniff.ts'])
      expect(sharedLibraryChunk(`/repo/packages/audio-core/src/${file}`)).toBe('sound-tags')
    // a WAV's cue points: never in the MP3 encoder's chunk (docs/spec/audio.md, Budgets)
    expect(sharedLibraryChunk('/repo/packages/audio-core/src/wav-labels.ts')).toBe('sound-tags')
    // the Audio editor's use of them joins it: no request of its own
    expect(sharedLibraryChunk('/repo/apps/audio/src/sound-info.ts')).toBe('sound-tags')
    // every save of a sound loads the chunk before it encodes (build 27: Audio's first open
    // was 812 ms of its 810 ms budget with the encoder in it)
    expect(sharedLibraryChunk('/repo/apps/audio/src/encode/save.ts')).toBe('sound-tags')
    expect(sharedLibraryChunk('/repo/apps/audio/src/formats.ts')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/apps/audio/src/encode/m4a.ts')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/packages/audio-core/src/tags.ts')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/apps/audio/src/sound-info.test.ts')).toBeUndefined()
  })

  it("the Info op and the common metadata it reads are in no static import of Audio's op engine", () => {
    // 2.5 KB of Audio's first open, for an op that only an agent or the CLI gives
    for (const file of ['ops-meta.ts', 'project-meta.ts', 'recovery-source.ts'])
      expect(sharedLibraryChunk(`/repo/packages/audio-core/src/${file}`)).toBe('sound-tags')
    for (const file of ['ops.ts', 'op-specs.ts', 'model.ts'])
      expect(
        readFileSync(resolve(repo, 'packages/audio-core/src', file), 'utf8'),
        file,
      ).not.toMatch(
        /^(?:import|\}) (?!type )[^\n]*from '(?:\.\/(?:ops|project)-meta|@gladoffice\/gladformat\/metadata[^']*)'/m,
      )
  })

  it('the Audio editor loads it with an opened sound file, out of its first open, preloaded after it', () => {
    const mount = readFileSync(resolve(repo, 'apps/audio/src/mount.svelte.ts'), 'utf8')
    // no value import: only types come statically (Audio's first open budget)
    expect(mount).not.toMatch(
      /^import \{[^}]*\} from '(?:@gladoffice\/audio-core\/(?:tags-file|sound-write)|\.\/sound-info)'$/m,
    )
    expect(mount).toMatch(/import\(\s*'\.\/sound-info'\s*\)/)
    // nor the save encoder: it comes with the chunk (soundInfoParts)
    expect(mount).not.toMatch(/^\s*encode,$/m)
    // nor the One save rule's choice of bytes (build 28: Audio 810 ms of 810 with it)
    expect(mount).not.toMatch(/planSave\(|withWavLabels|MixTooLongError/)
    expect(mount).toMatch(/const \{ soundBytes \} = tagParts \?\? \(await loadTagParts\(\)\)/)
    expect(readFileSync(resolve(repo, 'apps/audio/src/formats.ts'), 'utf8')).not.toMatch(
      /export async function encode\(/,
    )
    const rules = readFileSync(resolve(repo, 'apps/web/src/kind-build-rules.ts'), 'utf8')
    expect(rules).toContain(
      String.raw`/\/(?:packages\/audio-core\/src\/(?:tags-file|sound-write)|apps\/audio\/src\/(?:sound-info|encode\/save))\.ts$/`,
    )
  })
})

describe('the ogg-opus chunk', () => {
  it("Save As Ogg Opus's mix-down and encoder are one chunk, apart from the MP3 encoder and the video export", () => {
    for (const file of ['encode.ts', 'opus.ts', 'resample-stereo.ts'])
      expect(sharedLibraryChunk(`/repo/packages/audio-core/src/encoders/${file}`), file).toBe(
        'ogg-opus',
      )
    // the format check loads alone with the Save As list; the MP3 encoder stays apart
    expect(
      sharedLibraryChunk('/repo/packages/audio-core/src/encoders/opus-config.ts'),
    ).toBeUndefined()
    expect(sharedLibraryChunk('/repo/packages/audio-core/src/encoders/mp3.ts')).toBeUndefined()
  })

  it("the FLAC encoder Audio preloads is a chunk of its own, never in the MP3 encoder's", () => {
    expect(sharedLibraryChunk('/repo/packages/audio-core/src/flac.ts')).toBe('flac')
    // the encoder it wraps, which imports nothing at run time
    expect(sharedLibraryChunk('/repo/packages/music-core/src/flac.ts')).toBe('flac')
    expect(sharedLibraryChunk('/repo/packages/audio-core/src/flac-decode.ts')).toBeUndefined()
  })
})

describe('the shapes chunk', () => {
  it('the shape gallery and its clip paths are one chunk, and nothing else joins it', () => {
    expect(uiShapes.test('/repo/packages/ui/src/shape-clip.ts')).toBe(true)
    expect(uiShapes.test('/repo/packages/ui/src/shape-library.ts')).toBe(true)
    expect(uiShapes.test('/repo/packages/ui/src/shape-library.test.ts')).toBe(false)
    expect(uiShapes.test('/repo/packages/pptx-render/src/preset-geometry.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/ui/src/shape-clip.ts')).toBe(false)
  })

  it("MenuSelect is apart from the helpers of every menu, so Code's and Audio's openings load no Select", () => {
    expect(sharedLibraryChunk('/repo/packages/ui/src/svelte/MenuSelect.svelte')).toBe('menu-select')
    expect(sharedLibraryChunk('/repo/packages/ui/src/svelte/menu.ts')).toBe('menu-helpers')
  })

  it('the unit box, the number field with a unit and the unit parser are one chunk', () => {
    for (const file of [
      'packages/ui/src/units.ts',
      'packages/ui/src/unit-box.css?inline',
      'packages/ui/src/svelte/UnitBox.svelte',
      'packages/ui/src/svelte/UnitField.svelte',
    ])
      expect(sharedLibraryChunk(`/repo/${file}`), file).toBe('unit-field')
    expect(sharedLibraryChunk('/repo/packages/ui/src/svelte/SliderField.svelte')).toBeUndefined()
  })

  it('the shape path builders join the preset geometry, which Docs opens with, never the shapes chunk', () => {
    expect(shapeGeometry.test('/repo/packages/ui/src/shape-paths.ts')).toBe(true)
    expect(shapeGeometry.test('/repo/packages/pptx-render/src/preset-geometry.ts')).toBe(true)
    expect(uiShapes.test('/repo/packages/ui/src/shape-paths.ts')).toBe(false)
    expect(shapeGeometry.test('/repo/packages/ui/src/shape-clip.ts')).toBe(false)
  })
})

describe("Docs' right-click menu chunk", () => {
  it("the menu's model joins the menu's chunk with the spelling it imports", () => {
    // in a chunk of its own, shared with the dialogs, the two chunks imported each other
    for (const file of [
      'apps/docs/src/web-svelte/ContextMenu.svelte',
      'apps/docs/src/renderer/context-menu-model.ts',
      'apps/docs/src/renderer/desktop-spelling.ts',
    ])
      expect(sharedLibraryChunk(`/repo/${file}`), file).toBe('format-dialog-session.svelte')
  })

  it("the style cards' menu is one chunk with Paste Options, which loads as soon", () => {
    for (const file of [
      'apps/docs/src/web-svelte/PasteOptions.svelte',
      'apps/docs/src/web-svelte/StyleMenu.svelte',
      'apps/docs/src/renderer/style-form.ts',
    ])
      expect(sharedLibraryChunk(`/repo/${file}`), file).toBe('PasteOptions')
  })
})

describe('the design editor in the export-fonts chunk', () => {
  it('the capability registry joins a chunk Design and Slides open with, never the shell', () => {
    const file = 'packages/artboard/src/host/capabilities.ts'
    expect(sharedLibraryChunk(`/repo/${file}`)).toBe('export-fonts')
    expect(sharedHelpers.test(`/repo/${file}`)).toBe(false)
    // no imports but types: a manual chunk takes in what its modules import
    expect(readFileSync(resolve(repo, file), 'utf8')).not.toMatch(
      /^\s*import\s(?!type\s)[^'"]*['"]/m,
    )
    // the editor's core chunk, which export-fonts imports, imports the id helper
    for (const left of ['utils/id.ts', 'utils/factory.ts'])
      expect(sharedLibraryChunk(`/repo/packages/artboard/src/${left}`)).toBeUndefined()
  })
})

describe("the op checks' chunk", () => {
  it("the op aliases join the op checks' chunk", () => {
    // op-alias.ts on its own was one request more in Code's, Music's and Audio's first opens
    for (const file of ['packages/platform/src/op-check.ts', 'packages/platform/src/op-alias.ts']) {
      expect(sharedLibraryChunk(`/repo/${file}`)).toBe('op-check')
      // neither imports anything, so they take nothing else into the chunk
      expect(readFileSync(resolve(repo, file), 'utf8')).not.toMatch(
        /^\s*import\s(?!type\s)[^'"]*['"]/m,
      )
    }
    expect(opCheck.test('/repo/packages/platform/tests/op-alias.test.ts')).toBe(false)
    expect(opCheck.test('/repo/packages/platform/src/op-schema.ts')).toBe(false)
  })

  it("the gate and the tool schemas share the agent surface's chunk", () => {
    for (const file of ['agent-surface', 'op-catalog'])
      expect(sharedLibraryChunk(`/repo/packages/platform/src/${file}.ts`)).toBe('agent-surface')
  })
})

describe('the Keyboard shortcuts button', () => {
  it('the shortcuts button joins the FileMenu chunk and its list loads on use', () => {
    const button = '/repo/packages/ui/src/svelte/ShortcutsButton.svelte'
    expect(sharedLibraryChunk(button)).toBe('FileMenu')
    expect(sharedLibraryChunk(`${button}?svelte&type=style&lang.css`)).toBe('FileMenu')
    expect(
      sharedLibraryChunk('/repo/packages/ui/src/svelte/ShortcutsDialog.svelte'),
    ).toBeUndefined()
  })
})

describe('command search', () => {
  it('is one chunk on first use, and only its button and key are in the FileMenu chunk', () => {
    const ui = '/repo/packages/ui/src/command-search/'
    for (const file of [
      'open.ts',
      'build.ts',
      'match.ts',
      'dom.ts',
      'reveal.ts',
      'file-menu.ts',
      'recent.ts',
      'aliases.ts',
      'strings.ts',
      'index.ts',
      'locales/en.ts',
      'CommandSearch.svelte',
      'CommandSearch.svelte?svelte&type=style&lang.css',
      'command-search.css?inline',
    ])
      expect(sharedLibraryChunk(ui + file), file).toBe('command-search')
    expect(sharedLibraryChunk(`${ui}button.ts`)).toBe('FileMenu')
    // another language's strings and the aliases load for the language and editor that need them
    expect(sharedLibraryChunk(`${ui}locales/fr.ts`)).toBeUndefined()
    expect(sharedLibraryChunk(`${ui}aliases/image/en.ts`)).toBeUndefined()
  })
})

describe('the dialog chunk', () => {
  it('the modal contract, its Tab wrap, the in-view attachments and the author name are one chunk', () => {
    // the author name: the PDF editor and the artboard's Comments, the openings of this chunk
    for (const name of ['modal', 'dialog-tab', 'in-view', 'user-name']) {
      expect(dialogShared.test(`/repo/packages/ui/src/${name}.ts`)).toBe(true)
      expect(sharedLibraryChunk(`/repo/packages/ui/src/${name}.ts`)).toBe('dialog-tab')
    }
    expect(dialogShared.test('/repo/packages/ui/tests/modal.test.ts')).toBe(false)
    expect(dialogShared.test('/repo/packages/ui/src/svelte/ToastHost.svelte')).toBe(false)
  })
})

describe('the version history chunk', () => {
  it('the store, its actions and the dialog are one chunk; the shell keeps what it shares', () => {
    // docs/spec/version-history.md, Code and budgets
    for (const file of [
      'versions/store.ts',
      'versions/actions.ts',
      'components/VersionHistoryDialog.svelte',
      'components/VersionHistoryDialog.svelte?svelte&type=style&lang.css',
    ])
      expect(sharedLibraryChunk(`/repo/apps/web/src/${file}`), file).toBe('version-history')
    for (const file of ['lib/workspace/save.ts', 'lib/workspace/tabs.ts'])
      expect(sharedLibraryChunk(`/repo/apps/web/src/${file}`), file).toBeUndefined()
    // a file's SHA-256 is a small chunk of its own, not the shell's initial one; its worker
    // part loads on use with the timed worker
    expect(sharedLibraryChunk('/repo/packages/platform/src/content-digest.ts')).toBeUndefined()
    for (const file of ['content-digest-off-page.ts', 'content-digest-job.ts'])
      expect(sharedLibraryChunk(`/repo/packages/platform/src/${file}`), file).toBe('off-thread')
  })
})

describe('Smart Upscale & Enhance', () => {
  it('its dialog, client and tile maths are one chunk on use; the commands and the worker side stay out', () => {
    for (const file of [
      'image-editor/src/size/upscale-picture.ts',
      'cutout/src/upscale-dialog.ts',
      'cutout/src/upscale-client.ts',
      'cutout/src/upscale-tiles.ts',
      'cutout/src/colorize.ts',
      'cutout/src/colorize-client.ts',
      'cutout/src/UpscaleDialog.svelte',
      'cutout/src/UpscaleDialog.svelte?svelte&type=style&lang.css',
    ])
      expect(sharedLibraryChunk(`/repo/packages/${file}`), file).toBe('upscale')
    // the commands import the editor, which Design and Slides do not load with the dialog
    for (const file of ['upscale-command.ts', 'colorize-command.ts'])
      expect(sharedLibraryChunk(`/repo/packages/image-editor/src/size/${file}`), file).toBe(
        'upscale-command',
      )
    // the page side Remove Background shares with it is one small chunk of its own
    for (const file of ['client.ts', 'channel.ts'])
      expect(sharedLibraryChunk(`/repo/packages/cutout/src/${file}`), file).toBe('cutout-client')
    for (const file of ['worker.ts', 'protocol.ts', 'RemoveBackgroundDialog.svelte', 'folder.ts'])
      expect(sharedLibraryChunk(`/repo/packages/cutout/src/${file}`), file).toBeUndefined()
    // the step, which image ops take without the menu command, is with the sizes
    for (const file of ['resize.ts', 'upscale.ts'])
      expect(sharedLibraryChunk(`/repo/packages/image-editor/src/size/${file}`), file).toBe(
        'image-size',
      )
  })
})

describe('the image editor on use', () => {
  it('the long actions and the shortcuts list keys are one chunk; the first open keeps its own', () => {
    for (const file of [
      'editor/long-actions.ts',
      'editor/modal-answer.ts',
      'editor/LayersColumn.svelte',
      'LayerName.svelte',
      'layer-rows.ts',
      'paste.ts',
      'cutout.ts',
      'formats/PdfPage.svelte',
      'formats/PdfPage.svelte?svelte&type=style&lang.css',
      'frame-reach.ts',
      'key-sections.ts',
    ])
      expect(sharedLibraryChunk(`/repo/packages/image-editor/src/${file}`), file).toBe(
        'long-actions',
      )
    for (const file of ['keys.ts', 'editor/pointer.ts', 'editor/context.ts', 'shortcut-list.ts'])
      expect(sharedLibraryChunk(`/repo/packages/image-editor/src/${file}`), file).toBeUndefined()
  })

  it('pixels outside the canvas and the layers are a chunk of their own, as parts without the editor load them', () => {
    for (const name of [
      'outside',
      'doc-steps',
      'whole',
      'layers/composite',
      'layers/several',
      'adjust/registry',
      'adjust/levels.adjustment',
    ])
      expect(sharedLibraryChunk(`/repo/packages/image-editor/src/${name}.ts`)).toBe('image-outside')
  })

  it('what a batch recipe shares with the editor is code without its screen: the document, texts and sizes, a chunk each', () => {
    for (const [chunk, names] of Object.entries({
      'image-document': ['doc', 'pixels', 'selection', 'paint', 'brush/start'],
      'image-paint': [
        'stroke',
        'selection-shapes',
        'brush/media',
        'shape/drop-source',
        'patch',
        'tools/retouch/dabs',
      ],
      'image-text': ['text/commit', 'text/layout'],
      'image-size': ['size/resize', 'rotate/angle', 'text/affine', 'fit-into'],
    }))
      for (const name of names)
        expect(sharedLibraryChunk(`/repo/packages/image-editor/src/${name}.ts`), name).toBe(chunk)
  })

  it('the pixel filters are one chunk, without what layer styles, looks or the dialog load alone', () => {
    const apart = ['blur', 'blur-background', 'def', 'filter', 'load', 'look', 'run']
    const folder = resolve(import.meta.dirname, '../../../packages/image-editor/src/filters')
    const names = readdirSync(folder).filter((name) => /^[\w-]+\.ts$/.test(name))
    expect(names.length).toBeGreaterThan(apart.length)
    for (const name of names)
      expect(sharedLibraryChunk(`/repo/packages/image-editor/src/filters/${name}`), name).toBe(
        ['filter', 'run'].includes(name.slice(0, -3))
          ? 'image-looks'
          : name === 'blur.ts'
            ? 'image-outside'
            : apart.includes(name.slice(0, -3))
              ? name === 'look.ts'
                ? 'image-look-run'
                : undefined
              : 'image-filters',
      )
  })

  it('the small parts that load without the editor are with what loads them, never a chunk each', () => {
    // the whole editor's budget: 0.1 to 0.2 KB lost for every chunk of 0.3 KB
    const src = resolve(import.meta.dirname, '../../../packages/image-editor/src')
    for (const [chunk, files] of Object.entries({
      'image-outside': [
        ...['mask-scale.ts', 'tools/pen/path.ts', 'tools/select2/grow.ts', 'warp/raster.ts'],
        ...['formats/psd-effects.ts', 'layers/psd.ts'],
      ],
      'image-size': ['size/fit-editor.ts'],
      'image-look-run': ['looks/layers.ts', 'looks/render.ts', 'filters/look.ts'],
      'picture-files': [
        ...['formats/bmp.ts', 'formats/ico.ts', 'formats/orient.ts', 'layer-keys.ts'],
        ...['formats/graphic.ts', 'formats/avif-native.ts'],
      ],
      'picture-losses': [
        ...['formats/losses.ts', 'formats/ifd.ts', 'formats/heif-boxes.ts', 'formats/sniff.ts'],
      ],
      'image-dialog-parts': ['DialogHeader.svelte', 'Question.svelte', 'adjust/Buttons.svelte'],
      'image-ocr': ['ocr/engine.ts', 'ocr/read.ts'],
    }))
      for (const file of files) {
        expect(sharedLibraryChunk(resolve(src, file)), file).toBe(chunk)
        // a small picture file is read without the compositor and the sizes (30 KB)
        if (chunk === 'picture-files')
          expect(readFileSync(resolve(src, file), 'utf8'), file).not.toMatch(
            /^import (?!type )[^\n]*from '[^']*\/(?:outside|adjust|layers|size|text)\b/m,
          )
      }
  })

  it('the adjustment dialogs are one chunk, those only the editor loads another', () => {
    const chunk = (file: string) => sharedLibraryChunk(`/repo/packages/image-editor/src/${file}`)
    const folder = resolve(import.meta.dirname, '../../../packages/image-editor/src/adjust')
    const names = readdirSync(folder).filter((name) => name.endsWith('.svelte'))
    expect(names.length).toBeGreaterThan(5)
    for (const name of names)
      expect(chunk(`adjust/${name}`), name).toBe(
        name === 'Buttons.svelte' ? 'image-dialog-parts' : 'image-adjust',
      )
    expect(chunk('size/ImageSize.svelte?svelte&type=style&lang.css')).toBe('image-dialogs')
    expect(chunk('text/TextToolOptions.svelte')).toBe('image-dialogs')
    expect(chunk('text/editing.svelte.ts')).toBe('image-dialogs')
    expect(chunk('animation/apng.ts')).toBe('image-animation')
  })

  it('the image bars, tools and panels are four chunks, without what a batch recipe takes', () => {
    const chunk = (file: string) => sharedLibraryChunk(`/repo/packages/image-editor/src/${file}`)
    expect(chunk('tools/gradient.svelte.ts')).toBe('image-tools')
    expect(chunk('tools/paint/DabOptions.svelte?svelte&type=style&lang.css')).toBe('image-tools')
    expect(chunk('tools/crop.svelte.ts')).toBe('image-tools')
    expect(chunk('warp/liquify.svelte.ts')).toBe('image-tools')
    expect(chunk('editor/ToolOptions.svelte')).toBe('image-bars')
    expect(chunk('editor/menu-rows.ts')).toBe('image-bars')
    expect(chunk('layers/LayersPanel.svelte')).toBe('image-panels')
    expect(chunk('looks/LooksDialog.svelte')).toBe('image-looks')
    expect(chunk('filters/PlaceHandles.svelte')).toBe('image-looks')
    for (const alone of [
      'looks/looks.ts',
      'looks/mine.ts',
      'own-presets.ts',
      'photo/blur-background.ts',
      'tools/paint/drag.ts',
    ])
      expect(chunk(alone), alone).toBeUndefined()
  })

  it('each language of the late strings is a chunk of its own; English stays with its importer', () => {
    const late = (lang: string) =>
      sharedLibraryChunk(`/repo/packages/image-editor/src/late/locales/${lang}.ts`)
    expect([late('de'), late('zh-TW')]).toEqual(['image-late-de', 'image-late-zh-TW'])
    expect(late('en')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/packages/image-editor/src/locales/de.ts')).toBeUndefined()
  })
})

describe("PDF's idle part", () => {
  it('the clients of the PDF workers are one chunk, which the font subsetter of every editor is not in', () => {
    expect(sharedLibraryChunk('/repo/packages/pdf-text/src/subset.ts')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/apps/pdf/src/engine/pdfium/worker-client.ts')).toBe('pdf-idle')
    expect(sharedLibraryChunk('/repo/apps/pdf/src/engine/pdfdoc/finish-off-page.ts')).toBe(
      'pdf-idle',
    )
    expect(sharedLibraryChunk('/repo/apps/pdf/src/engine/pdfdoc/finish-save.ts')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/apps/pdf/src/engine/pdfium/pdfium.worker.ts')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/apps/pdf/src/app/render/pageMirror.ts')).toBeUndefined()
    expect(sharedLibraryChunk('/repo/packages/fonts/src/index.ts')).not.toBe('pdf-idle')
  })

  it('the page pictures Docs and Sheets export with join pdf-text, never docs-print or pdf-idle', () => {
    for (const file of [
      ...['index', 'words', 'pdf', 'picture', 'faces', 'shaped-font', 'page-svg'],
      ...['picture-notice', 'picture-sample'],
    ])
      expect(sharedLibraryChunk(`/repo/packages/pdf-text/src/${file}.ts`), file).toBe('pdf-text')
    expect(sharedLibraryChunk('/repo/packages/pdf-text/src/shaping.ts')).toBeUndefined()
  })

  it('Docs draws a chart and opens a text file without pdf-lib in the chunk', () => {
    // docs/spec/docs-word-fidelity.md, Budgets (bundle regroup): the chart drawing, the
    // text-file parts and the HTML export are `docs-text`; only the PDF export is `docs-print`
    // every part the drawing imports: one left to Rollup joined a chunk that `docs-text`
    // imports, and the two imported each other (architecture.md, Chunk grouping rules 9)
    const drawing = new Set(['chart-svg'])
    for (const part of drawing) {
      const file = `packages/docs-core/src/editor/protected-render/${part}.ts`
      const source = readFileSync(resolve(repo, file), 'utf8')
      for (const [, next] of source.matchAll(/from '\.\/(chart-[\w-]+)'/g)) drawing.add(next!)
    }
    expect(drawing).toContain('chart-scale')
    const docsText = [
      ...[...drawing].map((p) => `packages/docs-core/src/editor/protected-render/${p}.ts`),
      'apps/docs/src/web/markdown-session.ts',
      'apps/docs/src/web/text-format-adapter.ts',
      'apps/docs/src/renderer/markdown-files.ts',
      'apps/docs/src/renderer/html-import.ts',
      // the HTML export writer, loaded when an HTML export starts
      'apps/docs/src/renderer/html-export.ts',
    ]
    for (const file of docsText) {
      expect(sharedLibraryChunk(`/repo/${file}`), file).toBe('docs-text')
      // none of them imports the PDF export or pdf-lib (that would pull pdf-lib back in)
      const source = readFileSync(resolve(repo, file), 'utf8')
      expect(source, file).not.toMatch(/^import (?!type )[^\n]*from '[^']*(?:pdf-lib|pdf-export)/m)
    }
    for (const file of ['render.ts', 'export-fonts.ts', 'outline.ts'])
      expect(sharedLibraryChunk(`/repo/apps/docs/src/web/pdf-export/${file}`), file).toBe(
        'docs-print',
      )
    // the chart block's markup and editing stay with the canvas
    expect(
      sharedLibraryChunk('/repo/packages/docs-core/src/editor/protected-render/chart.ts'),
    ).toBeUndefined()
    // the node view loads the drawing on use, never statically
    const nodeView = readFileSync(
      resolve(repo, 'packages/docs-core/src/editor/extensions/protected-node.ts'),
      'utf8',
    )
    expect(nodeView).toMatch(/import\('\.\.\/protected-render\/chart-svg'\)/)
    expect(nodeView).not.toMatch(/^import[^\n]*chart-svg/m)
  })

  it('Docs keeps the save plan offline without loading it on first open', () => {
    for (const file of ['review-actions', 'ai/store-access']) {
      const source = readFileSync(resolve(repo, `apps/docs/src/renderer/${file}.ts`), 'utf8')
      expect(source, file).not.toMatch(/^import (?!type ).*\/unsettled-changes'/m)
    }
    const plan = '/repo/packages/docs-core/src/editor/convert/save-plan.ts'
    expect(sharedLibraryChunk(plan)).toBe('docs-text')
    expect(docsLikely.some(({ module }) => module.test(plan))).toBe(true)
  })

  it("the agent's field ops are in Docs' idle chunk, never in its first open", () => {
    expect(sharedLibraryChunk('/repo/packages/docs-core/src/ai/field-ops.ts')).toBe('docs-text')
    // Update Fields on the page takes the dates from editor/date-field.ts
    for (const file of [
      'packages/docs-core/src/ai/ops.ts',
      'apps/docs/src/renderer/document-sections.svelte.ts',
    ])
      expect(readFileSync(resolve(repo, file), 'utf8'), file).not.toMatch(
        /^import (?!type )[^\n]*from '[^']*\/(?:field-ops|more-ops)'/m,
      )
  })

  it("the agent's table and text ops are in Docs' idle chunk, never in its first open", () => {
    const docsCore = 'packages/docs-core/src'
    const late = [
      ...['ai/ops/runners', 'ai/ops/validate', 'ai/table-ops', 'ai/table-cells'],
      ...['ai/inherit-formatting', 'ai/more-op-catalog'],
    ]
    for (const file of late)
      expect(sharedLibraryChunk(`/repo/${docsCore}/${file}.ts`), file).toBe('docs-text')
    // the ribbon's ops and the editor's table commands, and what they import of the ops
    for (const file of [
      ...['ai/ui-ops', 'ai/ops/shape', 'ai/ops/targets', 'ai/ops/paragraph-runners'],
      ...['editor/table-ops', 'editor/table-grid'],
    ]) {
      const path = `${docsCore}/${file}.ts`
      expect(sharedLibraryChunk(`/repo/${path}`), file).toBeUndefined()
      const source = readFileSync(resolve(repo, path), 'utf8')
      for (const [, from] of source.matchAll(/^(?:import|export|\}) (?!type )[^\n]*'(\.[^']+)'/gm))
        expect(late, `${file} imports ${from}`).not.toContain(join(dirname(file), from!))
    }
  })

  it('Docs checks accessibility in the idle chunk, never in its first open', () => {
    for (const file of ['accessibility', 'accessibility/fake-heading', 'ai/alt-text-op'])
      expect(sharedLibraryChunk(`/repo/packages/docs-core/src/${file}.ts`), file).toBe('docs-text')
    for (const file of ['ai/tools', 'ai/more-op-catalog'])
      expect(
        readFileSync(resolve(repo, `packages/docs-core/src/${file}.ts`), 'utf8'),
        file,
      ).not.toMatch(/^import (?!type )[^\n]*from '[^']*\/accessibility(?:-tool)?'/m)
  })

  it("Accept and Reject come with the Review tab, out of Docs' first open", () => {
    for (const file of ['settle-revisions', 'settle-current'])
      expect(sharedLibraryChunk(`/repo/packages/docs-core/src/editor/${file}.ts`)).toBe('docs-text')
    for (const file of ['review-actions', 'document-ribbon-actions.svelte'])
      expect(readFileSync(resolve(repo, `apps/docs/src/renderer/${file}.ts`), 'utf8')).not.toMatch(
        /^import (?!type )[^\n]*from '[^']*\/settle-(?:command|current|revisions)'|\bapplyRevisions\b/m,
      )
  })

  it('Docs reads a paste in the idle chunk, never in its first open', () => {
    for (const file of [
      'apps/docs/src/renderer/paste-html.ts',
      'apps/docs/src/renderer/paste-html-cleanup.ts',
      'packages/docs-core/src/editor/paste-word.ts',
      'packages/docs-core/src/editor/own-copy.ts',
      'packages/docs-core/src/i18n/strings-paste.ts',
    ])
      expect(sharedLibraryChunk(`/repo/${file}`), file).toBe('docs-text')
    for (const file of ['renderer/paste-queue', 'renderer/document-editor.svelte'])
      expect(readFileSync(resolve(repo, `apps/docs/src/${file}.ts`), 'utf8')).not.toMatch(
        /^import (?!type )[^\n]*from '[^']*paste-(?:html|word|web-html|text)'/m,
      )
  })

  it('Docs loads the text-file session with the chart drawing, only for text files', () => {
    for (const file of ['markdown-session', 'text-format-adapter'])
      expect(sharedLibraryChunk(`/repo/apps/docs/src/web/${file}.ts`)).toBe('docs-text')
    const mount = readFileSync(resolve(repo, 'apps/docs/src/web/mount.ts'), 'utf8')
    expect(mount).toMatch(/import\('\.\/markdown-session'\)/)
    expect(mount).toMatch(/import\('\.\/text-format-adapter'\)/)
    // a type-only import is erased from the bundle
    expect(mount).not.toMatch(
      /^import (?!type )[^\n]*from '\.\/(?:markdown-session|text-format-adapter)'/m,
    )
  })

  it('Docs loads the Markdown reader and writer and the HTML import with the chart drawing, on use', () => {
    for (const file of ['markdown-files', 'html-import'])
      expect(sharedLibraryChunk(`/repo/apps/docs/src/renderer/${file}.ts`)).toBe('docs-text')
    // only the lazy text-file session and each other import them before their use
    for (const path of ['web/mount.ts', 'web/save-as.ts', 'renderer/ai/agent-surface.ts']) {
      const source = readFileSync(resolve(repo, 'apps/docs/src', path), 'utf8')
      expect(source).not.toMatch(
        /^import (?!type )[^\n]*from '[./]+(?:renderer\/)?(?:markdown-files|html-import)'/m,
      )
    }
  })

  it('the quick bar is the shell page with ?quickbar, never a build entry of its own', () => {
    // as quickbar.html, a second entry split the shell's chunks: the shell's initial JavaScript
    // went over its 150 KB (155,573 B)
    const vite = readFileSync(resolve(repo, 'apps/web/vite.config.ts'), 'utf8')
    expect(vite).not.toMatch(/quickbar/)
    const main = readFileSync(resolve(repo, 'apps/web/src/main.ts'), 'utf8')
    // imported from a module without a top-level await: Rollup counts every dynamic import of a
    // module with one (main.ts) as awaited, and splits the shell's chunks for it
    // and the shell's start is skipped, never held by an await: the bar's chunks import from the
    // shell's entry chunk, which would then never finish evaluating
    expect(main).toMatch(/has\('quickbar'\)\) void loadQuickBar\(\)\nelse \{/)
    expect(main).not.toMatch(/new Promise<never>/)
    expect(main).not.toMatch(/import\('\.\/quickbar\//)
    const load = readFileSync(resolve(repo, 'apps/web/src/quickbar/load.ts'), 'utf8')
    expect(load).toMatch(/import\('\.\/main'\)/)
    expect(load).not.toMatch(/^\s*await\b/m)
    // the quick bar's recent files, the Region and the update checks: desktop only, so out of
    // the shell's entry, in a chunk only the shell's page imports
    expect(main).toMatch(/import\('\.\/lib\/desktop-startup'\)/)
    expect(main).not.toMatch(/onQuickBarOpenRecent|system_region|followUpdates/)
    expect(sharedLibraryChunk('/repo/apps/web/src/lib/desktop-startup.ts')).toBeUndefined()
    // nothing from the shell's entry chunk, which Rollup would cut out into a chunk of its own
    const startup = readFileSync(resolve(repo, 'apps/web/src/lib/desktop-startup.ts'), 'utf8')
    expect(startup).not.toMatch(/^import (?!type )[^\n]*'\.\/update-prompts\.svelte'/m)
    // the hidden editor frames take the editor page alone: the page editors' loaders from there
    // cut page-editors out of the shell's entry
    const hidden = readFileSync(resolve(repo, 'apps/web/src/hidden-editor.ts'), 'utf8')
    expect(hidden).not.toMatch(/^import (?!type )[^\n]*'\.\/page-editors'/m)
    // the service worker loads after the first paint with the clicks rule, never in the entry
    expect(sharedLibraryChunk('/repo/apps/web/src/service-worker.ts')).toBe('middle-click')
    expect(main).not.toMatch(/^import [^\n]*'\.\/service-worker'/m)
    // the close guards unsaved work: registered at once, never after a lazy load
    expect(main).toMatch(/void onWindowCloseRequested\(/)
  })
})

it("Annotate's shared chunks bring no editor into the other", () => {
  const at = (path: string) => sharedLibraryChunk(`/repo/packages/${path}`)
  for (const part of ['state.svelte.ts', 'payload.ts', 'tool.ts', 'AnnotateLayer.svelte'])
    expect(at(`annotate/src/${part}`)).toBe('annotate')
  expect(at('annotate/src/AnnotateBar.svelte')).toBe('annotate-bar')
  expect(at('annotate/src/draw.ts')).toBe('annotate-bar')
  // the artboard's own bar reads its store: a chunk apart from the shared one
  expect(at('artboard/src/annotate/AnnotateBar.svelte')).toBe('AnnotateBar')
})
