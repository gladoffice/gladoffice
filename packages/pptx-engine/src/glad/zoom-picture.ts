// SPDX-License-Identifier: Apache-2.0
import { alternateContentBranches } from '../generate'

// PowerPoint displays the zoom's blip, while Slides opens the fallback picture.
export function replaceZoomPicture(xml: string, replace: (part: string) => string): string {
  const fallback =
    xml.includes('<psez:sectionZm') && alternateContentBranches(xml)?.find((b) => b.fallback)
  if (!fallback) return replace(xml)
  return (
    replace(xml.slice(0, fallback.start)) +
    replace(xml.slice(fallback.start, fallback.end)) +
    xml.slice(fallback.end)
  )
}
