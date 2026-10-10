// SPDX-License-Identifier: Apache-2.0
export function contextMenuPosition({
  x,
  y,
  width,
  height,
  viewportWidth,
  viewportHeight,
}: {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}) {
  const maxWidth = Math.max(0, viewportWidth - 16)
  const maxHeight = Math.max(0, viewportHeight - 16)
  return {
    left: Math.max(8, Math.min(x, viewportWidth - Math.min(width, maxWidth) - 8)),
    top: Math.max(
      8,
      y + height > viewportHeight - 8
        ? Math.min(y - height, viewportHeight - Math.min(height, maxHeight) - 8)
        : y,
    ),
    maxWidth,
    maxHeight,
  }
}
