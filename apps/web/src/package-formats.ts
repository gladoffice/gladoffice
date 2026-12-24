// SPDX-License-Identifier: Apache-2.0
// The shell's one table of package formats (docs/spec/gladdoc.md, Ownership): the shell writes
// every package folder, so it says, for each folder kind, which codec reads what the previous
// package lists. Each is a lazy import, loaded when a folder of its kind is first saved.
import { setPackageFormats, type FormatLoader } from '@gladoffice/platform/package-formats'
import {
  GLAD_MIMETYPE,
  GLADDOC_MIMETYPE,
  GLADIMAGE_MIMETYPE,
  GLADSHEET_MIMETYPE,
} from '@gladoffice/platform/zip-head'

export const PACKAGE_FORMATS: Readonly<Record<string, FormatLoader>> = {
  [GLADDOC_MIMETYPE]: async () => (await import('@gladoffice/gladdoc')).gladdocFolderFormat,
  [GLADSHEET_MIMETYPE]: async () => (await import('@gladoffice/gladsheet')).gladsheetFolderFormat,
  [GLAD_MIMETYPE]: async () =>
    (await import('@gladoffice/artboard/export/glad-codec')).gladFolderFormat,
  [GLADIMAGE_MIMETYPE]: async () =>
    (await import('@gladoffice/image-editor/formats/gladimage')).gladimageFolderFormat,
}

setPackageFormats(PACKAGE_FORMATS)
