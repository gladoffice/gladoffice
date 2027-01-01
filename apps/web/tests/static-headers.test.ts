// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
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
  it("lets the app's own pages use the microphone and the camera, and nothing the location", () => {
    // Record in the Audio editor and on a video's Voice lane ask for the microphone
    // (docs/spec/audio.md, docs/spec/video.md, 3), a recorded talk's picture for the camera
    // (docs/spec/editors/design-slide-tools.md); the editor frames are the same origin
    for (const path of ['/', '/index.html', '/editor.html']) {
      const policy = headersForPath(rules, path)['Permissions-Policy']
      expect(policy).toContain('microphone=(self)')
      expect(policy).toContain('camera=(self)')
      expect(policy).toContain('geolocation=()')
      expect(policy).toContain('payment=()')
    }
    // the shell lets its editor frames ask for it
    const panel = readFileSync(resolve('src/components/EditorPanel.svelte'), 'utf8')
    // `allow` is a string, or an expression of one per kind (Slides adds window-management for
    // the presenter view): every one names the microphone
    const allow = /<iframe[^>]*?\sallow=(\{[^}]*\}|"[^"]*")/s.exec(panel)?.[1] ?? ''
    // the plain string, or each branch of a conditional (not the kind it compares with)
    const lists = [...allow.matchAll(/(?:^|[?:]\s*)(?:'([^']*)'|"([^"]*)")/g)].map(
      (m) => (m[1] ?? m[2])!,
    )
    expect(lists.length).toBeGreaterThan(0)
    for (const list of lists) expect(list).toMatch(/\bmicrophone\b/)
    // Slides records a talk, a video (kind design) the screen with the camera; an editor on our
    // own origin has the camera unless it is refused
    expect(allow.match(/tab\.kind === '\w+'/g)).toEqual([
      "tab.kind === 'slides'",
      "tab.kind === 'design'",
    ])
    expect(lists.map((list) => /\bcamera( 'none')?;/.exec(list)?.[0])).toEqual([
      'camera;',
      'camera;',
      "camera 'none';",
    ])
  })
  it('enforces Trusted Types with the named policies on every page', () => {
    // docs/spec/architecture.md, Trusted Types: a new name is a policy to review there
    for (const path of [
      '/',
      '/index.html',
      '/editor.html',
      '/about',
      '/convert/writer.ab/runner.html',
    ]) {
      const headers = headersForPath(rules, path)
      expect(headers['Content-Security-Policy'], path).toContain(
        "require-trusted-types-for 'script'; trusted-types svelte-html svelte-trusted-html dompurify ProseMirrorClipboard default tiptap univer-ui univer-docs-ui univer-sheets-ui modern-screenshot html2canvas",
      )
      expect(headers['Content-Security-Policy-Report-Only'], path).toBeUndefined()
    }
  })
  it('each page entry installs the default Trusted Types policy before anything else runs', () => {
    // a worker started by an earlier import would meet no default policy (architecture.md,
    // Trusted Types step 4)
    // and a worker that starts workers of its own (the PDF office converter: OCR, raster; the
    // video ones: Mediabunny's, for a clip with transparency)
    for (const entry of [
      'src/main.ts',
      'src/editor-runtime.ts',
      '../pdf/src/engine/convert/office.worker.ts',
      '../../packages/artboard/src/export/video/video.worker.ts',
      '../../packages/artboard/src/video/watch.worker.ts',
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
  it('the office converter frames connect only to their own origin', () => {
    // an exploited LibreOffice importer reaches no other host (docs/spec/architecture.md,
    // The converter): the site's policy and this one both apply
    for (const path of [
      '/convert/writer.0123456789ab/runner.html',
      '/convert/calc.ab/soffice.js',
    ]) {
      const policies = headersForPath(rules, path)['Content-Security-Policy']!.split(', ')
      expect(policies).toHaveLength(2)
      expect(policies[0]).toContain("script-src 'self' 'wasm-unsafe-eval'")
      expect(policies[1]).toBe("connect-src 'self'")
    }
    expect(headersForPath(rules, '/')['Content-Security-Policy']).not.toContain(', ')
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
  it('the desktop and mobile apps may fetch the models they do not carry', () => {
    // docs/spec/desktop.md, What the app carries: the app page is cross-origin isolated
    const headers = headersForPath(rules, '/models/0123456789abcdef/ddcolor-tiny_fp16.0.onnx')
    expect(headers['Access-Control-Allow-Origin']).toBe('*')
    expect(headers['Cross-Origin-Resource-Policy']).toBe('cross-origin')
    expect(headers['Cache-Control']).toBe('public, max-age=31536000, immutable')
  })
  it('revalidates the worker and serves attribution as readable plain text', () => {
    expect(headersForPath(rules, '/sw.js')['Cache-Control']).toBe('no-cache')
    expect(headersForPath(rules, '/licenses/NOTICE.md')['Content-Type']).toBe(
      'text/plain; charset=utf-8',
    )
  })
  it('the app serves no frame of outside content: those are on the content origin', () => {
    // docs/spec/architecture.md, Outside content (config/usercontent.ts)
    for (const page of ['web-present.html', 'embed-frame.html'])
      expect(existsSync(resolve('public', page)), page).toBe(false)
    // HTML to Word too (owner decision, 2026-12-16): the content origin's html2docx page
    expect(existsSync(resolve('html2docx.html'))).toBe(false)
    expect(readFileSync(resolve('public/_headers'), 'utf8')).not.toMatch(/web-present|embed-frame/)
    // the editor frames embeds the user previews, and nothing else of other sites
    const policy = headersForPath(rules, '/editor.html')['Content-Security-Policy']!
    expect(policy).toContain("frame-src 'self' blob: https:;")
    expect(headersForPath(rules, '/editor.html')['Cross-Origin-Embedder-Policy']).toBe(
      'require-corp',
    )
  })
  it('no path gets the same header value from two rules', () => {
    // the host joins a header two matching rules set: a repeated value is a rule that should
    // have detached it
    const paths = readFileSync(resolve('public/_headers'), 'utf8').match(/^\/\S*/gm)!
    for (const path of paths.map((pattern) => pattern.replaceAll('*', 'x')))
      for (const [name, value] of Object.entries(headersForPath(rules, path))) {
        const parts = value.split(', ')
        expect(new Set(parts).size, `${path} ${name}: ${value}`).toBe(parts.length)
      }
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
    expect(headersForPath(rules, '/styles/woodcut')).toEqual({
      'Content-Security-Policy': "default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
    })
    expect(headersForPath(rules, '/about')['Cross-Origin-Embedder-Policy']).toBe('require-corp')
  })
  it('a header two matching rules set is joined with a comma, as Cloudflare does', () => {
    const rules = parseStaticHeaders(
      [
        '/*',
        "  Content-Security-Policy: default-src 'self'",
        '/convert/*',
        "  Content-Security-Policy: connect-src 'self'",
      ].join('\n'),
    )
    expect(headersForPath(rules, '/convert/x')['Content-Security-Policy']).toBe(
      "default-src 'self', connect-src 'self'",
    )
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
