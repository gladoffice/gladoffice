// SPDX-License-Identifier: Apache-2.0
// The .pptx save worker (docs/spec/pptx-mapping.md, Saving onto the original).
import { saveHost } from './pptxSaveHost'
import type { ToSaver } from '@gladoffice/artboard/pptx-saver'

const scope = self as unknown as Worker
const handle = saveHost((message, transfer = []) => scope.postMessage(message, transfer))
scope.addEventListener('message', (event: MessageEvent<ToSaver>) => handle(event.data))
