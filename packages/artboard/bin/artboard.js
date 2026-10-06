#!/usr/bin/env node
import { main } from '../src/installer.js'

main(process.argv.slice(2)).catch((error) => {
  console.error(`artboard: ${error.message}`)
  if (error.code?.startsWith('ERR_PARSE_ARGS')) console.error('Run artboard --help for usage.')
  process.exitCode = 1
})
