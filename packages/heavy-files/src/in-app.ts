// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the build's heavy files are already on this device (docs/spec/desktop.md, What the
 * app carries; docs/spec/mobile.md): the desktop and mobile apps embed the whole web build,
 * its models, runtime, speech and OCR files included, and read them from the app; neither
 * service worker keeps them. Nothing is downloaded there, so no dialog announces a first-use
 * download or shows download progress. Page side only.
 */
import { platform } from '@gladoffice/platform'

export const filesInApp = (): boolean => platform.app === 'desktop' || platform.app === 'mobile'
