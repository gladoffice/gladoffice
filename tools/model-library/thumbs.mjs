// SPDX-License-Identifier: Apache-2.0
/**
 * The model library's thumbnails (docs/spec/scene3d.md, Model library): each GLB rendered
 * with the repository's three.js in headless Chromium (WebGL through SwiftShader) at
 * 512 px, scaled to 256 px and written as a WebP with a transparent background, so it
 * sits on either theme. Run through `import.mjs thumbs`; resumable: a thumbnail on disk
 * is kept unless --force. The machine is shared: it waits while the 1-minute load is
 * above `maxLoad`.
 */
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { loadavg } from 'node:os'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { FILES, REPO_ROOT, readCatalogue } from './lib/catalogue.mjs'

const require = createRequire(join(REPO_ROOT, 'packages', 'scene3d-core', 'package.json'))
// three's exports hide package.json: its main build lives in <package>/build/
const THREE_DIR = dirname(dirname(require.resolve('three')))
const TYPES = { '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.html': 'text/html' }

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
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(SIZE, SIZE)
renderer.setClearColor(0x000000, 0)
renderer.toneMapping = THREE.NeutralToneMapping
const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
const small = document.createElement('canvas')
small.width = small.height = 256
const loader = new GLTFLoader()

window.render = async (url) => {
  const gltf = await loader.loadAsync(url)
  const scene = new THREE.Scene()
  scene.environment = environment
  const sun = new THREE.DirectionalLight(0xffffff, 1.2)
  sun.position.set(3, 6, 4)
  scene.add(sun, gltf.scene)
  const box = new THREE.Box3().setFromObject(gltf.scene)
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 1000)
  const direction = new THREE.Vector3(0.9, 0.65, 1.6).normalize()
  const distance = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(15))) * 1.02
  camera.near = distance / 100
  camera.far = distance * 10
  camera.position.copy(sphere.center).addScaledVector(direction, distance)
  camera.lookAt(sphere.center)
  camera.updateProjectionMatrix()
  renderer.render(scene, camera)
  const context = small.getContext('2d')
  context.clearRect(0, 0, 256, 256)
  context.imageSmoothingQuality = 'high'
  context.drawImage(renderer.domElement, 0, 0, 256, 256)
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

/** Serves the page, three.js and the library's files on 127.0.0.1:<port>. */
function serve(port) {
  const roots = { '/three/': THREE_DIR, '/files/': FILES }
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname)
    if (path === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      return response.end(PAGE)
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

async function waitForLoad(maxLoad) {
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
  const { chromium } = await import('playwright')
  const server = await serve(port)
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  })
  let done = 0
  try {
    const page = await browser.newPage()
    page.on('pageerror', (error) => console.warn(`  page: ${error.message}`))
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForFunction(() => globalThis.ready === true)
    for (const [index, entry] of todo.entries()) {
      if (index && index % 10 === 0) await waitForLoad(maxLoad)
      try {
        const url = `/files/${entry.file}`
        const data = await page.evaluate((u) => globalThis.render(u), url)
        const bytes = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')
        if (bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('the page gave no WebP')
        mkdirSync(dirname(join(FILES, entry.thumb)), { recursive: true })
        writeFileSync(join(FILES, entry.thumb), bytes)
        done++
      } catch (error) {
        console.warn(`  ${entry.id}: ${error.message}`)
      }
    }
  } finally {
    await browser.close()
    server.close()
  }
  const left = catalogue.models.filter((entry) => !existsSync(join(FILES, entry.thumb))).length
  console.log(`Rendered ${done} thumbnail(s); ${left} model(s) still have none.`)
}
