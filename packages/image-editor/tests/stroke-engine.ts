// SPDX-License-Identifier: Apache-2.0
// The stroke engine loads after the editor's first open, while it is idle (docs/spec/
// image-editor.md, Brush engine › Loading); the editor tests paint as a person does once it
// has, so it is loaded before each file. A press made before it arrives is tested on its own
// (tests/pressed-stroke.test.ts, tests/brush-begin.test.ts).
import { beforeAll } from 'vitest'
import { loadStrokeEngine } from '../src/editor/pressed-stroke'

beforeAll(() => loadStrokeEngine())
