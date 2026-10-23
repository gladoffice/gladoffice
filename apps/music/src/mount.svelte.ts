// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import {
  MUSIC_EXTENSION,
  MUSIC_MIME,
  encodeWav,
  parseMusicFile,
  serialize,
  type MusicDoc,
} from '@gladoffice/music-core'
import {
  isPlatformCancellation,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
  type SaveFormat,
} from '@gladoffice/platform'
import MusicEditor from './MusicEditor.svelte'
import { createMusicAgentSurface } from './agent/surface'
import { starterScore } from './starter'
import { MusicController } from './controller.svelte'
import { Player } from './player.svelte'
import { loadStrings, translate } from './strings'
import './music.css'

const SAVE_FORMATS: SaveFormat[] = [
  { id: MUSIC_EXTENSION, extensions: [MUSIC_EXTENSION], mimeType: MUSIC_MIME },
]
const EXPORT_FORMATS: SaveFormat[] = [{ id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' }]

/** A file name from a score's title, for a score not yet saved. */
function nameFor(title: string, fallback: string): string {
  // characters file systems refuse, control characters included
  const base = [...title]
    .map((c) => (c < ' ' || '\\/:*?"<>|'.includes(c) ? ' ' : c))
    .join('')
    .trim()
    .slice(0, 80)
  return `${base || fallback}.${MUSIC_EXTENSION}`
}

/** The example song, loaded only when asked for. */
async function exampleScore(): Promise<{ doc: MusicDoc; bytes: Uint8Array }> {
  const text = (await import('../../../fixtures/music/morning-light.gladmusic?raw')).default
  return { doc: parseMusicFile(text), bytes: new TextEncoder().encode(text) }
}

/** The music editor, mounted directly in the shell page. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  let original = context.file
  const strings = await loadStrings(context.lang)
  let doc: MusicDoc
  if (original) {
    try {
      doc = parseMusicFile(original.bytes)
    } catch (error) {
      throw new Error(
        translate(strings, 'notMusic', {
          name: original.name,
          reason: error instanceof Error ? error.message : String(error),
        }),
        { cause: error },
      )
    }
  } else doc = starterScore(translate(strings, 'untitledTitle'))
  let name = original?.name ?? nameFor(doc.meta.title, translate(strings, 'untitledTitle'))
  const untitledId = crypto.randomUUID()
  let edited = false
  const controller = new MusicController(doc)
  const player = new Player()

  controller.onChange = (next) => {
    edited = true
    context.onDirty(true)
    if (!original) {
      const derived = nameFor(next.meta.title, translate(strings, 'untitledTitle'))
      if (derived !== name) context.onTitle((name = derived))
    }
    player.render(next)
  }
  player.render(doc, 0)

  const baseName = () => name.replace(/\.gladmusic$/i, '')
  async function wav(bits: 16 | 24): Promise<OfficeFile> {
    const { left, right, sampleRate } = await player.current()
    return {
      id: crypto.randomUUID(),
      name: `${baseName()}.wav`,
      bytes: encodeWav([left, right], sampleRate, bits),
      mimeType: 'audio/wav',
      lastModified: Date.now(),
    }
  }

  // the score view is remembered per document in this browser (docs/spec/music.md, Full score)
  const viewKey = `gladoffice-music-view:${original?.id ?? untitledId}`
  // the full score unless this document was last edited in the melody score
  let storedView: 'melody' | 'full' = 'full'
  try {
    if (localStorage.getItem(viewKey) === 'melody') storedView = 'melody'
  } catch {
    // storage blocked: the full score
  }
  const props = $state({
    view: storedView,
    onView(view: 'melody' | 'full') {
      props.view = view
      try {
        localStorage.setItem(viewKey, view)
      } catch {
        // storage blocked: the choice lasts while the tab is open
      }
    },
    controller,
    player,
    strings,
    lang: context.lang,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
    async onExportWav(bits: 16 | 24) {
      try {
        await context.exportFile(await wav(bits))
      } catch (error) {
        if (!isPlatformCancellation(error))
          await context.platform.dialogs.alert(
            error instanceof Error ? error.message : String(error),
          )
      }
    },
    async onOpenExample() {
      const example = await exampleScore()
      // the example opens in its own tab, named and unedited
      if (context.openNew)
        context.openNew({
          id: crypto.randomUUID(),
          name: 'Morning Light.gladmusic',
          bytes: example.bytes,
          mimeType: MUSIC_MIME,
          lastModified: Date.now(),
        })
      else controller.replace(example.doc)
    },
  })
  const app = mount(MusicEditor, { target: container, props })
  context.onTitle(name)

  // The agent surface exists only for a shell-minted mount session (docs/spec/music.md).
  let agent: ReturnType<typeof createMusicAgentSurface> | undefined
  if (context.agentSessionId) {
    flushSync()
    agent = createMusicAgentSurface(controller)
  }

  return {
    async save(): Promise<OfficeFile> {
      if (original && !edited) return original
      return {
        id: original?.id ?? untitledId,
        name,
        bytes: serialize(controller.doc),
        mimeType: MUSIC_MIME,
        lastModified: Date.now(),
      }
    },
    saveFormats: () => SAVE_FORMATS,
    saved(file: OfficeFile) {
      original = file
      name = file.name
      // a change made while the shell wrote the file is not in it
      edited =
        new TextDecoder().decode(serialize(controller.doc)) !== new TextDecoder().decode(file.bytes)
    },
    exportFormats: () => EXPORT_FORMATS,
    async exportAs(format: string): Promise<OfficeFile> {
      if (format !== 'wav') throw new Error(`Unknown export format ${format}`)
      return wav(16)
    },
    focus: () => container.querySelector<HTMLElement>('.music-score')?.focus(),
    undo: () => controller.undo(),
    redo: () => controller.redo(),
    setLang(lang: string) {
      props.lang = lang
      void loadStrings(lang).then((next) => {
        if (props.lang === lang) props.strings = next
      })
    },
    setTheme() {
      // chrome follows the shared tokens; the score is always black on white paper
    },
    setAi() {
      // phase 1 has no AI control of its own; the shell's dock uses the agent surface
    },
    ...(agent ? { agent } : {}),
    dispose() {
      agent?.dispose()
      player.dispose()
      void unmount(app)
    },
  }
}
