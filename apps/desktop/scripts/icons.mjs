// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodeIco } from '@gladoffice/image-editor/formats/ico'
import sharp from 'sharp'

const apps = resolve(import.meta.dirname, '../..')
const web = join(apps, 'web/public/')
const icons = join(apps, 'desktop/icons/')
const res = join(apps, 'mobile/src-tauri/gen/android/app/src/main/res/')
const svg = readFileSync(new URL('app-icon.svg', import.meta.url), 'utf8')
const pixels =
  '<path shape-rendering="crispEdges" fill="#FF5A5F" d="M4 8h2v1h1v1h2V9h1V8h2v2h-1v1h-1v1H6v-1H5v-1H4Z"/>'
// iOS and Android need an opaque ground
const ground = '#FFFFFF'
const desktop = svg.replace('0 0 16 16', '-1.875 -1.875 19.75 19.75')
const touch = svg.replace('0 0 16 16', '-4.5 -4.5 25 25')

function icon(source, size) {
  const drawing = size === 16 && source !== desktop ? source.replace(/<path[^>]+>/, pixels) : source
  const sized = drawing.replace('<svg ', `<svg width="${size}" height="${size}" `)
  return sharp(Buffer.from(sized)).png()
}

/** sharp stores the SVG's 72 dpi, by which Office sizes a tiled picture: the pHYs chunk goes */
async function bytes(image) {
  const png = await image.toBuffer()
  const at = png.indexOf('pHYs') - 4
  return Buffer.concat([png.subarray(0, at), png.subarray(at + 21)])
}

const save = async (file, image) => writeFileSync(file, await bytes(image))

async function ico(file, source, sizes) {
  const frames = []
  for (const size of sizes) frames.push({ size, png: await bytes(icon(source, size)) })
  writeFileSync(file, encodeIco(frames))
}

await ico(join(web, 'favicon.ico'), svg, [16, 32, 48])
await ico(join(icons, 'icon.ico'), svg, [16, 20, 24, 32, 40, 48, 64, 128, 256])
for (const size of [44, 150, 50]) {
  const name = size === 50 ? 'StoreLogo' : `Square${size}x${size}Logo`
  await save(join(icons, `${name}.png`), icon(svg, size))
}

function chunk(type, data) {
  const header = Buffer.alloc(8)
  header.write(type)
  header.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([header, data])
}

const mac = []
const sizes = { icp4: 16, icp5: 32, ic07: 128, ic08: 256, ic09: 512 }
const retina = { ic11: 32, ic12: 64, ic13: 256, ic14: 512, ic10: 1024 }
for (const [type, size] of Object.entries({ ...sizes, ...retina })) {
  mac.push(chunk(type, await bytes(icon(desktop, size))))
}
writeFileSync(join(icons, 'icon.icns'), chunk('icns', Buffer.concat(mac)))
for (const size of [32, 64, 128, 256, 512]) {
  const name = size === 512 ? 'icon' : size === 256 ? '128x128@2x' : `${size}x${size}`
  await save(join(icons, `${name}.png`), icon(desktop, size))
}

for (const size of [16, 32, 48, 128]) {
  await save(join(apps, `extension/icons/icon-${size}.png`), icon(svg, size))
}
const pwa = { 'apple-touch-icon': 180, 'icon-192': 192, 'icon-512': 512, 'icon-maskable-512': 512 }
for (const [name, size] of Object.entries(pwa)) {
  const file = join(web, `${name}.png`)
  await save(file, icon(touch, size).flatten({ background: ground }))
}

const logo = readFileSync(join(web, 'gladoffice-logo.svg'), 'utf8')
const share = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><g transform="translate(226 240) scale(1.5)">${logo}</g></svg>`
await save(
  join(web, 'og-image.png'),
  sharp(Buffer.from(share)).flatten({ background: '#F8FAFC' }).png(),
)

const adaptive = svg.replace('0 0 16 16', '-10.75 -10.75 37.5 37.5')
for (const [density, scale] of Object.entries({ m: 1, h: 1.5, xh: 2, xxh: 3, xxxh: 4 })) {
  const name = join(res, `mipmap-${density}dpi/ic_launcher`)
  await save(`${name}_foreground.png`, icon(adaptive, 108 * scale))
  for (const [suffix, radius] of Object.entries({ '': 5, _round: 12.5 })) {
    const back = `<rect x="-4.5" y="-4.5" width="25" height="25" rx="${radius}" fill="${ground}"/>`
    const launcher = touch.replace('<circle', back + '<circle')
    await save(`${name}${suffix}.png`, icon(launcher, 48 * scale))
  }
}
