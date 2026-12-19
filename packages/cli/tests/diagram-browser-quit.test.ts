// SPDX-License-Identifier: Apache-2.0
// A local browser that dies under the CLI (GitHub's runner reset the pipe after about 60 s):
// the command reports it, it does not crash on the pipe's ECONNRESET.
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DiagramBrowser } from '../src/formats/diagrams'
import { tempDir } from './helpers'

describe('a browser that quits', () => {
  // a shell script stands in for the browser: it reads none of its pipe and exits
  it.skipIf(process.platform === 'win32')(
    'a browser that quits with calls unread rejects the launch, and nothing throws',
    async () => {
      const fake = join(tempDir(), 'browser')
      writeFileSync(fake, '#!/bin/sh\nsleep 0.3\n')
      chmodSync(fake, 0o755)
      await expect(DiagramBrowser.launch(fake)).rejects.toThrow('the browser quit')
    },
  )
})
