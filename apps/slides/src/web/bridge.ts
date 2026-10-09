// SPDX-License-Identifier: Apache-2.0
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { openPptx, createBlankPptx, listEmbeddedFonts } from '@gladoffice/pptx-engine'
import type { SlidesApi } from '../shared/ipc'
import { createBrowserServices } from '../../../sheets/src/web/browser-services'
import { sessions, stateEvents, buildAllRenderSlides } from './session-state'
import { invokeEdit, supportedEditChannels } from './operation-adapters'
import { METHOD_CHANNELS } from './method-channels'
import { loadDeckFonts } from './font-metrics'
import { PresentationSerializer } from './serialize-session'
import { Buffer } from 'buffer'

const MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
export async function createSlidesBridge(context: EditorContext) {
  const services = createBrowserServices(context)
  let file: OfficeFile = context.file ?? {
    id: crypto.randomUUID(),
    name: 'Untitled presentation.pptx',
    bytes: await createBlankPptx(),
    mimeType: MIME,
    lastModified: Date.now(),
  }
  if (file.bytes.byteLength === 0) file = { ...file, bytes: await createBlankPptx() }
  let pending = true
  let exporting = false
  // A new deck starts clean, like every other editor's new document: closing it
  // untouched asks nothing.
  let dirty = false
  const serializer = new PresentationSerializer(file)
  let closed = false
  let savePromise: Promise<OfficeFile> | undefined
  let saveResolve: ((file: OfficeFile) => void) | undefined
  let saveReject: ((error: Error) => void) | undefined
  const opened = await openPptx(file.bytes).catch((error) => {
    services.dispose()
    throw error
  })
  const embedded = listEmbeddedFonts(opened.archive)
  await Promise.all(
    embedded.map(async (face) => {
      try {
        const font = new FontFace(face.typeface, new Uint8Array(face.sfnt), {
          weight: face.style.includes('bold') ? '700' : '400',
          style: /italic/i.test(face.style) ? 'italic' : 'normal',
        })
        document.fonts.add(font)
        await font.load()
      } catch {
        /* A malformed embedded font must not prevent opening a deck. */
      }
    }),
  )
  await loadDeckFonts(opened)
  sessions.set(1, { path: file.name, opened, fitWidthPx: 960, undoStack: [], redoStack: [] })
  const session = () => {
    const current = sessions.get(1)
    if (!current || closed) throw new Error('Presentation is closed.')
    return current
  }
  const openResult = (width: number) => {
    session().fitWidthPx = width
    return {
      path: file.name,
      slides: buildAllRenderSlides(session().opened, width),
      size: { ...session().opened.deck.size },
    }
  }
  const serialize = async () => {
    const s = session()
    const metaRevisionAtStart = s.metaRev ?? 0
    const result = await serializer.serialize(s.opened, !!invokeEdit('slides:is-dirty'))
    file = result
    if ((s.metaRev ?? 0) === metaRevisionAtStart) s.metaDirty = false
    return result
  }

  const api: Record<string, any> = { ...services.api }
  for (const [method, channel] of Object.entries(METHOD_CHANNELS)) {
    if (supportedEditChannels.includes(channel)) {
      api[method] = async (...args: unknown[]) => {
        const before = session()
        const revision = before.opSeq ?? 0
        const metaRevision = before.metaRev ?? 0
        const undoDepth = before.undoStack.length
        const redoDepth = before.redoStack.length
        const result = await invokeEdit(channel, ...args)
        const after = session()
        const changed =
          (after.opSeq ?? 0) !== revision ||
          (after.metaRev ?? 0) !== metaRevision ||
          after.undoStack.length !== undoDepth ||
          after.redoStack.length !== redoDepth ||
          (result != null && after.transformPreview === true)
        if (changed) {
          serializer.markChanged()
          dirty = true
          context.onDirty(true)
        }
        return result
      }
    } else if (!(method in api))
      api[method] = services.unsupported(method.replace(/([A-Z])/g, ' $1'))
  }
  for (const name of ['onHistoryChanged', 'onDeckChanged']) {
    const channel = name === 'onHistoryChanged' ? 'slides:history-changed' : 'slides:deck-changed'
    api[name] = (handler: (value: unknown) => void) => {
      const listener = (event: Event) => handler((event as CustomEvent).detail)
      stateEvents.addEventListener(channel, listener)
      return () => stateEvents.removeEventListener(channel, listener)
    }
  }
  for (const name of [
    'onOpened',
    'onRenamed',
    'onMenuCommand',
    'onCloseSaveRequest',
    'onFontsChanged',
    'onShowSync',
    'onShowInk',
    'onAudienceNav',
  ])
    api[name] = (handler: (value: any) => void) => services.subscribe(name, handler)
  Object.assign(api, {
    consumePendingOpen: async (width: number) => {
      if (!pending) return null
      pending = false
      return openResult(width)
    },
    consumeHeadlessExport: async () => null,
    headlessExportDone: () => {
      throw new Error('Desktop headless export is unavailable.')
    },
    openPptx: async () => {
      window.dispatchEvent(new CustomEvent('gladoffice-open-request'))
      return null
    },
    openPptxPath: async () => {
      throw new Error('Use the suite Open file action.')
    },
    newBlank: async () => {
      window.dispatchEvent(new CustomEvent('gladoffice-home-request'))
      return openResult(session().fitWidthPx)
    },
    getRecentFiles: async () => (await context.platform.files.recent()).map((f) => f.name),
    isDirty: async () => dirty || !!invokeEdit('slides:is-dirty'),
    save: async () => {
      try {
        const result = await serialize()
        if (!exporting) await context.platform.autosave.put(result)
        return {
          ok: true,
          path: result.name,
          slides: buildAllRenderSlides(session().opened, session().fitWidthPx),
        }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    saveAs: async () => {
      window.dispatchEvent(new CustomEvent('gladoffice-save-request', { detail: { saveAs: true } }))
      return { ok: false }
    },
    reportCloseSaveResult: (ok: boolean) => {
      if (!exporting) return
      if (ok) saveResolve?.({ ...file, bytes: file.bytes.slice() })
      else
        saveReject?.(new Error('The presentation could not be serialized. Your edits remain open.'))
    },
    setAutoSavePref: (_on: boolean) => {},
    privateFontFaces: async () => [],
    privateFontData: async () => null,
    fontCatalog: async () => [],
    fontMissing: async () => [],
    cloudGenStatus: async () => ({ enabled: false }),
    cloudPageCancel: async () => {},
    hasSlideClipboard: async () => false,
    clipboardProbe: async () => false,
    clipboardExternal: async () => ({
      kind: 'text',
      text: await context.platform.clipboard.readText(),
    }),
    nativeClipboard: async (op: string) => {
      if (op === 'paste')
        document.execCommand('insertText', false, await context.platform.clipboard.readText())
      else if (!document.execCommand(op))
        throw new Error('Clipboard access was refused by the browser.')
    },
    setShowFullScreen: async (on: boolean) => {
      if (on) await document.documentElement.requestFullscreen()
      else if (document.fullscreenElement) await document.exitFullscreen()
    },
    presenterStart: services.unsupported('A separate presenter window'),
    presenterEnd: async () => {},
    presenterSwap: async () => false,
    audienceReady: async () => null,
    listStyleTemplates: async () =>
      Object.entries(
        await context.platform.settings.get<Record<string, { topic?: string; createdAt?: string }>>(
          'slideStyleData',
          {},
        ),
      ).map(([name, data]) => ({ name, topic: data.topic ?? '', createdAt: data.createdAt ?? '' })),
    saveStyleTemplate: async (name: string, data: object) => {
      const templates = await context.platform.settings.get<Record<string, unknown>>(
        'slideStyleData',
        {},
      )
      templates[name] = data
      await context.platform.settings.set('slideStyleData', templates)
      return { ok: true }
    },
    loadStyleTemplate: async (name: string) => {
      const data = (
        await context.platform.settings.get<Record<string, object>>('slideStyleData', {})
      )[name]
      return data ? { ok: true, ...data } : { ok: false, error: 'Template not found.' }
    },
    insertImage: async (slideIndex: number, fitWidthPx: number) => {
      const image = (await context.platform.files.open({ accept: ['image/*'] }))[0]
      if (!image) return null
      const ext = image.name.split('.').pop()?.toLowerCase() ?? 'png'
      let naturalPx: { width: number; height: number }
      try {
        const bitmap = await createImageBitmap(
          new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }),
        )
        naturalPx = { width: bitmap.width, height: bitmap.height }
        bitmap.close()
      } catch {
        return { error: 'unsupported', ext }
      }
      return api.addImageBytes({
        slideIndex,
        fitWidthPx,
        ext,
        naturalPx,
        base64: Buffer.from(image.bytes).toString('base64'),
        name: image.name,
      })
    },
    pickPictureFile: async () => {
      const image = (await context.platform.files.open({ accept: ['image/*'] }))[0]
      return image
        ? {
            base64: Buffer.from(image.bytes).toString('base64'),
            ext: image.name.split('.').pop() ?? 'png',
          }
        : null
    },
  })
  context.onTitle(file.name)
  context.onDirty(dirty)
  const browserFlag = {
    get serializing() {
      return exporting
    },
  }
  Object.assign(window, {
    slidesApi: api as SlidesApi,
    desktop: services.api,
    gladofficeWeb: browserFlag,
  })
  const saved = (event: Event) => {
    const detail = (event as CustomEvent<{ file: OfficeFile; clean: boolean }>).detail
    file = { ...file, id: detail.file.id, name: detail.file.name }
    session().path = file.name
    serializer.updateIdentity(file)
    if (detail.clean) dirty = false
    services.emit('onRenamed', file.name)
  }
  window.addEventListener('gladoffice-save-complete', saved)
  return {
    save: async (): Promise<OfficeFile> => {
      if (savePromise) return savePromise
      if (pending) return serialize()
      exporting = true
      savePromise = new Promise<OfficeFile>((resolve, reject) => {
        saveResolve = resolve
        saveReject = reject
      })
      const timer = setTimeout(
        () => saveReject?.(new Error('The editor did not finish saving. Your work remains open.')),
        60000,
      )
      services.emit('onCloseSaveRequest')
      try {
        return await savePromise
      } finally {
        clearTimeout(timer)
        exporting = false
        savePromise = undefined
        saveResolve = undefined
        saveReject = undefined
      }
    },
    dispose: () => {
      closed = true
      saveReject?.(new Error('Presentation closed.'))
      services.dispose()
      sessions.delete(1)
      window.removeEventListener('gladoffice-save-complete', saved)
    },
  }
}
