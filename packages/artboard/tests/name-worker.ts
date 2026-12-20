// SPDX-License-Identifier: Apache-2.0
// Each test file runs in a worker process of its own (vitest's forks pool); its name in
// `ps` says which file, so a worker that never finishes can be named (tools/ci/test-shard.mjs).
import { expect } from 'vitest'

process.title = `vitest ${expect.getState().testPath ?? ''}`
