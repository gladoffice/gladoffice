// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  headersForPath,
  missingFile,
  parseStaticHeaders,
  staticHeadersFile,
} from '../config/static-headers'

describe('shipped static headers', () => {
  const rules = parseStaticHeaders(readFileSync(resolve('public/_headers'), 'utf8'))
  it('applies the real CSP to both shell and editor frames', () => {
    for (const path of ['/', '/index.html', '/editor.html']) {
      const headers = headersForPath(rules, path)
      expect(headers['Content-Security-Policy']).toContain("script-src 'self' 'wasm-unsafe-eval'")
      expect(headers['Content-Security-Policy']).not.toContain("'unsafe-eval'")
      expect(headers['Content-Security-Policy']).toContain("img-src 'self' data: blob:;")
      // video and audio embedded in documents play from data and blob URLs
      expect(headers['Content-Security-Policy']).toContain("media-src 'self' data: blob:;")
      // an e-book's stylesheets reach its pages as blob URLs (viewers.md, E-book)
      expect(headers['Content-Security-Policy']).toContain(
        "style-src 'self' 'unsafe-inline' blob:;",
      )
    }
  })
  it('tells browsers to use HTTPS only and lets no page set a base address', () => {
    for (const path of ['/', '/index.html', '/editor.html', '/assets/x.js']) {
      const headers = headersForPath(rules, path)
      // short to start; raised after launch (docs/spec/architecture.md, Build and hosting)
      expect(headers['Strict-Transport-Security']).toBe('max-age=86400')
      expect(headers['Content-Security-Policy']).toContain("base-uri 'none';")
    }
  })
  it("lets the app's own pages use the microphone, and nothing else the camera or location", () => {
    // Record in the Audio editor and on a video's Voice lane ask for the microphone
    // (docs/spec/audio.md, docs/spec/video.md, 3); the editor frames are the same origin
    for (const path of ['/', '/index.html', '/editor.html']) {
      const policy = headersForPath(rules, path)['Permissions-Policy']
      expect(policy).toContain('microphone=(self)')
      expect(policy).toContain('camera=()')
      expect(policy).toContain('geolocation=()')
      expect(policy).toContain('payment=()')
    }
    // the shell lets its editor frames ask for it
    const panel = readFileSync(resolve('src/components/EditorPanel.svelte'), 'utf8')
    expect(panel).toMatch(/<iframe[^>]*allow="[^"]*\bmicrophone\b/s)
  })
  it('reports Trusted Types violations for the named policies without enforcing them yet', () => {
    // docs/spec/architecture.md, Trusted Types: step 4 moves the directive into the enforced
    // policy, a visible change of this test
    for (const path of ['/', '/index.html', '/editor.html', '/html2docx.html', '/about']) {
      const headers = headersForPath(rules, path)
      const report = headers['Content-Security-Policy-Report-Only']!
      expect(report, path).toBe(
        "require-trusted-types-for 'script'; trusted-types svelte-html svelte-trusted-html dompurify ProseMirrorClipboard default",
      )
      // no endpoint in production: the violations show in the console
      expect(report).not.toMatch(/report-(uri|to)/)
      expect(headers['Content-Security-Policy'], path).not.toContain('trusted-types')
    }
    // the frames with their own policy take no part
    for (const path of ['/web-present.html', '/web-present', '/embed-frame.html'])
      expect(headersForPath(rules, path)['Content-Security-Policy-Report-Only']).toBeUndefined()
  })
  it('each page entry installs the default Trusted Types policy before anything else runs', () => {
    // a worker started by an earlier import would meet no default policy (architecture.md,
    // Trusted Types step 4)
    // and a worker that starts workers of its own (the PDF office converter: OCR, raster)
    for (const entry of [
      'src/main.ts',
      'src/editor-runtime.ts',
      'src/html2docx-host.ts',
      '../pdf/src/engine/convert/office.worker.ts',
    ]) {
      const first = /^import\s+['"]([^'"]+)['"]/m.exec(
        readFileSync(resolve(entry), 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\/\/.*$/gm, ''),
      )?.[1]
      expect(first, entry).toBe('@gladoffice/platform/trusted-types-default')
    }
  })
  it('allows no form submissions from any page', () => {
    for (const path of ['/', '/index.html', '/editor.html'])
      expect(headersForPath(rules, path)['Content-Security-Policy']).toContain(
        "form-action 'none';",
      )
  })
  it('isolates every page across origins, for the threaded office-format converter', () => {
    for (const path of [
      '/',
      '/index.html',
      '/editor.html',
      '/assets/x.js',
      '/convert/writer/a.bin',
    ]) {
      const headers = headersForPath(rules, path)
      expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin')
      expect(headers['Cross-Origin-Embedder-Policy']).toBe('require-corp')
    }
  })
  it('serves nested WASM with the right MIME and immutable asset caching', () => {
    const headers = headersForPath(rules, '/assets/engine-1234.wasm')
    expect(headers['Content-Type']).toBe('application/wasm')
    expect(headers['Cache-Control']).toContain('immutable')
    expect(headers['Vary']).toBe('Accept-Encoding')
  })
  it('hashed converter pieces, OCR, cutout, runtime and speech files are cached for a year', () => {
    // docs/spec/architecture.md, Heavy files on use
    const year = 'public, max-age=31536000, immutable'
    for (const path of [
      '/convert/writer.0123456789ab/wasm.0.aaaaaaaaaaaa.gz',
      '/convert/calc.0123456789ab/data.1.bbbbbbbbbbbb.gz',
      '/pdf/tessdata/abcdef012345/eng.traineddata.gz',
      '/cutout/abcdef012345/u2netp_fp16.onnx',
      '/ort/abcdef012345/ort-wasm-simd-threaded.asyncify.1.wasm',
      '/tts/abcdef012345/model.onnx.0.gz',
      '/assets/x.js',
    ])
      expect(headersForPath(rules, path)['Cache-Control'], path).toBe(year)
    // the converter's other files revalidate: the frame and its list change with a release
    for (const path of ['/convert/manifest.json', '/convert/writer.0123456789ab/runner.js'])
      expect(headersForPath(rules, path)['Cache-Control'], path).toBe('no-cache')
    // Cloudflare Pages joins the values of every matching rule: each long-lived rule
    // detaches the site-wide no-cache first
    const source = readFileSync(resolve('public/_headers'), 'utf8')
    for (const path of [
      '/assets/*',
      '/pdfjs/*',
      '/convert/*.gz',
      '/pdf/tessdata/*',
      '/cutout/*',
      '/ort/*',
      '/tts/*',
    ])
      expect(source).toContain(`${path}\n  ! Cache-Control\n  Cache-Control: ${year}\n`)
  })
  it('revalidates the worker and serves attribution as readable plain text', () => {
    expect(headersForPath(rules, '/sw.js')['Cache-Control']).toBe('no-cache')
    expect(headersForPath(rules, '/licenses/NOTICE')['Content-Type']).toBe(
      'text/plain; charset=utf-8',
    )
  })
  it('the present frame runs only its own bootstrap and blob scripts and loads nothing', () => {
    // docs/spec/editors.md, Website & App design › Present
    const page = readFileSync(resolve('public/web-present.html'), 'utf8')
    const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    expect(scripts).toHaveLength(1)
    const hash = createHash('sha256').update(scripts[0]!).digest('base64')
    for (const path of ['/web-present.html', '/web-present']) {
      const headers = headersForPath(rules, path)
      // the frame is sandboxed, so its own origin is opaque: Firefox needs this to load it
      // under the site's Cross-Origin-Embedder-Policy
      expect(headers['Cross-Origin-Resource-Policy']).toBe('cross-origin')
      const policy = headers['Content-Security-Policy']!
      const directives = new Map(
        policy.split(';').map((d) => {
          const [name, ...values] = d.trim().split(/\s+/)
          return [name!, values.join(' ')]
        }),
      )
      expect(directives.get('default-src')).toBe("'none'")
      expect(directives.get('script-src')).toBe(`'sha256-${hash}' blob:`)
      for (const name of ['img-src', 'media-src', 'font-src'])
        expect(directives.get(name)).toBe('data: blob:')
      expect(directives.get('style-src')).toBe("'unsafe-inline'")
      expect(directives.get('form-action')).toBe("'none'")
      expect(directives.get('frame-ancestors')).toBe("'self'")
      expect(policy).not.toMatch(/'self'.*src|connect-src|https?:/)
      // an opaque origin even when the page is opened at the top of a tab
      expect(directives.get('sandbox')).toBe('allow-scripts')
      // still isolated like every page, so the editor can frame it
      expect(headers['Cross-Origin-Embedder-Policy']).toBe('require-corp')
    }
    // the rest of the site keeps its own policy
    expect(headersForPath(rules, '/editor.html')['Content-Security-Policy']).toContain(
      "script-src 'self' 'wasm-unsafe-eval'",
    )
  })
  it('the embed frame runs a previewed snippet with https scripts and no isolation', () => {
    // docs/spec/editors.md, Embeds
    for (const path of ['/embed-frame.html', '/embed-frame']) {
      const headers = headersForPath(rules, path)
      expect(headers['Cross-Origin-Embedder-Policy']).toBeUndefined()
      expect(headers['Cross-Origin-Resource-Policy']).toBe('cross-origin')
      const policy = headers['Content-Security-Policy']!
      expect(policy).toContain("default-src 'none'")
      expect(policy).toContain("script-src https: 'unsafe-inline'")
      expect(policy).toContain("frame-ancestors 'self'")
      expect(policy).not.toMatch(/'self'.*src|http:/)
    }
  })
  it('the embed and present frames keep an opaque origin however they are opened', () => {
    // docs/spec/architecture.md, Outside content: a link to /embed-frame.html#<script> at the
    // top of a tab, or a frame of it without the editor's sandbox, never runs on the site's origin
    for (const path of ['/embed-frame.html', '/embed-frame', '/web-present.html', '/web-present']) {
      const policy = headersForPath(rules, path)['Content-Security-Policy']!
      const sandbox = policy
        .split(';')
        .map((d) => d.trim())
        .find((d) => d.startsWith('sandbox'))
      expect(sandbox, path).toMatch(/^sandbox allow-scripts\b/)
      expect(sandbox, path).not.toContain('allow-same-origin')
      expect(sandbox, path).not.toContain('allow-top-navigation')
    }
    // and the page writes the snippet only inside a frame with an opaque origin
    const page = readFileSync(resolve('public/embed-frame.html'), 'utf8')
    expect(page).toMatch(/if \(self\.origin !== 'null' \|\| self === top\) return/)
    // the editor frames embeds the user previews, and nothing else of other sites
    const policy = headersForPath(rules, '/editor.html')['Content-Security-Policy']!
    expect(policy).toContain("frame-src 'self' blob: https:;")
    expect(headersForPath(rules, '/editor.html')['Cross-Origin-Embedder-Policy']).toBe(
      'require-corp',
    )
  })
  it('permits explicit loopback AI endpoints without allowing arbitrary insecure HTTP', () => {
    const policy = headersForPath(rules, '/')['Content-Security-Policy']
    expect(policy).toContain("connect-src 'self' blob: https:")
    expect(policy).toContain('http://localhost:*')
    expect(policy).toContain('http://127.0.0.1:*')
    expect(policy).not.toContain(' https: http:;')
  })
})

