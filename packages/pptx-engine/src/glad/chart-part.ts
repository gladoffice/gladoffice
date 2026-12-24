// SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'buffer'
import type { PackageArchive } from '../zip'

const CHART_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'

/** A new chart part holding `xml`, with its content type; its number */
export function addChartPart(archive: PackageArchive, xml: string): { num: number } {
  let num = 1
  while (archive.has(`ppt/charts/chart${num}.xml`)) num++
  const path = `ppt/charts/chart${num}.xml`
  archive.entries.set(path, Buffer.from(xml, 'utf8'))
  const types = archive.readText('[Content_Types].xml')
  const override = `<Override PartName="/${path}" ContentType="${CHART_CONTENT_TYPE}"/></Types>`
  if (types)
    archive.entries.set(
      '[Content_Types].xml',
      Buffer.from(
        types.replace('</Types>', () => override),
        'utf8',
      ),
    )
  return { num }
}
