import { describe, expect, it } from 'vitest'
import config from '../vite.config'

/** the npm bundle must leave React to the host app: a bundled CommonJS react-dom/server
 * calls require('react') and breaks plain-ESM consumers */
describe('library build', () => {
  const external = config.build?.rollupOptions?.external
  const isExternal = (id: string) =>
    typeof external === 'function'
      ? !!external(id, undefined, false)
      : (Array.isArray(external) ? external : [external]).some((e) =>
          e instanceof RegExp ? e.test(id) : e === id,
        )

  it('keeps every react entry point external', () => {
    for (const id of [
      'react',
      'react/jsx-runtime',
      'react-dom',
      'react-dom/client',
      'react-dom/server',
    ])
      expect(isExternal(id), id).toBe(true)
  })
  it('bundles its own dependencies', () => {
    expect(isExternal('zustand')).toBe(false)
    expect(isExternal('react-colorful')).toBe(false)
  })
})
