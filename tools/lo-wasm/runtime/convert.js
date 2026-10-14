// SPDX-License-Identifier: Apache-2.0
/* global Module -- LibreOffice's Module, on its worker thread */
// Runs on LibreOffice's main thread once UNO is up (Module.uno_scripts) and stays: each
// job from runner.js arrives on the message port LibreOffice opened to that page
// (Module.uno_mainPort) and names its document (/tmp/in-<id>), the target format and
// LibreOffice's export filter; the document is stored as /tmp/out-<id>.<format>, then
// closed. This thread is a worker: it reports through Emscripten's channel to the page's
// Module.print (runner.js), not the console.
const report = (line) => postMessage({ cmd: 'callHandler', handler: 'print', args: [line] })
Module.uno_init
  .then(function () {
    const css = Module.uno.com.sun.star
    const context = Module.getUnoComponentContext()
    const desktop = css.frame.Desktop.create(context)
    const loader = css.frame.XComponentLoader.query(desktop)
    const prop = (name, any) => ({
      Name: name,
      Handle: 0,
      Value: any,
      State: css.beans.PropertyState.DIRECT_VALUE,
    })
    const seq = (items) => new Module.uno_Sequence_com$sun$star$beans$PropertyValue(items)
    const close = (doc) => {
      if (!doc) return
      try {
        css.util.XCloseable.query(doc).close(true)
      } catch {
        try {
          css.lang.XComponent.query(doc).dispose()
        } catch {
          /* left to LibreOffice */
        }
      }
    }
    // jobs posted before this runs wait in the port
    Module.uno_mainPort.onmessage = function (event) {
      const job = event.data
      const input = 'file:///tmp/in-' + job.job
      let doc = null
      try {
        const hidden = new Module.uno_Any(Module.uno_Type.Boolean(), true)
        doc = loader.loadComponentFromURL(input, '_blank', 0, seq([prop('Hidden', hidden)]))
        const filter = new Module.uno_Any(Module.uno_Type.String(), job.filter)
        css.frame.XStorable.query(doc).storeToURL(
          'file:///tmp/out-' + job.job + '.' + job.to,
          seq([prop('FilterName', filter)]),
        )
        report('LOWA-DONE ' + job.job)
      } catch (error) {
        report('LOWA-FAIL ' + job.job + ' ' + error)
      } finally {
        close(doc)
      }
    }
  })
  .catch(function (error) {
    report('LOWA-FAIL - ' + error)
  })
