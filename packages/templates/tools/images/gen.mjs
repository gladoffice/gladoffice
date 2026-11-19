#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Generate an image through an API, then register it like import.mjs does.
 *   node tools/images/gen.mjs --provider openai|google|fal --prompt "<prompt>" \
 *     --name <slug> --kind photo --author "<model>" [--size 1536x1024] [--model <id>] [--force]
 * Keys: OPENAI_API_KEY | GEMINI_API_KEY | FAL_KEY. Model: --model or GLADOFFICE_IMAGE_MODEL.
 * Raw responses are cached in .cache/images/<name>-<hash>.<ext>, keyed by provider, model, prompt
 * and size: re-running the same request after a crash reuses the file instead of paying again,
 * while any change to the request generates a new image.
 *
 * API shapes, checked against the official docs on 2026-10-05:
 * - OpenAI  POST https://api.openai.com/v1/images/generations, `Authorization: Bearer`,
 *           { model, prompt, size: "WxH" (multiples of 16; 1536x1024 etc.), quality, output_format }
 *           → data[0].b64_json. Models: gpt-image-2.5-sunburst (most capable), gpt-image-2.5-flare.
 * - Google  POST https://generativelanguage.googleapis.com/v1beta/interactions, `x-goog-api-key`,
 *           { model, input: [{ type: "text", text }], response_format: { type: "image",
 *           mime_type, aspect_ratio: "16:9", image_size: "2K" } }
 *           → steps[].content[] { type: "image", data (base64), mime_type }.
 *           Models: gemini-3-pro-image, gemini-3.1-flash-image.
 * - fal     POST https://fal.run/<model> (synchronous), `Authorization: Key <FAL_KEY>`,
 *           { prompt, image_size: { width, height }, output_format: "png" }
 *           → images[0].url (+ content_type). Default model fal-ai/flux/dev.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newPictureName } from '../../scripts/picture-sites.mjs'
import { TEMPLATES_ROOT } from '../lib/browser.mjs'
import {
  assertNewName,
  encodeWebp,
  generationCacheKey,
  parseArgs,
  registerAsset,
  today,
} from './lib.mjs'

const PROVIDERS = {
  openai: { key: 'OPENAI_API_KEY', model: 'gpt-image-2.5-sunburst', call: openai },
  google: { key: 'GEMINI_API_KEY', model: 'gemini-3-pro-image', call: google },
  fal: { key: 'FAL_KEY', model: 'fal-ai/flux/dev', call: fal },
}

const a = parseArgs(process.argv.slice(2))
const provider = PROVIDERS[a.provider]
for (const k of ['provider', 'prompt', 'name', 'kind', 'author'])
  if (!a[k] || a[k] === true) {
    console.error(
      `missing --${k}\nusage: gen.mjs --provider openai|google|fal --prompt "<prompt>" --name <slug> --kind <kind> --author "<model>" [--size 1536x1024]`,
    )
    process.exit(2)
  }
if (!provider) {
  console.error(`unknown --provider "${a.provider}" (openai | google | fal)`)
  process.exit(2)
}
const key = process.env[provider.key]
if (!key) {
  console.error(
    `${provider.key} is not set. Use tools/images/art.mjs (code-drawn) or import.mjs (an image you generated elsewhere).`,
  )
  process.exit(2)
}
const name = newPictureName(`${a.name}.webp`)
assertNewName(name, { force: !!a.force }) // before spending money
const model = a.model ?? process.env.GLADOFFICE_IMAGE_MODEL ?? provider.model
const [w, h] = String(a.size ?? '1536x1024')
  .split('x')
  .map(Number)

const cacheDir = join(TEMPLATES_ROOT, '.cache', 'images')
mkdirSync(cacheDir, { recursive: true })
const cacheStem = generationCacheKey({
  name: a.name,
  provider: a.provider,
  model,
  prompt: a.prompt,
  size: `${w}x${h}`,
})
const cached = ['png', 'jpg', 'webp']
  .map((ext) => join(cacheDir, `${cacheStem}.${ext}`))
  .find(existsSync)
