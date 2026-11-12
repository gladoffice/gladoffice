// SPDX-License-Identifier: Apache-2.0
/**
 * An XPS document as a `PagedDocument` (docs/spec/viewers.md, Fixed-page documents): each
 * page drawn as inline SVG in its box, its fonts loaded as `FontFace` objects (obfuscated
 * ones restored first) and released with the document, its pictures taken only from the
 * package. Save As draws the same SVG, with its fonts and pictures inline, onto a canvas.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { PagedError, type PagedDocument, type Raster } from '../paged'
import { encodePng } from '../png'
import {
  deobfuscateFont,
  pageText,
  readXps,
  resolvePart,
  XpsError,
  type XpsPackage,
} from './package'
import { pictureInfo } from './picture'
import { decodeText } from './xml'
import { pageReferences, renderPage, type PageResources, type PictureSource } from './render'

/** Save As draws XPS pages at 150 dpi */
const RASTER_DPI = 150
let documents = 0

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

const dataUrl = (bytes: Uint8Array, type: string) => `data:${type};base64,${base64(bytes)}`

interface LoadedPicture {
  bytes: Uint8Array
  type: string
  width: number
  height: number
  url?: string
}

export async function openXpsDocument(bytes: Uint8Array): Promise<PagedDocument> {
  let pkg: XpsPackage
  try {
    pkg = readXps(bytes)
  } catch (error) {
    const reason =
      error instanceof XpsError && error.reason === 'protected' ? 'xpsProtected' : 'notPaged'
    throw new PagedError(reason, { cause: error })
  }
  const id = `xps${++documents}`
  const urls: string[] = []
  const faces: FontFace[] = []
  const fonts = new Map<string, Promise<{ family: string; bytes: Uint8Array } | null>>()
  const pictures = new Map<string, Promise<LoadedPicture | null>>()
  const dictionaries = new Map<string, { markup: string; root: Element | null }>()

  function loadFont(part: string) {
    let loading = fonts.get(part)
    if (!loading) {
      loading = (async () => {
        const raw = pkg.part(part)
        if (!raw) return null
        const data = /\.odttf$/i.test(part) ? deobfuscateFont(raw, part) : raw
        const family = `${id}-font-${fonts.size}`
        if (typeof FontFace === 'undefined') return { family, bytes: data }
        try {
          const face = new FontFace(family, data as Uint8Array<ArrayBuffer>)
          await face.load()
          document.fonts.add(face)
          faces.push(face)
        } catch {
          return null
        }
        return { family, bytes: data }
      })()
      fonts.set(part, loading)
    }
    return loading
  }

  function loadPicture(part: string) {
    let loading = pictures.get(part)
    if (!loading) {
      loading = (async (): Promise<LoadedPicture | null> => {
        const raw = pkg.part(part)
        if (!raw) return null
        const info = pictureInfo(raw)
        if (info.type === 'png' || info.type === 'jpeg') {
          if (!info.width || !info.height) return null
          return {
            bytes: raw,
            type: `image/${info.type}`,
            width: (info.width * 96) / info.dpiX,
            height: (info.height * 96) / info.dpiY,
          }
        }
        if (info.type !== 'tiff') return null
        try {
          const { decode } = await import('@gladoffice/picture-editor/codec')
          const { pixels } = await decode(
            new Blob([raw as Uint8Array<ArrayBuffer>], { type: 'image/tiff' }),
          )
          return {
            bytes: encodePng(pixels.width, pixels.height, pixels.data),
            type: 'image/png',
            width: pixels.width,
            height: pixels.height,
          }
        } catch {
          return null
        }
      })()
      pictures.set(part, loading)
    }
    return loading
  }

  function dictionary(part: string) {
    let entry = dictionaries.get(part)
    if (!entry) {
      const data = pkg.part(part)
      const markup = data ? decodeText(data) : ''
      const root = markup
        ? new DOMParser().parseFromString(trustedHtml(markup), 'application/xml').documentElement
        : null
      entry = { markup, root: root?.localName === 'ResourceDictionary' ? root : null }
      dictionaries.set(part, entry)
    }
    return entry
  }

  /** the page's markup and its resources, loaded; `inline` gives pictures as data URLs */
  async function prepare(index: number, inline: boolean) {
    const page = pkg.pages[index]
    const data = page && pkg.part(page.part)
    if (!page || !data) throw new Error(`There is no page ${index + 1}.`)
    const markup = decodeText(data)
    const refs = pageReferences(markup)
    const dictParts = refs.dictionaries
      .map((uri) => resolvePart(page.part, uri))
      .filter((p): p is string => !!p)
    const sources = [{ base: page.part, refs }]
    for (const part of dictParts)
      sources.push({ base: part, refs: pageReferences(dictionary(part).markup) })
    const fontsByPart = new Map<string, { family: string; bytes: Uint8Array } | null>()
    const picturesByPart = new Map<string, LoadedPicture | null>()
    await Promise.all(
      sources.flatMap(({ base, refs }) => [
        ...refs.fonts.map(async (uri) => {
          const part = resolvePart(base, uri)
          if (part) fontsByPart.set(part.toLowerCase(), await loadFont(part))
        }),
        ...refs.pictures.map(async (uri) => {
          const part = resolvePart(base, uri)
          if (part) picturesByPart.set(part.toLowerCase(), await loadPicture(part))
        }),
      ]),
    )
    const resources: PageResources = {
      resolve: resolvePart,
      font: (part) => fontsByPart.get(part.toLowerCase())?.family ?? null,
      dictionary: (part) => dictionary(part).root,
      picture(part): PictureSource | null {
        const picture = picturesByPart.get(part.toLowerCase())
        if (!picture) return null
        let url: string
        if (inline || typeof URL.createObjectURL !== 'function')
          url = dataUrl(picture.bytes, picture.type)
        else {
          picture.url ??= URL.createObjectURL(
            new Blob([picture.bytes as Uint8Array<ArrayBuffer>], { type: picture.type }),
          )
          url = picture.url
          if (!urls.includes(url)) urls.push(url)
        }
        return { url, width: picture.width, height: picture.height }
      },
    }
    return { page, markup, resources, fonts: fontsByPart }
  }

  return {
    format: 'xps',
    pageCount: pkg.pages.length,
    pageSize: (i) => ({ width: pkg.pages[i]!.width, height: pkg.pages[i]!.height }),
    async draw(index, box, scale) {
      const { page, markup, resources } = await prepare(index, false)
      const svg = renderPage(document, markup, page.part, page, resources, `${id}p${index}`)
      svg.setAttribute('width', String(page.width * scale))
      svg.setAttribute('height', String(page.height * scale))
      svg.style.display = 'block'
      box.append(svg)
      return () => svg.remove()
    },
    async raster(index): Promise<Raster> {
      const { page, markup, resources, fonts: used } = await prepare(index, true)
      const svg = renderPage(document, markup, page.part, page, resources, `${id}r${index}`)
      const faces = [...used.values()]
        .filter((f): f is { family: string; bytes: Uint8Array } => !!f)
        .map(
          (f) => `@font-face{font-family:"${f.family}";src:url(${dataUrl(f.bytes, 'font/ttf')})}`,
        )
      if (faces.length) {
        const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
        style.textContent = faces.join('')
        svg.prepend(style)
      }
      const width = Math.max(1, Math.round((page.width * RASTER_DPI) / 96))
      const height = Math.max(1, Math.round((page.height * RASTER_DPI) / 96))
      const image = new Image()
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No canvas to draw the page on.')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      context.drawImage(image, 0, 0, width, height)
      return {
        width,
        height,
        data: context.getImageData(0, 0, width, height).data,
        dpi: RASTER_DPI,
      }
    },
    text: async (index) => pageText(pkg, index),
    close() {
      for (const url of urls) URL.revokeObjectURL(url)
      for (const face of faces) document.fonts.delete(face)
      urls.length = 0
      faces.length = 0
    },
  }
}
