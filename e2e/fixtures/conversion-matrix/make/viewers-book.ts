// SPDX-License-Identifier: Apache-2.0
// The e-book tests' sample book written as AZW3 by our own KF8 writer:
//   bun make/viewers-book.ts viewers/book.azw3
import { writeFileSync } from 'node:fs'
import { writeKf8 } from '../../../../packages/ebook/src/kf8-write'
import { sampleBook } from '../../../../packages/ebook/tests/fixtures'

writeFileSync(process.argv[2]!, writeKf8(sampleBook(), new Date('2026-11-11T00:00:00Z')))
