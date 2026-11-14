// SPDX-License-Identifier: Apache-2.0
/**
 * Insert › SVG assets (docs/spec/docs-insert-ui.md, SVG pictures): an asset of the shared
 * source fetched and inserted as an SVG picture. Loaded with the picker, when the panel
 * first opens.
 */
import type { Editor } from '@tiptap/core'
import { fetchSvgAsset, type SvgAsset } from '@gladoffice/svg/samples'
import { insertSvgPicture } from '@gladoffice/docs-core/editor/image-actions'
import type { SvgRasterizer } from '@gladoffice/docs-core/editor/svg-picture'
import { t } from '@gladoffice/docs-core/i18n/locale'

export async function insertSvgAsset(
  editor: Editor,
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  isCurrent: () => boolean,
  deps: { fetcher?: typeof fetch; rasterize?: SvgRasterizer } = {},
): Promise<boolean> {
  const file = await fetchSvgAsset(asset, deps.fetcher)
  if (!isCurrent()) return false
  return insertSvgPicture(
    editor,
    new TextDecoder().decode(file.bytes),
    t('ribbonPictureLabel', { name: file.name }),
    isCurrent,
    deps.rasterize,
  )
}
