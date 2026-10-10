// SPDX-License-Identifier: Apache-2.0
// Schedule the installed production minifier without replacing its behavior.
export function boundAsyncHook(hook, limit = 1) {
  if (!Number.isInteger(limit) || limit < 1)
    throw new Error('Concurrency must be a positive integer.')
  let active = 0
  const queue = []
  return async function (...args) {
    if (active >= limit) await new Promise((resolve) => queue.push(resolve))
    else active++
    try {
      return await hook.apply(this, args)
    } finally {
      const next = queue.shift()
      if (next) next()
      else active--
    }
  }
}

export function memoryScheduling({ limit = 1, report = () => {} } = {}) {
  return {
    name: 'gladoffice-low-memory-scheduling',
    apply: 'build',
    configResolved(config) {
      if (config.build.watch) throw new Error('Low-memory builds do not support watch mode.')
      if (config.build.sourcemap)
        throw new Error('Low-memory build cannot discard requested final source maps.')
      if (config.build.minify !== 'esbuild')
        throw new Error('Low-memory build requires the production esbuild minifier.')
      const candidates = config.plugins.filter(
        (plugin) => plugin.name === 'vite:esbuild-transpile' && plugin.renderChunk,
      )
      if (candidates.length !== 1)
        throw new Error('Expected exactly one installed Vite esbuild render hook.')
      const plugin = candidates[0]
      const original = plugin.renderChunk
      const hook = typeof original === 'function' ? original : original.handler
      let started = 0
      let finished = 0
      const bounded = boundAsyncHook(async function (...args) {
        started++
        if (started === 1 || started % 500 === 0)
          report('minifyStart', { started, finished, file: args[1]?.fileName })
        const result = await hook.apply(this, args)
        finished++
        if (finished % 500 === 0) report('minifyEnd', { started, finished })
        return result
      }, limit)
      plugin.renderChunk =
        typeof original === 'function' ? bounded : { ...original, handler: bounded }
      report('minifierConfigured', {
        limit,
        minify: config.build.minify,
        sourcemap: config.build.sourcemap,
        esbuildSourcemap: config.esbuild?.sourcemap,
        commonjsSourceMap: config.build.commonjsOptions?.sourceMap,
        reportCompressedSize: config.build.reportCompressedSize,
      })
    },
  }
}
