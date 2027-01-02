// SPDX-License-Identifier: Apache-2.0
// zod compiles its object parsers with `new Function` unless told not to, and probes for
// it first; the CSP has no 'unsafe-eval', so the probe is a reported violation (a browser
// issue in every page that loads zod). The shell, the editor frame and each worker that
// loads zod import this before anything else (docs/spec/architecture.md, Build and hosting).
// It sets zod's shared configuration, which every copy of zod in the page or the worker reads
// (`globalThis.__zod_globalConfig`, what `z.config()` writes), without bringing zod into the
// first download.
const shared = globalThis as { __zod_globalConfig?: { jitless?: boolean } }
shared.__zod_globalConfig ??= {}
shared.__zod_globalConfig.jitless = true

export {}
