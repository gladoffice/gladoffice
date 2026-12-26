// SPDX-License-Identifier: Apache-2.0
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import sharp from 'sharp'
import type { ImageElement, Template, TemplateSummary } from '@gladoffice/artboard/model'
import { ROW_HEIGHT, rowCardRatio } from '../../../packages/artboard/src/utils/card-ratio'
import { cropGeometry } from '../../../packages/artboard/src/utils/crop'
import {
  assetName,
  forEachPictureSource,
} from '../../../packages/templates/scripts/picture-sources.mjs'
import { decodeShelf, decodeSummary } from '@gladoffice/templates/summary-core'

/** the templates Home's strip can show, on any day and in any language */
export function shelfTemplates(templatesPackage: string): Template[] {
  const json = (file: string) => JSON.parse(readFileSync(resolve(templatesPackage, file), 'utf8'))
  const shelf = decodeShelf(json('src/shelf.json'), decodeSummary(json('src/index.json')))
  return (shelf as TemplateSummary[]).map(({ id }) => json(`templates/${id}.json`))
}

/**
 * Writes the image pictures of each template's page 1 into `outDir` at twice the size a
 * Home card draws them (docs/spec/architecture.md, Card pictures). Returns the number of files.
 */
export async function writeCardPictures(
  templates: Template[],
  pictures: string,
  outDir: string,
): Promise<number> {
  const sizes = new Map<string, { width: number; height: number }>()
  for (const template of templates) {
    const scale = (2 * ROW_HEIGHT * rowCardRatio(template)) / template.width
    forEachPictureSource({ pages: template.pages.slice(0, 1) }, ({ field, holder }) => {
      const name = assetName(holder.src)
      if (field !== 'image' || !name?.endsWith('.webp')) return
      const { imgW, imgH } = cropGeometry(holder as ImageElement)
      const size = sizes.get(name) ?? { width: 1, height: 1 }
      sizes.set(name, {
        width: Math.max(size.width, Math.ceil(imgW * scale)),
        height: Math.max(size.height, Math.ceil(imgH * scale)),
      })
    })
  }
  mkdirSync(outDir, { recursive: true })
  await Promise.all(
    [...sizes].map(async ([name, size]) => {
      const from = resolve(pictures, name)
      const small = await sharp(from)
        .resize({ ...size, fit: 'outside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer()
      if (small.length < statSync(from).size) writeFileSync(resolve(outDir, name), small)
      else copyFileSync(from, resolve(outDir, name))
    }),
  )
  return sizes.size
}
