// SPDX-License-Identifier: Apache-2.0
// The room around a turned picture (docs/spec/docs-picture-tab-ui.md). Word's own shadow or glow
// padding is often one-sided: each side keeps what is left after the old turn's room comes off,
// plus the new turn's room.

/** the room the turn of a picture takes beside and above it (EMU) */
function turnRoom(xml: string): [number, number] {
  const extent = /<wp:extent[^>]*?\bcx="(\d+)"[^>]*?\bcy="(\d+)"/.exec(xml)
  const rot = /<pic:spPr[^>]*>[\s\S]*?<a:xfrm[^>]*?\brot="(-?\d+)"/.exec(xml)
  if (!extent || !rot) return [0, 0]
  const rad = ((Number(rot[1]) / 60000) * Math.PI) / 180
  const cx = Number(extent[1])
  const cy = Number(extent[2])
  const w = Math.abs(cx * Math.cos(rad)) + Math.abs(cy * Math.sin(rad))
  const h = Math.abs(cx * Math.sin(rad)) + Math.abs(cy * Math.cos(rad))
  return [Math.max(0, Math.round((w - cx) / 2)), Math.max(0, Math.round((h - cy) / 2))]
}

/** the wp:effectExtent of a picture that was `before` and now needs `dx` and `dy` for its turn */
export function effectExtentXml(before: string, dx: number, dy: number): string {
  const [oldX, oldY] = turnRoom(before)
  const tag = /<wp:effectExtent\b[^>]*>/.exec(before)?.[0] ?? ''
  const side = (name: string, old: number, now: number) => {
    const own = Number(new RegExp(`\\b${name}="(-?\\d+)"`).exec(tag)?.[1] ?? 0)
    return Math.max(0, own - old) + now
  }
  return (
    `<wp:effectExtent l="${side('l', oldX, dx)}" t="${side('t', oldY, dy)}"` +
    ` r="${side('r', oldX, dx)}" b="${side('b', oldY, dy)}"/>`
  )
}
