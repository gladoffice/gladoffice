// SPDX-License-Identifier: Apache-2.0
// The engine worker without host tasks, for `XlsxWorkerClient`'s `workerFactory`. Its own
// module, so a host with its own worker (Sheets) does not bundle this one as well.
export const defaultXlsxWorker = (): Worker =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'gladoffice-xlsx' })
