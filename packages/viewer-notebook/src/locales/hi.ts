// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'नोटबुक',
  emptyNotebook: 'इस नोटबुक में कोई सेल नहीं है',
  htmlOutput: 'HTML आउटपुट',
  notNotebook: 'यह फ़ाइल ऐसी Jupyter नोटबुक नहीं है जिसे पढ़ा जा सके',
} satisfies Record<keyof typeof en, string>
