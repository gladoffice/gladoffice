// SPDX-License-Identifier: Apache-2.0
// The workspace's sources import siblings without the extension, as the bundler allows and Node
// does not. Import this first; what reaches those sources is then loaded with `import()`.
import { registerHooks } from 'node:module'

registerHooks({
  resolve: (spec, context, next) =>
    context.parentURL?.endsWith('.ts') && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec)
      ? next(`${spec}.ts`, context)
      : next(spec, context),
})
