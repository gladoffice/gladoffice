// SPDX-License-Identifier: Apache-2.0
/** The package validator: catalogue, fragments, keywords, stimuli records, taxonomy. Exit 1 on any error. */
import { ROOT } from './lib/data'
import { validateDesign } from './lib/validate-design'

const issues = validateDesign(ROOT)
for (const i of issues)
  console.log(`${i.level === 'error' ? 'ERROR' : 'warn '} ${i.where}: ${i.message}`)
const errors = issues.filter((i) => i.level === 'error').length
console.log(`${errors} errors, ${issues.length - errors} warnings`)
process.exit(errors ? 1 : 0)
