// SPDX-License-Identifier: Apache-2.0
// The preview worker (docs/spec/editors.md, Style panel and picker › Live previews):
// stylepick's engine styles pages here, so cards never block the page.
import { serveStylePreviews, type PreviewPort } from '@gladoffice/artboard/style-previews'
import { loadEngine } from './stylepick-entries'

if (loadEngine) serveStylePreviews(self as unknown as PreviewPort, loadEngine)
