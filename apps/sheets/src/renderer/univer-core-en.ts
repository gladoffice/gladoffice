// SPDX-License-Identifier: Apache-2.0
// The core preset's UI strings, without its large function-description catalogue.
import { mergeLocales } from '@univerjs/core'
import design from '@univerjs/design/locale/en-US'
import docs from '@univerjs/docs-ui/locale/en-US'
import sheets from '@univerjs/sheets/locale/en-US'
import formulaUi from '@univerjs/sheets-formula-ui/locale/en-US'
import numfmt from '@univerjs/sheets-numfmt-ui/locale/en-US'
import sheetsUi from '@univerjs/sheets-ui/locale/en-US'
import ui from '@univerjs/ui/locale/en-US'

export default mergeLocales(design, docs, sheets, formulaUi, numfmt, sheetsUi, ui)
