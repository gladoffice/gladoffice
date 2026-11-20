// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the build's heavy files are already on this device (docs/spec/desktop.md, What the
 * app carries): the desktop app embeds the whole web build, its models, runtime, speech and
 * OCR files included, and reads them from disk. Nothing is downloaded there, so no dialog
 * announces a first-use download or shows download progress. Page side only.
 */
import { platform } from '@gladoffice/platform'

export const filesInApp = (): boolean => platform.app === 'desktop'
