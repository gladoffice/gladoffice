// SPDX-License-Identifier: Apache-2.0
// Retain template provenance/laziness while deferring immutable data to rendering.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const digest = (value) => createHash('sha256').update(value).digest('hex')

function jsonParseArgument(ast, marker) {
  const matches = []
  const pending = [ast]
  while (pending.length) {
    const node = pending.pop()
    if (!node || typeof node !== 'object') continue
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'MemberExpression' &&
      !node.callee.computed &&
      node.callee.object?.type === 'Identifier' &&
      node.callee.object.name === 'JSON' &&
      node.callee.property?.name === 'parse' &&
      node.arguments?.length === 1 &&
      node.arguments[0].type === 'Literal' &&
      node.arguments[0].value === JSON.stringify(marker)
    )
      matches.push(node.arguments[0])
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value)
      else if (value && typeof value === 'object') pending.push(value)
    }
  }
  if (matches.length !== 1) throw new Error('Expected exactly one deferred JSON.parse marker.')
  return matches[0]
}

export function deferredTemplateJson({ templatesDirectory, allowedImporter, report = () => {} }) {
  const directory = resolve(templatesDirectory).replaceAll('\\', '/')
  const importer = resolve(allowedImporter).replaceAll('\\', '/')
  const records = new Map()
  const restored = new Set()
  let sourceCharacters = 0
  return {
    name: 'gladoffice-deferred-template-json',
    apply: 'build',
    enforce: 'pre',
    configResolved(config) {
      if (
        config.json.stringify !== true ||
        config.json.namedExports !== false ||
        config.build.sourcemap
      )
        throw new Error(
          'Deferred JSON requires stringify=true, namedExports=false and disabled final source maps.',
        )
    },
    load(id) {
      if (!id.endsWith('.json') || dirname(id).replaceAll('\\', '/') !== directory) return null
      const source = readFileSync(id, 'utf8')
      JSON.parse(source)
      const marker = `GLADOFFICE_DEFERRED_TEMPLATE_${digest(id)}`
      records.set(id, { marker, hash: digest(source) })
      sourceCharacters += source.length
      return JSON.stringify(marker)
    },
    buildEnd(error) {
      if (error) return
      for (const id of records.keys()) {
        const info = this.getModuleInfo(id)
        if (
          !info ||
          info.importers.length ||
          info.dynamicImporters.length !== 1 ||
          info.dynamicImporters[0].replaceAll('\\', '/') !== importer
        )
          this.error(`Deferred template must have only the expected dynamic importer: ${id}`)
      }
      report('templatesDeferred', { modules: records.size, sourceCharacters })
    },
    renderChunk(code, chunk) {
      const templateIds = Object.keys(chunk.modules).filter((id) => records.has(id))
      if (!templateIds.length) return null
      if (
        templateIds.length !== 1 ||
        Object.keys(chunk.modules).length !== 1 ||
        !chunk.isDynamicEntry ||
        chunk.facadeModuleId !== templateIds[0]
      )
        this.error('Deferred template requires an unchanged single-module dynamic chunk.')
      const id = templateIds[0]
      const record = records.get(id)
      const source = readFileSync(id, 'utf8')
      if (digest(source) !== record.hash) this.error(`Template changed during build: ${id}`)
      const argument = jsonParseArgument(this.parse(code), record.marker)
      const restoredCode =
        code.slice(0, argument.start) +
        JSON.stringify(JSON.stringify(JSON.parse(source))) +
        code.slice(argument.end)
      if (restored.has(id)) this.error(`Template was rendered more than once: ${id}`)
      restored.add(id)
      return { code: restoredCode, map: null }
    },
    generateBundle() {
      if (restored.size !== records.size) this.error('Some deferred templates were not restored.')
      report('templatesRestored', { modules: restored.size })
    },
  }
}
