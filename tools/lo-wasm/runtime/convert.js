// SPDX-License-Identifier: Apache-2.0
/* global Module -- LibreOffice's Module, on its worker thread */
// Keep the queued message-port hand-off; C++ owns Hidden load, FilterName export and
// document close. An empty return string means success; any other string is the error.
const report = (line) => postMessage({ cmd: 'callHandler', handler: 'print', args: [line] })
Module.uno_init
  .then(function () {
    Module.uno_mainPort.onmessage = function (event) {
      const job = event.data
      try {
        const error = Module.ccall(
          'gladoffice_convert',
          'string',
          ['string', 'string', 'string'],
          ['file:///tmp/in-' + job.job, 'file:///tmp/out-' + job.job + '.' + job.to, job.filter],
        )
        report(error ? 'LOWA-FAIL ' + job.job + ' ' + error : 'LOWA-DONE ' + job.job)
      } catch (error) {
        report('LOWA-FAIL ' + job.job + ' ' + error)
      }
    }
  })
  .catch(function (error) {
    report('LOWA-FAIL - ' + error)
  })