describe('header rules', () => {
  it('a rule detaches what other matching rules set, as Cloudflare Pages does', () => {
    const rules = parseStaticHeaders(
      [
        '/*',
        "  Content-Security-Policy: default-src 'self'",
        '  Cross-Origin-Embedder-Policy: require-corp',
        '  X-Content-Type-Options: nosniff',
        '/styles/*',
        '  ! Content-Security-Policy',
        '  ! Cross-Origin-Embedder-Policy',
        "  Content-Security-Policy: default-src 'none'",
      ].join('\n'),
    )
    expect(headersForPath(rules, '/styles/zh/woodcut')).toEqual({
      'Content-Security-Policy': "default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
    })
    expect(headersForPath(rules, '/about')['Cross-Origin-Embedder-Policy']).toBe('require-corp')
  })
})

describe('production preview', () => {
  it('answers a missing build file with 404, not the single-page fallback', () => {
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-preview-'))
    try {
      mkdirSync(join(root, 'assets'))
      writeFileSync(join(root, 'assets', 'present-NEW.js'), '')
      expect(missingFile(root, '/assets/present-NEW.js')).toBe(false)
      expect(missingFile(root, '/assets/bundle-CpjF6uVA.js')).toBe(true)
      expect(missingFile(root, '/assets/app%20x.css')).toBe(true)
      // pages and clean URLs keep the host's own handling
      expect(missingFile(root, '/')).toBe(false)
      expect(missingFile(root, '/about')).toBe(false)
      expect(missingFile(root, '/gone.html')).toBe(false)
      // nothing outside the served folder is looked at
      expect(missingFile(root, '/../outside.js')).toBe(false)
      expect(missingFile(root, '/%E0%A4%A.js')).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('the preview reads _headers again after a rebuild', () => {
  it('serves the new headers once the file changes, without a restart', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-headers-'))
    try {
      const path = join(dir, '_headers')
      writeFileSync(path, '/web-present*\n  Content-Security-Policy: old\n')
      utimesSync(path, 1, 1)
      const rules = staticHeadersFile(path)
      expect(headersForPath(rules(), '/web-present.html')['Content-Security-Policy']).toBe('old')
      writeFileSync(path, '/web-present*\n  Content-Security-Policy: new\n')
      utimesSync(path, 2, 2)
      expect(headersForPath(rules(), '/web-present.html')['Content-Security-Policy']).toBe('new')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('has no rules while _headers is missing and reads it again once it is back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-headers-'))
    try {
      const path = join(dir, '_headers')
      const rules = staticHeadersFile(path)
      expect(rules()).toEqual([])
      writeFileSync(path, '/*\n  X-A: b\n')
      expect(headersForPath(rules(), '/a')['X-A']).toBe('b')
      rmSync(path)
      expect(rules()).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
