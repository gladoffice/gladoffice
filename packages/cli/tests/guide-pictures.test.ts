// SPDX-License-Identifier: Apache-2.0
// The guides with and without the image library (docs/spec/ai.md, Outside agents, Without
// the image library): the npm package and a sparse checkout have none, so nothing may
// point at it; a checkout with it keeps naming `design pictures` (picture_search over MCP).
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { designGuideText } from '../src/formats/design'
import { imageGuideText } from '../src/formats/image'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { tempDir } from './helpers'

describe('image library in the guides', () => {
  it('the design and image guides name the image library only where there is one', async () => {
    // with the library: the design guide's src line names its command, the image guide its op
    const design = designGuideText(undefined, true)
    expect(design).toContain(
      'a local image file path or a picture id from `gladoffice design pictures`',
    )
    const picture = imageGuideText('picture', true)
    expect(picture).toContain('insertPicture')
    expect(picture).toContain('picture_search')

    // without it: a local file only; insertPicture takes a picture file's path alone
    const bare = designGuideText(undefined, false)
    expect(bare).toContain('also takes a local image file path: the file is embedded')
    expect(bare).not.toContain('design pictures')
    const bareImage = imageGuideText('picture', false)
    expect(bareImage).toContain('insertPicture')
    expect(bareImage).toContain('a picture file (its path) as a new layer')
    expect(bareImage).not.toContain('picture_search')
    expect(bareImage).not.toContain('library picture')

    // the MCP server without the library names neither the tool nor the command
    const ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    try {
      const server = await createMcpServer(ctx, {
        registry: defaultRegistry(),
        libraries: { templates: true, music: true, pictures: false },
      })
      const [a, b] = InMemoryTransport.createLinkedPair()
      await server.connect(a)
      const client = new Client({ name: 'test', version: '0' })
      await client.connect(b)
      const instructions = client.getInstructions() ?? ''
      expect(instructions).toContain('This installation has no picture library')
      expect(instructions).not.toContain('design_pictures')
      expect((await client.listTools()).tools.map((t) => t.name)).not.toContain('design_pictures')
      await client.close()
    } finally {
      disposeContext(ctx)
    }
  })
})
