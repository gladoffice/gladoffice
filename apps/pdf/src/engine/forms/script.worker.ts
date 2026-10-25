// SPDX-License-Identifier: Apache-2.0
/** Dedicated worker for form scripts: QuickJS only, no document access, no network use. */
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import wasmUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { evaluateFormScript, type FormScriptRequest } from './sandbox';

const host = globalThis as unknown as {
  onmessage: (event: MessageEvent<{ id: number; req: FormScriptRequest }>) => void;
  postMessage(value: unknown): void;
};
const load = () =>
  newQuickJSWASMModuleFromVariant(newVariant(releaseSync, { wasmLocation: wasmUrl }));
let module = load();

host.onmessage = async ({ data }) => {
  try {
    const result = evaluateFormScript(await module, data.req);
    // A runtime that ran out of memory was abandoned; start from a clean instance.
    if (result.fatal) module = load();
    host.postMessage({ id: data.id, result });
  } catch (error) {
    host.postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
