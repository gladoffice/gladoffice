// SPDX-License-Identifier: Apache-2.0
// Google's file picker on the helper site. Its script is Google's own and runs on no other page.
import type { ShowPicker } from './helper'

/** the part of Google's Picker used here */
interface Picked {
  action: string
  docs?: { id: string }[]
}
interface View {
  setIncludeFolders(on: boolean): View
  setSelectFolderEnabled(on: boolean): View
  setMimeTypes(types: string): View
}
interface Builder {
  addView(view: View): Builder
  enableFeature(feature: string): Builder
  setAppId(project: string): Builder
  setDeveloperKey(key: string): Builder
  setOAuthToken(token: string): Builder
  setLocale(lang: string): Builder
  setCallback(hear: (picked: Picked) => void): Builder
  build(): { setVisible(on: boolean): void }
}
declare const gapi: {
  load(name: string, then: { callback(): void; onerror(): void }): void
}
declare const google: {
  picker: {
    DocsView: new (id: string) => View
    PickerBuilder: new () => Builder
    ViewId: { DOCS: string; FOLDERS: string }
    Feature: { MULTISELECT_ENABLED: string }
  }
}

export const showPicker: ShowPicker = async (config, { wish, lang }, token) => {
  await new Promise<void>((resolve, reject) => {
    const failed = () => reject(new Error('Google’s file picker did not load.'))
    const script = document.createElement('script')
    script.src = config.picker
    script.onload = () => gapi.load('picker', { callback: resolve, onerror: failed })
    script.onerror = failed
    document.head.append(script)
  })
  const { DocsView, PickerBuilder, ViewId, Feature } = google.picker
  return new Promise((resolve) => {
    const builder = new PickerBuilder()
      .setAppId(config.project)
      .setDeveloperKey(config.key)
      .setOAuthToken(token)
      .setLocale(lang)
      .setCallback(({ action, docs = [] }) => {
        if (action === 'picked') resolve(docs.map(({ id }) => id))
        else if (action === 'cancel') resolve(undefined)
      })
    if (wish === 'folder')
      builder.addView(
        new DocsView(ViewId.FOLDERS)
          .setSelectFolderEnabled(true)
          .setMimeTypes('application/vnd.google-apps.folder'),
      )
    else
      builder
        .addView(new DocsView(ViewId.DOCS).setIncludeFolders(true))
        .enableFeature(Feature.MULTISELECT_ENABLED)
    builder.build().setVisible(true)
  })
}
