// SPDX-License-Identifier: Apache-2.0
// Dev harness: what the GladOffice shell will do with the artboard editor, by hand.
import './capabilities'
import { LANGS } from '@gladoffice/i18n'
import type { OfficeFile, Platform } from '@gladoffice/platform'
import { mount, unmount } from 'svelte'
import { templateLibrary } from '../../../templates/src/index'
import { TemplateGallery, setLang, setTheme, type TemplateMeta } from '../../src/gallery'
import { mountEditor, type ArtboardEditorContext, type ArtboardEditorHandle } from '../../src/mount'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const host = $('editor')
const status = $('status')
let handle: ArtboardEditorHandle | null = null
let gallery: ReturnType<typeof mount> | null = null
let lang = 'en'
let theme: 'light' | 'dark' = 'light'
let title = ''
let dirty = false

const settings = new Map<string, unknown>()
const platform = {
  settings: {
    get: async <T>(key: string, fallback: T) => (settings.get(key) as T) ?? fallback,
    set: async <T>(key: string, value: T) => void settings.set(key, value),
  },
} as unknown as Platform

const show = () => (status.textContent = `${title}${dirty ? ' •' : ''}`)

async function open(over: Partial<ArtboardEditorContext>) {
  if (gallery) void unmount(gallery)
  gallery = null
  handle?.dispose()
  const context: ArtboardEditorContext = {
    platform,
    lang,
    theme,
    templates: templateLibrary,
    onDirty: (d) => ((dirty = d), show()),
    onTitle: (t) => ((title = t), show()),
    request: (command) => {
      if (command === 'save') void download()
    },
    exportFile: async (file) => {
      downloadFile(file)
      return true
    },
    ...over,
  }
  handle = await mountEditor(host, context)
  handle.focus()
}

async function download() {
  if (handle) downloadFile(await handle.save())
}

function downloadFile(file: OfficeFile) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.mimeType }))
  a.download = file.name
  a.click()
}

$('blank').onclick = () => void open({ blank: { width: 1080, height: 1080 } })
$('from-template').onclick = () =>
  void open({ template: $<HTMLInputElement>('template').value.trim() })
$<HTMLInputElement>('open').onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f) return
  const file: OfficeFile = {
    id: crypto.randomUUID(),
    name: f.name,
    bytes: new Uint8Array(await f.arrayBuffer()),
    mimeType: f.type,
    lastModified: f.lastModified,
  }
  await open({ file })
}
$('save').onclick = () => void download()
$('roundtrip').onclick = async () => {
  if (!handle) return
  const file = await handle.save()
  await open({ file })
}
const select = $<HTMLSelectElement>('lang')
for (const code of LANGS) select.add(new Option(code, code, code === lang, code === lang))
select.onchange = async () => {
  lang = select.value
  document.documentElement.lang = lang
  document.documentElement.dir = lang === 'ar' || lang === 'he' ? 'rtl' : 'ltr'
  await (handle ? handle.setLang(lang) : setLang(lang))
}
$('theme').onclick = () => {
  theme = theme === 'light' ? 'dark' : 'light'
  document.body.style.background = theme === 'dark' ? '#111' : ''
  document.body.style.color = theme === 'dark' ? '#eee' : ''
  if (handle) handle.setTheme(theme)
  else setTheme(theme)
}
$('gallery').onclick = () => {
  handle?.dispose()
  handle = null
  host.style.overflow = 'auto'
  gallery = mount(TemplateGallery, {
    target: host,
    props: {
      library: templateLibrary,
      // the shell previews a chosen template first; this page opens it at once
      onPreview: (meta: TemplateMeta) => {
        host.style.overflow = ''
        void open({ template: meta.id })
      },
    },
  })
}

void open({ blank: { width: 1080, height: 1080 } })
