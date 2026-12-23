// SPDX-License-Identifier: Apache-2.0
/**
 * The model library's thumbnails (docs/spec/scene3d.md, Model library): each GLB rendered
 * with the repository's three.js in headless Chromium (WebGL through SwiftShader) at
 * 512 px from a three-quarter view with a soft key light, cropped to what was drawn so the
 * model's larger side fills 80 % of the square, scaled to 256 px and written as a WebP
 * with a transparent background and a faint outline shadow, so it sits on either theme. An empty picture is an error. Run through `import.mjs thumbs`; resumable: a thumbnail on disk
 * is kept unless --force. The machine is shared: it waits while the 1-minute load is
 * above `maxLoad`.
 */
import { writeFileUnshared } from '../packs/unshared.mjs'
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { loadavg } from 'node:os'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { FILES, REPO_ROOT, readCatalogue } from './lib/catalogue.mjs'

const require = createRequire(join(REPO_ROOT, 'packages', 'scene3d-core', 'package.json'))
// three's exports hide package.json: its main build lives in <package>/build/
const THREE_DIR = dirname(dirname(require.resolve('three')))
const TYPES = {
  '.js': 'text/javascript',
  '.glb': 'model/gltf-binary',
  '.html': 'text/html',
  '.webp': 'image/webp',
}

const PAGE = `<!doctype html>
<meta charset="utf-8">
<script type="importmap">
{ "imports": { "three": "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" } }
</script>
<script type="module">
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

const SIZE = 512
/** the model's larger side fills this share of the thumbnail */
const FILL = 0.8
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(SIZE, SIZE)
renderer.setClearColor(0x000000, 0)
renderer.toneMapping = THREE.NeutralToneMapping
const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
const full = document.createElement('canvas')
full.width = full.height = SIZE
const small = document.createElement('canvas')
small.width = small.height = 256
const loader = new GLTFLoader()

/** the bounding box of the pixels that are not transparent, or null for an empty picture */
function opaqueBox(context) {
  const { data } = context.getImageData(0, 0, SIZE, SIZE)
  let left = SIZE, top = SIZE, right = -1, bottom = -1
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      if (data[(y * SIZE + x) * 4 + 3] > 8) {
        if (x < left) left = x
        if (x > right) right = x
        if (y < top) top = y
        if (y > bottom) bottom = y
      }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 }
}

window.render = async (url) => {
  const gltf = await loader.loadAsync(url)
  const scene = new THREE.Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.9
  // a soft key light from above the camera's left shoulder, a faint fill from the right
  const key = new THREE.DirectionalLight(0xffffff, 1.6)
  key.position.set(-2, 5, 4)
  const fill = new THREE.DirectionalLight(0xffffff, 0.35)
  fill.position.set(4, 1, 1)
  scene.add(key, fill, gltf.scene)
  const box = new THREE.Box3().setFromObject(gltf.scene)
  if (box.isEmpty()) throw new Error('the model has no geometry')
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 1000)
  // a three-quarter view: from the front right, about 25 degrees above
  const direction = new THREE.Vector3(1, 0.8, 1.5).normalize()
  const distance = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(15))) * 1.02
  camera.near = distance / 100
  camera.far = distance * 10
  camera.position.copy(sphere.center).addScaledVector(direction, distance)
  camera.lookAt(sphere.center)
  camera.updateProjectionMatrix()
  renderer.render(scene, camera)
  // framed by what was drawn: the larger side fills FILL of the square, centred
  const fullContext = full.getContext('2d', { willReadFrequently: true })
  fullContext.clearRect(0, 0, SIZE, SIZE)
  fullContext.drawImage(renderer.domElement, 0, 0)
  const drawn = opaqueBox(fullContext)
  if (!drawn) throw new Error('the picture is empty')
  const side = Math.max(drawn.width, drawn.height) / FILL
  const context = small.getContext('2d')
  context.clearRect(0, 0, 256, 256)
  context.imageSmoothingQuality = 'high'
  // a faint shadow around the outline: pale models (white goods, cutlery) still read on a
  // light background, and it vanishes on a dark one
  context.shadowColor = 'rgba(0, 0, 0, 0.28)'
  context.shadowBlur = 4
  context.shadowOffsetY = 1
  const scale = 256 / side
  context.drawImage(
    full,
    drawn.left,
    drawn.top,
    drawn.width,
    drawn.height,
    (256 - drawn.width * scale) / 2,
    (256 - drawn.height * scale) / 2,
    drawn.width * scale,
    drawn.height * scale,
  )
  gltf.scene.traverse((node) => {
    node.geometry?.dispose()
    for (const material of [node.material].flat()) {
      if (!material) continue
      for (const value of Object.values(material)) if (value?.isTexture) value.dispose()
      material.dispose()
    }
  })
  return small.toDataURL('image/webp', 0.86)
}
window.ready = true
</script>`

