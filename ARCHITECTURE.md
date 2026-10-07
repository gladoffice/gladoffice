<!-- SPDX-License-Identifier: Apache-2.0 -->
# GladOffice web architecture and ownership

Status: initial integration contract, 2026-10-07. The full user specification is in the adjacent gladoffice-coordination/USER-SPEC.md. Changes to contracts must be coordinated before consumers diverge.

## Browser boundary

New Apache-2.0 package `@gladoffice/platform` is the only browser persistence and operating-system boundary. No Electron, node filesystem, native process, remote application server, analytics or account dependency belongs in the web graph. Existing engines remain Apache-2.0, and changed upstream files receive a prominent `Modified by GladOffice` notice and Apache SPDX. Preserve all legal notices and license texts; never overwrite third-party copyrights to satisfy branding checks. New code gets Apache-2.0 SPDX (JSON metadata through SPDX-bearing license field and documented exceptions for formats without comments).

Canonical public types, implemented by platform owner:
- `EditorKind = 'docs'|'sheets'|'slides'|'pdf'|'markdown'|'html'`.
- `OfficeFile = { id: string; name: string; bytes: Uint8Array; mimeType: string; lastModified: number }`. IDs are opaque browser-local references, never OS paths.
- `platform.files.open(options?: { accept?: string[]; multiple?: boolean }): Promise<OfficeFile[]>`
- `platform.files.fromFile(file: File): Promise<OfficeFile>`
- `platform.files.save(file: OfficeFile, options?: { saveAs?: boolean }): Promise<OfficeFile>`: reuse available FileSystemHandle; fallback download explicitly reported, never pretend persisted in place.
- `platform.files.get(id: string): Promise<OfficeFile | undefined>`; `platform.files.recent(): Promise<OfficeFile[]>`; `platform.files.remove(id: string): Promise<void>`.
- `platform.settings.get<T>(key: string, fallback: T): Promise<T>` / `set<T>(key: string, value: T): Promise<void>`.
- `platform.autosave.put(file: OfficeFile): Promise<void>` / `get(id: string): Promise<OfficeFile | undefined>`.
- `platform.clipboard.readText/writeText`; browser permission failures remain visible.
- `platform.dialogs.confirm(message: string): Promise<boolean>` and `alert(message: string): Promise<void>`.
Export `platform` singleton and types from package root. IndexedDB is baseline, optional OPFS optimization; storage failures/quota are user-visible. Persist original bytes for clean byte-identical OOXML export.

## Editor and shell contract

New Vite application `apps/web`, root `npm run build` produces root `dist/`. Shell home appears immediately and never imports editor/WASM engines eagerly. Tabs/routes are browser state; editor mounts remain alive or serialize state before switching. Hash routes are allowed for generic static hosts.

Each editor owner provides `apps/<kind>/src/web/index.ts`, exporting `mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle>`.
Shared types exported by platform:
- `EditorContext = { file?: OfficeFile; platform: typeof platform; onDirty(dirty: boolean): void; onTitle(title: string): void }`.
- `EditorHandle = { save(): Promise<OfficeFile>; dispose(): void; focus?(): void }`.
No blank stub is acceptable as finished editor. Prefer upstream renderer/engine reuse via explicit browser adapters over rewritten toy editors. Upstream DesktopApi bridges may be temporarily adapted within editor-owned web files; every invoked capability must be implemented or explicitly unsupported, not a catch-all success proxy. New documents use real valid formats. Drop/open routing maps docx/xlsx/pptx/pdf/md/html to respective editors. Save-As/download, errors, recovery, repeated-open, tabclose and offline flows must be tested.

Shell dynamic imports all six entries. Idle/intent prefetch starts after first paint; WASM compile runs only in dedicated workers. Initial Brotli JS budget 150 KB, Lighthouse desktop >=95. Versioned service worker precache shell; cache editor chunks/fonts/WASM after load; no API keys in service worker caches. Do not deploy.

## WASM and AI boundaries

WASM owner adds `packages/xlsx-wasm` and browser worker wrappers using wasm-bindgen, preserving native engine semantics. Coordinate request/response API with sheets owner before integration. Audit other native dependencies; record decisions and truthful measured profile comparisons in PERF.md. Do not claim binaries built if toolchain unavailable. JS fallbacks cannot satisfy required native-to-WASM by themselves.

AI owner adds `packages/ai-web` explicit BYOK direct provider adapters and browser-friendly settings UI. No server proxy, login/credits/tracking, no default network requests without user action. Keys remain browser-local with clear storage choice; never add real keys to source/logs/backup. Report provider CORS limitations faithfully.

## Branch and file ownership

Each worker has an isolated Git worktree beneath `gladoffice-worktrees/`, its own branch, and commits changes. Root alone merges to main, owns root manifests/lockfile, registry-wide namespace rebrand, LICENSE/NOTICE/UPSTREAM and integration contract. Workers do not edit another owner's paths or root lockfile. Request dependency additions via messages.
1. Shell/build worker: `apps/web`, web build helpers, web e2e config/tests, service worker/static headers, CI web graph checks. Root handles shared root package scripts upon integration.
2. Platform worker: `packages/platform`, shared platform unit/browser tests, Electron call inventory. Coordinate editor-owned bridge implementation, do not edit six apps independently.
3. WASM worker: `packages/xlsx-wasm`, `apps/sheets/native/xlsx-engine`, native/WASM audit scripts, PERF.md. Sheets worker owns renderer, not native directory.
4. Docs/Markdown/HTML worker: `apps/docs`, `apps/markdown`, `apps/html` and narrowly necessary `packages/docx-engine`, `html2docx` browser changes.
5. Sheets/Slides worker: `apps/sheets` excluding native, `apps/slides`, narrowly necessary `packages/xlsx-gateway`, `pptx-engine`, `pptx-ops`, `pptx-render`, `font-metrics` browser changes.
6. PDF/AI worker: `apps/pdf`, `packages/ai-web`, AI security/network audit and tests. Coordinate existing shared AI package changes with root.

Root performs final cross-package branding pass only after workers commit, preserving legal attribution. Package namespace will become @gladoffice; workers use @gladoffice for new packages, upstream imports may remain until root mechanical integration.

## Verification and backups

Preserve upstream tests, run all applicable unit/type/lint checks and browser roundtrips in Chromium/Firefox/WebKit. Record real passes/failures/not-run distinctly. Byte-preserving means unchanged OOXML originals preserved exactly; edited files require semantic preservation and upstream roundtrip gates. No tests weakened to manufacture pass.

Every ~30 minutes and milestones: root creates recoverable snapshot (all Git refs bundle plus tracked/untracked source and dirty patches, excluding dependencies/build caches/secrets), verifies hash/archive restore, uploads Library, reports filename/progress. Prevent concurrent snapshot writers. Each worker commits coherent checkpoints but backups also include unfinished changes. Runtime model/fast receipts unavailable: record requested astra/xhigh/none, not unverifiable claims.