let bytes
let mime
if (cached) {
  bytes = readFileSync(cached)
  mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[cached.split('.').pop()]
  console.log(`  reusing cached ${cached}`)
} else {
  ;({ bytes, mime } = await provider.call({ prompt: a.prompt, w, h, model, key }))
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
  writeFileSync(join(cacheDir, `${cacheStem}.${ext}`), bytes)
}

const webp = await encodeWebp(bytes, { mime })
const entry = registerAsset(
  name,
  webp,
  {
    kind: a.kind,
    method: 'api',
    generator: `${a.provider}:${model}`,
    prompt: a.prompt,
    author: a.author,
    license: 'CC0-1.0',
    createdAt: today(),
    ...(a.description ? { description: a.description } : {}),
  },
  { force: !!a.force },
)
console.log(
  `✓ ${name} ${entry.width}×${entry.height} ${(entry.bytes / 1024).toFixed(0)} KB → "src": "asset:${name}"`,
)

async function post(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}: ${text.slice(0, 500)}`)
  return JSON.parse(text)
}

async function openai({ prompt, w, h, model, key }) {
  // the API wants multiples of 16
  const size = `${Math.round(w / 16) * 16}x${Math.round(h / 16) * 16}`
  const json = await post(
    'https://api.openai.com/v1/images/generations',
    { authorization: `Bearer ${key}` },
    { model, prompt, size, quality: 'high', output_format: 'png', n: 1 },
  )
  const b64 = json.data?.[0]?.b64_json
  if (!b64) throw new Error(`no b64_json in OpenAI response: ${JSON.stringify(json).slice(0, 300)}`)
  return { bytes: Buffer.from(b64, 'base64'), mime: 'image/png' }
}

function aspectRatio(w, h) {
  const ratios = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']
  const want = w / h
  return ratios.reduce((best, r) => {
    const [x, y] = r.split(':').map(Number)
    const [bx, by] = best.split(':').map(Number)
    return Math.abs(Math.log(x / y / want)) < Math.abs(Math.log(bx / by / want)) ? r : best
  })
}

async function google({ prompt, w, h, model, key }) {
  const json = await post(
    'https://generativelanguage.googleapis.com/v1beta/interactions',
    { 'x-goog-api-key': key },
    {
      model,
      input: [{ type: 'text', text: prompt }],
      response_format: {
        type: 'image',
        mime_type: 'image/png',
        aspect_ratio: aspectRatio(w, h),
        image_size: Math.max(w, h) > 1024 ? '2K' : '1K',
      },
    },
  )
  // find the first image block anywhere in the response (steps[].content[] today;
  // also accepts generateContent's inlineData shape)
  /** @type {{ data: string, mime?: string } | null} */
  let found = null
  const walk = (v) => {
    if (found || !v || typeof v !== 'object') return
    if (v.type === 'image' && typeof v.data === 'string')
      found = { data: v.data, mime: v.mime_type }
    else if (v.inlineData?.data) found = { data: v.inlineData.data, mime: v.inlineData.mimeType }
    else for (const x of Object.values(v)) walk(x)
  }
  walk(json)
  if (!found) throw new Error(`no image in Gemini response: ${JSON.stringify(json).slice(0, 300)}`)
  const image = /** @type {{ data: string, mime?: string }} */ (found)
  return { bytes: Buffer.from(image.data, 'base64'), mime: image.mime ?? 'image/png' }
}

async function fal({ prompt, w, h, model, key }) {
  const json = await post(
    `https://fal.run/${model}`,
    { authorization: `Key ${key}` },
    { prompt, image_size: { width: w, height: h }, output_format: 'png', num_images: 1 },
  )
  const img = json.images?.[0]
  if (!img?.url) throw new Error(`no image in fal response: ${JSON.stringify(json).slice(0, 300)}`)
  if (img.url.startsWith('data:')) {
    const [head, b64] = img.url.split(',')
    return { bytes: Buffer.from(b64, 'base64'), mime: head.slice(5).split(';')[0] }
  }
  const res = await fetch(img.url)
  if (!res.ok) throw new Error(`download ${img.url} → HTTP ${res.status}`)
  return {
    bytes: Buffer.from(await res.arrayBuffer()),
    mime: img.content_type ?? res.headers.get('content-type') ?? 'image/png',
  }
}
