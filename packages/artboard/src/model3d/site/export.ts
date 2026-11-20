// SPDX-License-Identifier: Apache-2.0
/**
 * Live 3D on exported websites (docs/spec/scene3d-embed.md): the website folder's pages
 * get the viewer's markup over each interactive 3D model's poster, the GLB as a file of
 * its own and one shared `js/model-viewer.js`. A compressed model stays its poster, and the
 * README says so. Loaded only when a folder export has an interactive 3D model.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { ArtboardDocument, Model3dElement } from '../../types'
import { forEachElement } from '../../utils/pages'
import { glbBytes, glbJson } from '@gladoffice/scene3d-core/embed'

const VIEWER_FILE = 'js/model-viewer.js'

/** the glTF extensions whose decoders the site does not carry, by the name the README gives */
const COMPRESSION: Record<string, string> = {
  KHR_draco_mesh_compression: 'Draco',
  EXT_meshopt_compression: 'meshopt',
  KHR_meshopt_compression: 'meshopt',
  KHR_texture_basisu: 'KTX2',
}

/** the compression a GLB needs a decoder for, or null */
function compressionOf(bytes: Uint8Array): string | null {
  const json = glbJson(bytes) as {
    extensionsUsed?: unknown
    extensionsRequired?: unknown
  } | null
  const listed = [json?.extensionsUsed, json?.extensionsRequired].flatMap((v) =>
    Array.isArray(v) ? v : [],
  )
  for (const name of listed)
    if (typeof name === 'string' && COMPRESSION[name]) return COMPRESSION[name]
  return null
}

/** the document's 3D models with Interactive on the web on */
export function interactiveModels(doc: Pick<ArtboardDocument, 'pages'>): Model3dElement[] {
  const out: Model3dElement[] = []
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type === 'model3d' && el.interactive) out.push(el)
    })
  return out
}

interface ModelViewerOptions {
  /** the viewer's script (`./asset.ts`) */
  script: string
  /** "3D model" in a page's language (its `<html lang>`), for the label and role */
  label(lang: string): Promise<string> | string
}

/**
 * The website folder's files with live 3D models: `files` is the HTML export
 * (`exportHtmlFiles`), before its scripts and styles move to their own files.
 */
export async function withModelViewer(
  files: Map<string, string | Uint8Array>,
  doc: Pick<ArtboardDocument, 'pages'>,
  { script, label }: ModelViewerOptions,
): Promise<Map<string, string | Uint8Array>> {
  const out = new Map(files)
  const live = new Map<string, { el: Model3dElement; path: string; bytes: Uint8Array }>()
  const posterOnly: string[] = []
  const paths = new Map<string, string>()
  for (const el of interactiveModels(doc)) {
    const bytes = glbBytes(el.src)
    if (!bytes) continue
    const compression = compressionOf(bytes)
    if (compression) {
      // the name as text where the README is shown as Markdown (HTML passes through there)
      const name = (el.name || el.id)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
      posterOnly.push(`- ${name}: poster only (${compression} compression)`)
      continue
    }
    let path = paths.get(el.src)
    if (!path) {
      path = `assets/model-${paths.size + 1}.glb`
      paths.set(el.src, path)
    }
    live.set(el.id, { el, path, bytes })
  }
  let used = false
  for (const [file, html] of files) {
    if (!file.endsWith('.html') || typeof html !== 'string' || !live.size) continue
    const page = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
    const boxes = [...page.querySelectorAll<HTMLElement>('[data-el-id] .artboard-model3d')]
    let changed = false
    for (const box of boxes) {
      const id = box.closest('[data-el-id]')!.getAttribute('data-el-id')!
      const model = live.get(id)
      if (!model) continue
      const { el, path, bytes } = model
      out.set(path, bytes)
      const name = await label(page.documentElement.lang || 'en')
      box.setAttribute('data-model3d-src', path)
      box.setAttribute(
        'data-model3d-view',
        JSON.stringify({
          camera: el.camera,
          radius: el.bounds.radius,
          ...(el.matrix ? { matrix: el.matrix } : {}),
          ...(el.autoRotate ? { autoRotate: true } : {}),
        }),
      )
      box.setAttribute('tabindex', '0')
      box.setAttribute('role', 'application')
      box.setAttribute('aria-roledescription', name)
      box.setAttribute('aria-label', el.name || name)
      box.style.position = 'relative'
      changed = true
    }
    if (!changed) continue
    const tag = page.createElement('script')
    tag.type = 'module'
    tag.src = VIEWER_FILE
    page.head.append(tag)
    out.set(file, `<!doctype html>\n${page.documentElement.outerHTML}`)
    used = true
  }
  if (used) out.set(VIEWER_FILE, script)
  const readme = out.get('README.md')
  if (posterOnly.length && typeof readme === 'string')
    out.set(
      'README.md',
      `${readme.trimEnd()}\n\n## 3D models\n\nThese models are their pictures only: the site does not carry the decoders their compression needs.\n\n${posterOnly.join('\n')}\n`,
    )
  return out
}
