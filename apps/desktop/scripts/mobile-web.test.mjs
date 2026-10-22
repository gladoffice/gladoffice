// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { OWN_SITES, mobileBuildEnv, mobileCsp, mobileSites } from './mobile-web.mjs'

const tauri = (name) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../src-tauri/${name}`, import.meta.url)), 'utf8'))
const desktopCsp = tauri('tauri.conf.json').app.security.csp
const directives = (csp) =>
  Object.fromEntries(
    csp.split(';').map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/)
      return [name, sources]
    }),
  )

test('the mobile build loads templates, pictures and fonts from our own sites', () => {
  assert.deepEqual(OWN_SITES, {
    templates: 'https://tmpl0.gladoffice.com/',
    images: 'https://img0.gladoffice.com/',
    fonts: 'https://font0.gladoffice.com/',
  })
  const env = mobileBuildEnv({ PATH: '/bin' })
  assert.equal(env.PATH, '/bin')
  assert.equal(env.GLADOFFICE_TEMPLATES_URL, 'https://tmpl0.gladoffice.com/')
  assert.equal(env.GLADOFFICE_IMAGES_URL, 'https://img0.gladoffice.com/')
  assert.equal(env.GLADOFFICE_FONTS_URL, 'https://font0.gladoffice.com/')
  for (const url of Object.values(OWN_SITES))
    assert.match(url, /^https:\/\/[a-z]+\d+\.gladoffice\.com\/$/)
})

test('a local run may name other sites and gets a CSP for them', () => {
  const env = {
    GLADOFFICE_TEMPLATES_URL: 'http://127.0.0.1:4175/',
    GLADOFFICE_IMAGES_URL: 'http://127.0.0.1:4177/,http://127.0.0.1:4178/',
    GLADOFFICE_FONTS_URL: 'http://127.0.0.1:4176/',
  }
  assert.deepEqual(mobileBuildEnv(env), env)
  const csp = directives(mobileCsp(desktopCsp, mobileSites(env)))
  assert.ok(csp['img-src'].includes('http://127.0.0.1:4177'))
  assert.ok(csp['img-src'].includes('http://127.0.0.1:4178'))
  assert.ok(csp['connect-src'].includes('http://127.0.0.1:4177'))
  assert.ok(csp['font-src'].includes('http://127.0.0.1:4176'))
  assert.ok(csp['connect-src'].includes('http://127.0.0.1:4175'))
  assert.ok(!csp['img-src'].includes('https://img0.gladoffice.com'))
  // without a picture site the pictures are on the template site
  const together = directives(
    mobileCsp(desktopCsp, mobileSites({ ...env, GLADOFFICE_IMAGES_URL: '' })),
  )
  assert.ok(together['img-src'].includes('http://127.0.0.1:4175'))
})

test('the mobile configurations build with the sites and allow only them in the CSP', () => {
  const desktop = directives(desktopCsp)
  for (const name of ['tauri.android.conf.json', 'tauri.ios.conf.json']) {
    const config = tauri(name)
    assert.equal(config.build.beforeBuildCommand, 'node scripts/mobile-web.mjs', name)
    const csp = config.app.security.csp
    assert.equal(csp, mobileCsp(desktopCsp, mobileSites({})), name)
    const mobile = directives(csp)
    assert.deepEqual(Object.keys(mobile), Object.keys(desktop), name)
    const added = Object.fromEntries(
      Object.entries(mobile).map(([directive, sources]) => [
        directive,
        sources.filter((source) => !desktop[directive].includes(source)),
      ]),
    )
    for (const directive of Object.keys(added))
      if (!['img-src', 'font-src', 'connect-src'].includes(directive))
        assert.deepEqual(added[directive], [], `${name} ${directive}`)
    // the template site holds no pictures when a picture site serves them
    assert.deepEqual(added['img-src'], ['https://img0.gladoffice.com'])
    assert.deepEqual(added['font-src'], ['https://font0.gladoffice.com'])
    assert.deepEqual(added['connect-src'], [
      'https://tmpl0.gladoffice.com',
      'https://img0.gladoffice.com',
      'https://font0.gladoffice.com',
    ])
  }
})
