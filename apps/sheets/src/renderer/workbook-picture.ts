// SPDX-License-Identifier: Apache-2.0
// addImage from a picture the workbook has already (docs/spec/sheets-agent.md, addImage).
import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { AddImageOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { t } from './i18n/locale'
import { workbookPictureUrl } from './media-data-url'
import type { LazyWorkbookState } from './univer-state'
import { cellPictureIn, loadWorkbookVisuals, mayHaveCellPictures } from './visuals-loader'

/** What a file can have in a cell. */
export const isCellPicture = (url: string) => /^data:image\/(?:png|jpeg|gif);base64,/.test(url)

type NamedPicture = Pick<AddImageOperation, 'sheetId' | 'path'>

const OWN_PICTURE = /^(visual|cell):(.*)$/

/** Whether addImage names a picture of the workbook. */
export const isOwnPicture = (path: string) => OWN_PICTURE.test(path)

/** What the batch's pictures are kept by: a cell's address is one of the op's sheet. */
export const imageKey = ({ sheetId, path }: NamedPicture) =>
  path.startsWith('cell:') ? `${sheetId} ${path}` : path

/** The picture such an op names, as a data: URL a file can hold. */
export async function ownPictureUrl(
  state: LazyWorkbookState,
  { sheetId, path }: NamedPicture,
): Promise<string> {
  const [, kind, name = ''] = OWN_PICTURE.exec(path)!
  const { file, editJournal: journal } = state
  let picture: { id: string; url?: string | undefined } | undefined
  if (kind === 'cell') {
    if (mayHaveCellPictures(state)) await loadWorkbookVisuals()
    const { row, column } = parseAddress(name.toUpperCase())
    picture = cellPictureIn(state, sheetId, row, column)
  } else {
    const edit = journal.visualEdits.get(name)
    const visual = [...file.visuals, ...journal.visualAdds].find(({ id }) => id === name)
    if (visual?.kind === 'image' && !edit?.remove)
      picture = {
        id: name,
        url: edit?.image ? `data:image/png;base64,${edit.image.base64}` : visual.mediaDataUrl,
      }
  }
  if (!picture) throw new Error(`${path}: the workbook has no picture there.`)
  const url = await workbookPictureUrl(file.sessionId, picture)
  if (!url || !isCellPicture(url)) throw new Error(t('appPictureBadType'))
  return url
}