/**
 * Serves `page`, three.js, the library's files and `scripts` (path → text) on
 * 127.0.0.1:<port>.
 */
function serve(port, page = PAGE, scripts = {}) {
  const roots = { '/three/': THREE_DIR, '/files/': FILES }
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname)
    if (path === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      return response.end(page)
    }
    if (Object.hasOwn(scripts, path)) {
      response.writeHead(200, { 'Content-Type': 'text/javascript' })
      return response.end(scripts[path])
    }
    const prefix = Object.keys(roots).find((p) => path.startsWith(p))
    const root = prefix && roots[prefix]
    const file = root && normalize(join(root, path.slice(prefix.length)))
    if (!file || !file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404)
      return response.end()
    }
    response.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    })
    createReadStream(file).pipe(response)
  })
  return new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => done(server))
  })
}

/**
 * Runs `run(page)` on `page` (the model thumbnail page by default) served on `port`, in
 * headless Chromium with WebGL through SwiftShader, once the page says it is ready.
 */
export async function inBrowser({ port, page: html = PAGE, scripts = {} }, run) {
  const { chromium } = await import('playwright')
  const server = await serve(port, html, scripts)
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  })
  try {
    const page = await browser.newPage()
    page.on('pageerror', (error) => console.warn(`  page: ${error.message}`))
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForFunction(() => globalThis.ready === true)
    return await run(page)
  } finally {
    await browser.close()
    server.close()
  }
}

/** Waits while the machine's 1-minute load is above `maxLoad`. */
export async function waitForLoad(maxLoad) {
  for (;;) {
    const load = loadavg()[0]
    if (load <= maxLoad) return
    console.log(`Load ${load.toFixed(1)} is over ${maxLoad}; waiting a minute...`)
    await new Promise((done) => setTimeout(done, 60_000))
  }
}

export async function renderThumbs({
  limit = Infinity,
  force = false,
  port = 4890,
  maxLoad = 30,
  only = null,
}) {
  const catalogue = readCatalogue()
  const todo = catalogue.models
    .filter((entry) => existsSync(join(FILES, entry.file)))
    .filter((entry) => !only || only.includes(entry.id))
    .filter((entry) => force || !existsSync(join(FILES, entry.thumb)))
    .slice(0, limit)
  if (!todo.length) return console.log('Every model has its thumbnail.')
  await waitForLoad(maxLoad)
  let done = 0
  await inBrowser({ port }, async (page) => {
    for (const [index, entry] of todo.entries()) {
      if (index && index % 10 === 0) await waitForLoad(maxLoad)
      try {
        const url = `/files/${entry.file}`
        const data = await page.evaluate((u) => globalThis.render(u), url)
        const bytes = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')
        if (bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('the page gave no WebP')
        mkdirSync(dirname(join(FILES, entry.thumb)), { recursive: true })
        writeFileUnshared(join(FILES, entry.thumb), bytes)
        done++
      } catch (error) {
        process.exitCode = 1
        console.warn(`  ${entry.id}: ${error.message}`)
      }
    }
  })
  const left = catalogue.models.filter((entry) => !existsSync(join(FILES, entry.thumb))).length
  console.log(`Rendered ${done} thumbnail(s); ${left} model(s) still have none.`)
}
