// SPDX-License-Identifier: Apache-2.0
// The 3D model viewer (docs/spec/viewers.md, 3D model): a hand-built GLB opens, orbits with
// the mouse and saves as STL.
import { expect, test } from '@playwright/test'
import { dropFile, fallbackFileApis, saveDownload } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a 1 × 2 × 3 box (8 vertices, 12 triangles) as a minimal GLB */
function boxGlb(): Buffer {
  const positions = new Float32Array(
    [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [
      i & 1 ? 0.5 : -0.5,
      i & 2 ? 1 : -1,
      i & 4 ? 1.5 : -1.5,
    ]),
  )
  // two triangles per face, wound outwards
  const faces = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
  ]
  const indices = new Uint16Array(faces.flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!]))
  const bin = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(indices.buffer)])
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 8,
        type: 'VEC3',
        min: [-0.5, -1, -1.5],
        max: [0.5, 1, 1.5],
      },
      { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
  }
  const pad = (b: Buffer, fill: number) =>
    Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)])
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20)
  const data = pad(bin, 0)
  const chunk = (b: Buffer, type: number) => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(b.length, 0)
    head.writeUInt32LE(type, 4)
    return Buffer.concat([head, b])
  }
  const body = Buffer.concat([chunk(text, 0x4e4f534a), chunk(data, 0x004e4942)])
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + body.length, 8)
  return Buffer.concat([header, body])
}

test('a GLB opens, orbits and saves as STL', async ({ page }, testInfo) => {
  await page.goto('/')
  await dropFile(page, 'box.glb', boxGlb(), 'model/gltf-binary')
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="model"]')
  const canvas = root.locator('canvas')
  await expect(canvas).toBeVisible()
  await expect(root.locator('[data-mv-triangles]')).toContainText('12')

  // orbit: a drag changes the picture, Reset view brings it back
  const shot = () => canvas.screenshot()
  const before = await shot()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 40, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await shot()).equals(before)).toBe(false)
  await root.locator('[data-mv-reset]').click()
  await root.locator('[data-mv-wireframe]').click()
  await expect(root.locator('[data-mv-wireframe]')).toHaveAttribute('aria-pressed', 'true')

  const { bytes } = await saveDownload(page, testInfo, 'box.stl', 'stl')
  // binary STL: an 80-byte header, then the triangle count
  expect(bytes.readUInt32LE(80)).toBe(12)
  expect(bytes.length).toBe(84 + 12 * 50)
})
