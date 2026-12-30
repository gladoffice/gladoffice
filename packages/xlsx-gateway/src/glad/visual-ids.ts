// SPDX-License-Identifier: Apache-2.0
// The spreadsheetDrawing namespace is conventionally bound to `xdr:`, but
// openpyxl writes it as the DEFAULT namespace (no prefix) — and the sidecar
// counts anchors by local name, so the index pairing must see those too.
export const ANCHOR_PATTERN =
  /<([A-Za-z_][\w.-]*:)?(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/\1\2>/g

export async function readVisualIds(
  visuals: { id: string; drawingPath?: string | undefined; drawingIndex?: number | undefined }[],
  read: (paths: string[]) => Promise<{ bytes: Uint8Array }[]>,
) {
  const paths = [...new Set(visuals.flatMap((v) => (v.drawingPath ? [v.drawingPath] : [])))]
  const media = new Map<string, string>()
  if (!paths.length) return media
  const parts = await read(paths)
  for (const [i, { bytes }] of parts.entries()) {
    const path = paths[i]!
    const part = path.slice('xl/drawings/'.length, -4).replace(/^drawing(?=\d+$)/, '')
    const anchors = [...new TextDecoder().decode(bytes).matchAll(ANCHOR_PATTERN)]
    for (const v of visuals) {
      if (v.drawingPath !== path || v.drawingIndex === undefined) continue
      const xml = anchors[v.drawingIndex]?.[0]
      if (!xml) continue
      const shape = /<(?:[\w.-]+:)?cNvPr\b[^>]*?\sid=["'](\d+)/.exec(xml)?.[1]
      const guid = /<a16:creationId\b[^>]*?\sid="\{([\da-f-]+)/i.exec(xml)?.[1]
      if (!shape && !guid) continue
      const id = `v${part}-${shape ?? ''}${guid ? '-' + guid.slice(-12) : ''}`
      // some writers give every shape of a drawing one id: the later ones keep the reader's
      if (media.has(id)) continue
      media.set(id, v.id)
      v.id = id
    }
  }
  return media
}
