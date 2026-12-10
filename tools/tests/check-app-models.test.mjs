// SPDX-License-Identifier: Apache-2.0
// docs/RELEASE.md, Desktop release: the site answers every model URL an app build carries.
import assert from 'node:assert/strict'
import test from 'node:test'
import { missingModels } from '../check-app-models.mjs'

test('the release check finds every model piece the site does not answer at its size', async () => {
  const list = {
    'c.onnx': [
      { url: 'models/aa/c.0.onnx', size: 3, sha256: '' },
      { url: 'models/aa/c.1.onnx', size: 2, sha256: '' },
    ],
  }
  const site = { 'https://x/models/aa/c.0.onnx': 3, 'https://x/models/aa/c.1.onnx': 2 }
  const fetcher = async (url) =>
    site[url] === undefined
      ? new Response(null, { status: 404 })
      : new Response(null, { headers: { 'content-length': String(site[url]) } })
  assert.deepEqual(await missingModels(list, 'https://x/', fetcher), [])
  delete site['https://x/models/aa/c.1.onnx']
  site['https://x/models/aa/c.0.onnx'] = 4
  const problems = await missingModels(list, 'https://x/', fetcher)
  assert.equal(problems.length, 2)
  assert.match(problems[1], /c\.1\.onnx answers 404/)
})
