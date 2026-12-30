// SPDX-License-Identifier: Apache-2.0
import { escapeElementText } from '@gladoffice/ooxml-repair/opc'
import { unescapeXml } from '../gateway/xlsx-defined-names'
import { dvListText, fileListText } from './dv-list'

/** A sheet's lists that versions up to dev.4 wrote as Univer's JSON, as Excel's own. */
export const repairLists = (xml: string): string =>
  xml.replace(
    /(<formula1>")(\[""[^<]*)("<\/formula1>)(?:<formula2>[^<]*<\/formula2>)?/g,
    (entry, open: string, json: string, close: string) => {
      const text = dvListText(unescapeXml(json.replaceAll('""', '"')))
      return text
        ? open + escapeElementText(fileListText(text).replaceAll('"', '""')) + close
        : entry
    },
  )
