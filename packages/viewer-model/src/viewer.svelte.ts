// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D model viewer (docs/spec/viewers.md, 3D model). This module and three.js load only
 * when a model opens; each exporter loads on its own Save As.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import type { Converter, Viewer } from '@gladoffice/viewer-kit'
import {
  ModelError,
  disposeObject,
  loadModel,
  modelStats,
  saveModel,
  type ModelFormat,
} from '@gladoffice/scene3d-core/io'
import { SceneView } from '@gladoffice/scene3d-core/view'
import { stringsFor, text, uiLang, type Key, type Strings } from './i18n'
import ModelActions from './ModelActions.svelte'
import ModelView from './ModelView.svelte'

export interface ModelUi {
  strings: Strings
  lang: ReturnType<typeof uiLang>
}

const FORMATS: { id: ModelFormat; mimeType: string }[] = [
  { id: 'glb', mimeType: 'model/gltf-binary' },
  { id: 'obj', mimeType: 'model/obj' },
  { id: 'stl', mimeType: 'model/stl' },
]

const ERRORS: Record<ModelError['code'], Key> = {
  outside: 'errorOutside',
  decoder: 'errorDecoder',
  unreadable: 'errorUnreadable',
}

export async function openModel(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  const lang = uiLang(context.lang)
  const ui: ModelUi = $state({ strings: await stringsFor(lang), lang })
  const t = (key: Key, params?: Record<string, string>) => text(ui.strings, ui.lang, key, params)

  // the view first: its renderer transcodes KTX2 textures (scene3d.md, Decoders)
  let view: SceneView
  try {
    view = new SceneView()
  } catch (error) {
    throw new Error(t('errorWebgl'), { cause: error })
  }
  let loaded: Awaited<ReturnType<typeof loadModel>>
  try {
    loaded = await loadModel(file.bytes, file.name, { renderer: view.renderer })
  } catch (error) {
    view.dispose()
    const code = error instanceof ModelError ? error.code : 'unreadable'
    const names = error instanceof ModelError ? error.names.join(', ') : ''
    throw new Error(t(ERRORS[code], { names }), { cause: error })
  }
  view.root.add(loaded.object)
  view.resetView()
  const stats = modelStats(loaded.object)

  const converters: Converter[] = FORMATS.map(({ id, mimeType }) => ({
    id,
    extensions: [id],
    mimeType,
    async convert() {
      try {
        return await saveModel(loaded.object, id)
      } catch (error) {
        throw new Error(t('saveFailed'), { cause: error })
      }
    },
  }))

  return {
    converters,
    mount(target) {
      const app = mount(ModelView, { target, props: { ui, view, stats, missing: loaded.missing } })
      return () => {
        void unmount(app)
        view.dispose()
        disposeObject(loaded.object)
      }
    },
    mountActions(target) {
      const app = mount(ModelActions, { target, props: { ui, view } })
      return () => void unmount(app)
    },
    async setLang(code) {
      const next = uiLang(code)
      ui.strings = await stringsFor(next)
      ui.lang = next
    },
    focus: () => view.focus(),
    reader: () =>
      import('./reader').then((m) =>
        m.modelReader(loaded.object, stats, file.name, loaded.missing),
      ),
  }
}
