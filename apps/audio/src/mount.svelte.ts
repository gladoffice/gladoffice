// SPDX-License-Identifier: Apache-2.0
/**
 * The Audio editor kind (docs/spec/audio.md): opens a sound file, or starts an empty
 * stereo 48 kHz document, in a normal tab with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { AudioDoc, mix } from '@gladoffice/audio-core'
import AudioEditor from './AudioEditor.svelte'
import { AudioController } from './controller.svelte'
import { decodeAudio } from './decode'
import { ACCEPT, availableFormats, encode, FORMATS, formatOf, type FormatId } from './formats'
import { stringsFor, text, uiLang } from './i18n'

function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = ACCEPT
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

const base = (name: string) => name.replace(/\.[^.]+$/, '')

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  let original = context.file
  const lang = uiLang(context.lang)
  const strings = await stringsFor(lang)
  let doc: AudioDoc
  let bits: 16 | 24 = 16
  if (original) {
    let decoded
    try {
      decoded = await decodeAudio(original.bytes)
    } catch (error) {
      throw new Error(text(strings, lang, 'cannotDecode', { name: original.name }), {
        cause: error,
      })
    }
    bits = decoded.bits
    doc = AudioDoc.fromChannels(decoded.channels, decoded.sampleRate, base(original.name))
  } else
    doc = new AudioDoc(48000, 2, [AudioDoc.newTrack(text(strings, lang, 'trackName', { n: 1 }))])

  const formats = await availableFormats(doc.sampleRate, doc.channelCount)
  // a file in a format this browser does not write saves as WAV beside the original
  let name = original?.name ?? 'Untitled.wav'
  let format: FormatId = formatOf(name, formats, bits) ?? 'wav'
  let converted = Boolean(original && !formatOf(name, formats, bits))
  if (converted) name = `${base(name)}.wav`
  const untitledId = crypto.randomUUID()

  const props = $state({
    controller: undefined as unknown as AudioController,
    unsaved: converted,
    canUndo: false,
    canRedo: false,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
  })
  const controller = new AudioController(
    doc,
    () => {
      props.canUndo = doc.canUndo
      props.canRedo = doc.canRedo
      props.unsaved = doc.dirty || converted
      context.onDirty(props.unsaved)
    },
    (playing) => context.onPlaying?.(playing),
    pickFile,
  )
  controller.strings = strings
  controller.lang = context.lang
  props.controller = controller
  const app = mount(AudioEditor, { target: container, props })
  context.onTitle(name)
  if (converted) context.onDirty(true)

  return {
    async save(options) {
      const chosen = FORMATS.find((f) => f.id === options?.format)
      if (chosen) {
        format = chosen.id
        if (!chosen.extensions.some((ext) => name.toLowerCase().endsWith(`.${ext}`)))
          name = `${base(name)}.${chosen.extensions[0]}`
      }
      if (original && !doc.dirty && !converted && !chosen) return original
      const bytes = await encode(
        format,
        mix(doc),
        doc.sampleRate,
        format === 'wav24' ? 24 : format === 'wav' ? 16 : bits,
      )
      const mimeType = FORMATS.find((f) => f.id === format)!.mimeType
      return { id: original?.id ?? untitledId, name, bytes, mimeType, lastModified: Date.now() }
    },
    saveFormats: () => formats,
    saved(file: OfficeFile) {
      original = file
      name = file.name
      converted = false
      doc.markSaved()
      props.unsaved = false
      context.onTitle(name)
    },
    focus: () => container.querySelector<HTMLElement>('.au-editor')?.focus(),
    undo() {
      if (!doc.canUndo) return false
      controller.undo()
      return true
    },
    redo() {
      if (!doc.canRedo) return false
      controller.redo()
      return true
    },
    async setLang(code) {
      controller.strings = await stringsFor(uiLang(code))
      controller.lang = code
    },
    dispose() {
      controller.dispose()
      void unmount(app)
    },
  }
}
