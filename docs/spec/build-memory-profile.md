<!-- SPDX-License-Identifier: Apache-2.0 -->

# Explicit low-memory web build profile

The static production build keeps all six lazy editors, every locale, template,
font, OCR and WASM asset, minification, security boundaries, notices, preload and
service-worker generation, and the existing 150 KiB initial-JavaScript Brotli gate.
A resource profile changes build scheduling and intermediate representation only.
The normal default build remains unchanged.

## Invocation and environment

`GLADOFFICE_BUILD_LOW_MEMORY=1 GLADOFFICE_BUILD_HEAP_MB=4608 bun run build:web` selects the
profile. The profile defaults to 4,608 MiB old-space when no heap override is given;
the normal build keeps its existing 8,192 MiB default. A heap limit is not a total
RAM limit: buffers, native tools, browsers and other processes require headroom.
Schedule this build while other worker tests, typechecks, browser jobs and builds
are stopped on constrained machines. The successful cloud diagnostic used explicit
coordinator pause acknowledgements; per-exec PID visibility alone was insufficient.

The flag accepts only unset, `0` and `1`. Development and preview configuration do
not activate this build-only profile. The normal heap validation remains enforced.
The standard build command and generated `dist/` path stay the same. A build must
finish successfully before its distribution is served or accepted.

## Mechanism and safety limits

- Limit Rollup file operations to two and the unchanged Vite esbuild render hook to
  one. Preserve hook receiver, arguments, metadata, results and errors.
- Disable unused intermediate esbuild/CommonJS source maps and Vite's duplicate
  terminal-only concurrent gzip measurements. The existing sequential GladOffice
  Brotli/gzip measurements and all final checks remain active.
- Use JSON.parse modules without named JSON exports, as verified against the
  application graph. Unsupported static named/namespace JSON imports must fail.
- Route supported Fluent icon imports to the vendor's public atomic SVG exports;
  retain unsupported imports unchanged. Do not use preview icon formats.
- For only the known dynamically imported template JSON files, retain tiny marker
  data during graph construction. Restore exact compact JSON before the unchanged
  minifier and content hashing. Preserve source module IDs, one dynamic chunk per
  template, module caching/identity, same-origin URLs and offline asset graphs.
- Fail closed for requested final source maps, unsupported minification/watch
  modes, missing/ambiguous minifier hooks, static/unexpected template importers,
  changed template source, merged template chunks or unrestored markers.
- No dependency/lockfile, protected UI, engine, template or artboard-source changes.

## Acceptance criteria

Test names are the acceptance criteria:

- `normal build settings and configuration remain unchanged`
- `explicit low-memory builds use the supported profile and preserve heap overrides`
- `the portable launcher forwards the selected heap and original CLI arguments`
- `invalid flags and heap limits fail before starting the build`
- `development and preview never enable the production resource profile`
- `every original production plugin, input, target and security budget remains active`
- `source-map, minifier and watch incompatibilities fail explicitly`
- `unsupported static JSON imports fail instead of changing namespace semantics`
- Existing bounded-hook tests, all 233 Fluent icon equivalence checks, all 3,369
  template restoration checks and minified Vite fixture byte/provenance equality
  continue passing against the supported helpers.

After integration, coordinate one quiet build of the latest integrated source
through `bun run build:web`, followed by `node tools/check-web-build.mjs` and the
required production-browser acceptance. The frozen diagnostic at source `59436b8`
passed build/artifact checks and had 7,648 byte-identical common output files versus
its earlier overlay, but that evidence does not validate later source/config edits.
