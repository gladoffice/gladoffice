// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'दस्तावेज़ के पृष्ठ',
  pageLabel: 'पृष्ठ {page}',
  previousPage: 'पिछला पृष्ठ',
  nextPage: 'अगला पृष्ठ',
  pageNumber: 'पृष्ठ संख्या',
  pageCount: '/ {count}',
  zoomOut: 'ज़ूम आउट',
  zoomIn: 'ज़ूम इन',
  fitWidth: 'चौड़ाई में फ़िट करें',
  pageFailed: 'यह पृष्ठ बनाया नहीं जा सका',
  notPaged: 'यह फ़ाइल पढ़े जा सकने वाला DjVu या XPS दस्तावेज़ नहीं है',
  djvuIndirect: 'यह DjVu फ़ाइल अपने पृष्ठ दूसरी फ़ाइलों में रखती है',
  xpsProtected: 'यह XPS दस्तावेज़ सुरक्षित है और खोला नहीं जा सकता',
  pdfNoText: 'PDF में पृष्ठों की तस्वीरें हैं; इसका टेक्स्ट चुना नहीं जा सकता',
} satisfies Record<keyof typeof en, string>
