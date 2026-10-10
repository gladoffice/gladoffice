// SPDX-License-Identifier: Apache-2.0
/* global Module -- LibreOffice's Module, on its worker thread */
// Runs on LibreOffice's main thread once UNO is up (Module.uno_scripts) and stays: each
// job from runner.js names its document (/tmp/in-<id>), the target format and LibreOffice's
// export filter; the document is stored as /tmp/out-<id>.<format>, then closed. This
// thread is a worker: it reports through Emscripten's channel to the page's Module.print
// (runner.js), not the console.
const report = (line) => postMessage({ cmd: 'callHandler', handler: 'print', args: [line] })
Module.uno_init
  .then(function () {
    const css = Module.uno.com.sun.star
    const context = Module.getUnoComponentContext()
    const desktop = css.frame.Desktop.create(context)
    const loader = css.frame.XComponentLoader.query(desktop)
    let files = null
    try {
      files = css.ucb.SimpleFileAccess.create(context)
    } catch {
      /* without it every job is tried; a job of another page fails to load */
    }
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
    // the channel reaches this module's LibreOffice in every tab: only the one holding
    // the job's document converts it
    const channel = new BroadcastChannel(
      'gladoffice-convert:' + location.pathname.replace(/[^/]*$/, ''),
    )
    channel.onmessage = function (event) {
      const job = event.data
      const input = 'file:///tmp/in-' + job.job
      try {
        if (files && !files.exists(input)) return
      } catch {
        /* try it */
      }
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
    report('LOWA-READY')
  })
  .catch(function (error) {
    report('LOWA-FAIL - ' + error)
  })
