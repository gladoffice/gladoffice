// SPDX-License-Identifier: Apache-2.0
// The third-party licence list the CLI build writes (build.mjs, THIRD-PARTY-LICENSES.txt).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { thirdPartyLicenses } from '../build.mjs'

describe('third-party licences', () => {
  it('the licence list skips inputs esbuild disabled', () => {
    // metafile keys are relative to packages/cli; esbuild writes a module it did not bundle
    // (a browser-field `false` mapping) as `(disabled):<path>`
    const text = thirdPartyLicenses({
      inputs: {
        '../../node_modules/esbuild/lib/main.js': {},
        '(disabled):../../node_modules/mediabunny/dist/modules/src/node.js': {},
        'src/cli.ts': {},
      },
    })
    expect(text).toMatch(/^esbuild@/m)
    expect(text).not.toContain('mediabunny')
  })

  it('the licence list adds the reviewed texts a package does not ship', () => {
    // harfbuzzjs ships the JS wrapper's licence; its WebAssembly is HarfBuzz (Old MIT) and
    // Emscripten's libraries (tools/web-notices/provenance.json)
    const text = thirdPartyLicenses({
      inputs: {
        '../../node_modules/harfbuzzjs/package.json': {},
        '../../node_modules/franc-min/index.js': {},
      },
    })
    expect(text).toContain('The harfbuzzjs project authors')
    expect(text).toContain('HarfBuzz is licensed under the so-called "Old MIT" license')
    expect(text).toContain('Titus Wormer')
    expect(text).not.toMatch(/^License: MIT$/m)
  })

  it('the licence list carries the packages inside a prebuilt bundle', () => {
    // svgo's browser build carries css-tree, csso, css-select, css-what and sax, found as the
    // web build's notices find them (tools/web-notices/README.md, Bundles that carry other packages)
    const text = thirdPartyLicenses({
      inputs: { '../../node_modules/svgo/dist/svgo.browser.js': {} },
    })
    expect(text).toMatch(/^svgo@4\.1\.0 /m)
    for (const name of ['css-tree', 'csso', 'css-select', 'css-what', 'sax', 'boolbase'])
      expect(text).toMatch(new RegExp(`^${name}@\\S+ \\(.*\\) inside svgo@4\\.1\\.0$`, 'm'))
    // csso's own older css-tree is carried too, with its own copyright years
    expect(text).toMatch(/^css-tree@3\.2\.1 /m)
    expect(text).toMatch(/^css-tree@2\.2\.1 /m)
    // boolbase ships no licence file: its reviewed text
    expect(text).not.toMatch(/^License: /m)
  })

  it('the licence list carries the libraries inside the OCR WebAssembly core', () => {
    // dist/ocr/ holds tesseract.js-core's SIMD LSTM build: Tesseract with Leptonica and its
    // image libraries, built with Emscripten (NOTICE.md, Text recognition)
    const text = thirdPartyLicenses({
      inputs: { '../../node_modules/tesseract.js-core/tesseract-core-simd-lstm.js': {} },
    })
    expect(text).toMatch(/^tesseract\.js-core@7\.0\.0 /m)
    for (const notice of [
      'Copyright (C) 2001-2020 Leptonica',
      'the Independent JPEG Group',
      'PNG Reference Library License',
      'Jean-loup Gailly and Mark Adler',
      'Sam Leffler',
      'Copyright (c) 2010, Google Inc.',
      'Eric S. Raymond',
      'OpenLibm',
      'Emscripten authors',
    ])
      expect(text).toContain(notice)
  })

  it('the licence list carries both IronCalc licence texts the spreadsheet WebAssembly needs', () => {
    // gladoffice_xlsx_wasm_bg.wasm ships with every package and holds the modified IronCalc
    // crates; NOTICE.md (Spreadsheet formula engine) points to their full licences
    const text = thirdPartyLicenses({ inputs: { 'src/cli.ts': {} } })
    expect(text).toMatch(/^ironcalc@0\.7\.1 and ironcalc_base@0\.7\.1 \(MIT OR Apache-2\.0\)$/m)
    expect(text).toContain('Copyright (c) 2023 EqualTo GmbH, 2023 Nicolás Hatcher')
    expect(text).toContain('Permission is hereby granted, free of charge')
    expect(text).toContain('Apache License')
    expect(text).toContain('Version 2.0, January 2004')
  })

  it('the licence list carries every other Rust crate and the Rust standard library in the spreadsheet WebAssembly', () => {
    // the same locked wasm32 Cargo graph the web build's notices read (tools/gen-web-notices.mjs)
    const text = thirdPartyLicenses({ inputs: { 'src/cli.ts': {} } })
    expect(text).toMatch(/^Rust\/WASM: calamine@/m)
    expect(text).toMatch(/^Rust\/WASM: zip@/m)
    expect(text).toMatch(/^Rust standard library: rustc /m)
    // IronCalc is listed once, with its modification note; the wrapper crate is GladOffice's
    expect(text).not.toMatch(/^Rust\/WASM: ironcalc/m)
    expect(text).not.toMatch(/^Rust\/WASM: gladoffice-xlsx-wasm/m)
    expect(text).not.toMatch(/^Rust\/WASM: zopfli/m)
    // and the image tracer's (trace.wasm, svg apply's traceImage): the vendored curve tracer
    expect(text).toMatch(/^Rust\/WASM: vtracer@/m)
    expect(text).toMatch(/^Rust\/WASM: visioncortex@/m)
    expect(text).not.toMatch(/^Rust\/WASM: gladoffice-trace-wasm/m)
    // every crate comes with its licence text, never a heading alone
    const crates = text
      .split(`\n${'-'.repeat(72)}\n`)
      .filter((section) => /^\s*(?:Rust\/WASM: |Rust standard library: )/.test(section))
    expect(crates.length).toBeGreaterThan(10)
    for (const section of crates) expect(section, section.split('\n')[0]).toMatch(/^--- \S.* ---$/m)
  }, 60_000)

  it('the licence list carries the Rust crates inside resvg.wasm', () => {
    // index_bg.wasm (shipped as resvg.wasm) is resvg-js's Rust build; the crate licences are
    // a reviewed supplement (tools/web-notices/resvg-crates.mjs, NOTICE.md, resvg)
    const text = thirdPartyLicenses({
      inputs: { '../../node_modules/@resvg/resvg-wasm/index.mjs': {} },
    })
    expect(text).toMatch(/^@resvg\/resvg-wasm@2\.6\.2 /m)
    expect(text).toContain('9ca058462ac529120c8cc84ddcd6fef644cc5406')
    const section = (heading: RegExp) => {
      const found = text.split(`\n${'-'.repeat(72)}\n`).find((s) => heading.test(s.trim()))
      expect(found, String(heading)).toBeDefined()
      return found ?? ''
    }
    for (const [heading, notices] of [
      [
        /^usvg@0\.34\.1 \(MPL-2\.0\)\nSource: https:\/\/github\.com\/zimond\/resvg at 3495d87/,
        ['Mozilla Public License Version 2.0'],
      ],
      [/^rustybuzz@0\.7\.0 /, ['Permission is hereby granted']],
      [/^fontdb@0\.14\.1 /, ['Permission is hereby granted']],
      [/^ttf-parser@0\.18\.1 /, ['Apache License', 'Permission is hereby granted']],
      [
        /^tiny-skia@0\.10\.0 \(BSD-3-Clause\)/,
        ['Copyright (c) 2011 Google Inc.', 'Redistribution and use in source and binary forms'],
      ],
      // a Google-copyright source file under MIT inside Dropbox's BSD crate
      [
        /^brotli-decompressor@2\.5\.1 /,
        ['Dropbox, Inc.', 'Copyright 2013 Google Inc.', 'Permission is hereby granted'],
      ],
      // COPYING only names the licences; their texts come from the same repository
      [/^siphasher@0\.3\.11 /, ['Frank Denis', 'Apache License', 'Permission is hereby granted']],
      [
        /^Rust standard library: rustc d86d65bbc19b928387f68427fcc3a0da498d8a19 /,
        ['Apache License', 'Permission is hereby granted'],
      ],
    ] as const) {
      const body = section(heading)
      for (const notice of notices) expect(body, `${heading}: ${notice}`).toContain(notice)
    }
  })

  it('the resvg crate licences match the WebAssembly the CLI ships', () => {
    // a new @resvg/resvg-wasm build needs resvg-crates.mjs run again (tools/web-notices/README.md)
    const wasm = readFileSync(
      createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm'),
    )
    const provenance = readFileSync(
      fileURLToPath(new URL('../../../tools/web-notices/provenance.json', import.meta.url)),
      'utf8',
    )
    expect(provenance).toContain(createHash('sha256').update(wasm).digest('hex'))
  })
})
