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

async function ico(file, source, sizes) {
  const frames = []
  for (const size of sizes) frames.push({ size, png: await icon(source, size).toBuffer() })
  writeFileSync(file, encodeIco(frames))
}

await ico(join(web, 'favicon.ico'), svg, [16, 32, 48])
await ico(join(icons, 'icon.ico'), svg, [16, 20, 24, 32, 40, 48, 64, 128, 256])
for (const size of [44, 150, 50]) {
  const name = size === 50 ? 'StoreLogo' : `Square${size}x${size}Logo`
  await icon(svg, size).toFile(join(icons, `${name}.png`))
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
  mac.push(chunk(type, await icon(desktop, size).toBuffer()))
}
writeFileSync(join(icons, 'icon.icns'), chunk('icns', Buffer.concat(mac)))
for (const size of [32, 64, 128, 256, 512]) {
  const name = size === 512 ? 'icon' : size === 256 ? '128x128@2x' : `${size}x${size}`
  await icon(desktop, size).toFile(join(icons, `${name}.png`))
}

for (const size of [16, 32, 48, 128]) {
  await icon(svg, size).toFile(join(apps, `extension/icons/icon-${size}.png`))
}
const pwa = { 'apple-touch-icon': 180, 'icon-192': 192, 'icon-512': 512, 'icon-maskable-512': 512 }
for (const [name, size] of Object.entries(pwa)) {
  const file = join(web, `${name}.png`)
  await icon(touch, size).flatten({ background: ground }).toFile(file)
}

const logo = readFileSync(join(web, 'gladoffice-logo.svg'), 'utf8')
const share = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><g transform="translate(226 240) scale(1.5)">${logo}</g></svg>`
await sharp(Buffer.from(share)).flatten({ background: '#F8FAFC' }).toFile(join(web, 'og-image.png'))

const adaptive = svg.replace('0 0 16 16', '-10.75 -10.75 37.5 37.5')
for (const [density, scale] of Object.entries({ m: 1, h: 1.5, xh: 2, xxh: 3, xxxh: 4 })) {
  const name = join(res, `mipmap-${density}dpi/ic_launcher`)
  await icon(adaptive, 108 * scale).toFile(`${name}_foreground.png`)
  for (const [suffix, radius] of Object.entries({ '': 5, _round: 12.5 })) {
    const back = `<rect x="-4.5" y="-4.5" width="25" height="25" rx="${radius}" fill="${ground}"/>`
    const launcher = touch.replace('<circle', back + '<circle')
    await icon(launcher, 48 * scale).toFile(`${name}${suffix}.png`)
  }
}
