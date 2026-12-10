// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BASE_CSP, OWN_SITES, appBuildEnv, appSites, siteCsp } from './app-web.mjs'

const tauri = (name) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../src-tauri/${name}`, import.meta.url)), 'utf8'))
const directives = (csp) =>
  Object.fromEntries(
    csp.split(';').map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/)
      return [name, sources]
    }),
  )
// the converter is not needed to test the environment
const NO_CONVERTER = { GLADOFFICE_CONVERT_DIR: '' }

test('the apps load templates, pictures and fonts from our own sites', () => {
  assert.deepEqual(OWN_SITES, {
    templates: 'https://tmpl0.gladoffice.com/',
    images:
      'https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/',
    fonts: 'https://font0.gladoffice.com/,https://font1.gladoffice.com/',
    models: 'https://gladoffice.com/',
  })
  for (const desktop of [false, true]) {
    const env = appBuildEnv({ PATH: '/bin', ...NO_CONVERTER }, { desktop })
    assert.equal(env.PATH, '/bin')
    assert.equal(env.GLADOFFICE_TEMPLATES_URL, 'https://tmpl0.gladoffice.com/')
    assert.equal(
      env.GLADOFFICE_IMAGES_URL,
      'https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/',
    )
    assert.equal(
      env.GLADOFFICE_FONTS_URL,
      'https://font0.gladoffice.com/,https://font1.gladoffice.com/',
    )
  }
  for (const url of [
    OWN_SITES.templates,
    ...OWN_SITES.images.split(','),
    ...OWN_SITES.fonts.split(','),
  ])
    assert.match(url, /^https:\/\/[a-z]+\d+\.gladoffice\.com\/$/)
})

test('the apps download the models they do not carry from our own site', () => {
  // Colorize and Smart Denoise (docs/spec/desktop.md, What the app carries; D4)
  for (const desktop of [false, true])
    assert.equal(
      appBuildEnv(NO_CONVERTER, { desktop }).GLADOFFICE_MODELS_URL,
      'https://gladoffice.com/',
    )
  assert.equal(
    appBuildEnv({ ...NO_CONVERTER, GLADOFFICE_MODELS_URL: 'http://127.0.0.1:4174/' })
      .GLADOFFICE_MODELS_URL,
    'http://127.0.0.1:4174/',
  )
  assert.deepEqual(appSites({}).models, 'https://gladoffice.com/')
})

test('a local run may name other sites and gets a CSP for them', () => {
  const env = {
    GLADOFFICE_TEMPLATES_URL: 'http://127.0.0.1:4175/',
    GLADOFFICE_IMAGES_URL: 'http://127.0.0.1:4177/,http://127.0.0.1:4178/',
    GLADOFFICE_FONTS_URL: 'http://127.0.0.1:4176/',
    GLADOFFICE_MODELS_URL: 'http://127.0.0.1:4174/',
  }
  assert.deepEqual(appBuildEnv(env), env)
  assert.ok(
    directives(siteCsp(BASE_CSP, appSites(env)))['connect-src'].includes('http://127.0.0.1:4174'),
  )
  const csp = directives(siteCsp(BASE_CSP, appSites(env)))
  assert.ok(csp['img-src'].includes('http://127.0.0.1:4177'))
  assert.ok(csp['img-src'].includes('http://127.0.0.1:4178'))
  assert.ok(csp['connect-src'].includes('http://127.0.0.1:4177'))
  assert.ok(csp['font-src'].includes('http://127.0.0.1:4176'))
  assert.ok(csp['connect-src'].includes('http://127.0.0.1:4175'))
  assert.ok(!csp['img-src'].includes('https://img0.gladoffice.com'))
  // without a picture site the pictures are on the template site
  const together = directives(siteCsp(BASE_CSP, appSites({ ...env, GLADOFFICE_IMAGES_URL: '' })))
  assert.ok(together['img-src'].includes('http://127.0.0.1:4175'))
})

test('e-book stylesheets and fonts load from object URLs, as on the web', () => {
  // the e-book reader hands a book's CSS and fonts to its page as blob: URLs (viewers.md)
  for (const csp of [BASE_CSP, tauri('tauri.conf.json').app.security.csp]) {
    const parts = directives(csp)
    assert.ok(parts['style-src'].includes('blob:'), csp)
    assert.ok(parts['font-src'].includes('blob:'), csp)
  }
})

test('the apps frame no data: page, set no base address and submit no form', () => {
  // docs/spec/architecture.md, Outside content (owner decision, 2026-11-24)
  for (const csp of [BASE_CSP, tauri('tauri.conf.json').app.security.csp]) {
    const parts = directives(csp)
    assert.ok(!parts['frame-src'].includes('data:'), csp)
    // the content origin's scheme (docs/spec/architecture.md, Outside content)
    assert.ok(parts['frame-src'].includes('gladoffice-content:'), csp)
    assert.ok(parts['frame-src'].includes('http://gladoffice-content.localhost'), csp)
    assert.deepEqual(parts['base-uri'], ["'none'"], csp)
    assert.deepEqual(parts['form-action'], ["'none'"], csp)
  }
})

test('the desktop build needs the converter package unless told to build without it', () => {
  assert.throws(() => appBuildEnv({}, { desktop: true }), /GLADOFFICE_CONVERT_DIR/)
  // the mobile app never carries it
  assert.doesNotThrow(() => appBuildEnv({}))
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-convert-'))
  try {
    assert.throws(
      () => appBuildEnv({ GLADOFFICE_CONVERT_DIR: dir }, { desktop: true }),
      /no manifest\.json/,
    )
    writeFileSync(join(dir, 'manifest.json'), '{}')
    assert.equal(
      appBuildEnv({ GLADOFFICE_CONVERT_DIR: dir }, { desktop: true }).GLADOFFICE_CONVERT_DIR,
      dir,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the desktop and mobile apps build with the sites and allow only them in the CSP', () => {
  const desktop = tauri('tauri.conf.json')
  assert.equal(desktop.build.beforeBuildCommand, 'node scripts/app-web.mjs --desktop')
  for (const name of ['tauri.android.conf.json', 'tauri.ios.conf.json']) {
    const config = tauri(name)
    assert.equal(config.build.beforeBuildCommand, 'node scripts/app-web.mjs', name)
    // the mobile apps inherit the desktop's CSP and headers
    assert.equal(config.app, undefined, name)
  }
  const csp = desktop.app.security.csp
  assert.equal(csp, siteCsp(BASE_CSP, appSites({})))
  const base = directives(BASE_CSP)
  const added = Object.fromEntries(
    Object.entries(directives(csp)).map(([directive, sources]) => [
      directive,
      sources.filter((source) => !base[directive].includes(source)),
    ]),
  )
  assert.deepEqual(Object.keys(added), Object.keys(base))
  for (const directive of Object.keys(added))
    if (!['img-src', 'font-src', 'connect-src'].includes(directive))
      assert.deepEqual(added[directive], [], directive)
  // the template site holds no pictures when picture sites serve them
  assert.deepEqual(added['img-src'], [
    'https://img0.gladoffice.com',
    'https://img1.gladoffice.com',
    'https://img2.gladoffice.com',
  ])
  assert.deepEqual(added['font-src'], [
    'https://font0.gladoffice.com',
    'https://font1.gladoffice.com',
  ])
  assert.deepEqual(added['connect-src'], [
    'https://tmpl0.gladoffice.com',
    'https://img0.gladoffice.com',
    'https://img1.gladoffice.com',
    'https://img2.gladoffice.com',
    'https://font0.gladoffice.com',
    'https://font1.gladoffice.com',
    'https://gladoffice.com',
  ])
})

test('the app page is cross-origin isolated for the converter', () => {
  // LibreOffice needs SharedArrayBuffer (docs/spec/architecture.md, The converter)
  assert.deepEqual(tauri('tauri.conf.json').app.security.headers, {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
  })
})

test('the apps are never built sparse', () => {
  for (const desktop of [false, true])
    assert.throws(
      () => appBuildEnv({ ...NO_CONVERTER, GLADOFFICE_SPARSE_BUILD: '1' }, { desktop }),
      /GLADOFFICE_SPARSE_BUILD/,
    )
})
