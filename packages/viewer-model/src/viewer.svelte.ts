// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D model viewer (docs/spec/viewers.md, 3D model). This module and three.js load only
 * when a model opens; each exporter loads on its own Save As.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import type { Converter, Viewer } from '@gladoffice/viewer-kit'
import { ModelError } from './gltf'
import { stringsFor, text, uiLang, type Key, type Strings } from './i18n'
import { loadModel } from './load'
import ModelActions from './ModelActions.svelte'
import ModelView from './ModelView.svelte'
import { saveModel, type ModelFormat } from './save'
import { ModelScene } from './scene'
import { modelStats } from './stats'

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

  let loaded: Awaited<ReturnType<typeof loadModel>>
  try {
    loaded = await loadModel(file.bytes, file.name)
  } catch (error) {
    const code = error instanceof ModelError ? error.code : 'unreadable'
    const names = error instanceof ModelError ? error.names.join(', ') : ''
    throw new Error(t(ERRORS[code], { names }), { cause: error })
  }
  const stats = modelStats(loaded.object)
  let view: ModelScene
  try {
    view = new ModelScene(loaded.object)
  } catch (error) {
    throw new Error(t('errorWebgl'), { cause: error })
  }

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
