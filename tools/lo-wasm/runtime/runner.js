// SPDX-License-Identifier: Apache-2.0
/* global FS -- Emscripten's file system, defined by soffice.js */
// One conversion in a hidden same-origin frame (packages/office-convert): the parent sends
// the document and the target format; LibreOffice (this module's soffice.js) starts, the
// format's convert script stores the document as the target, and the bytes go back. The
// wasm comes in parts (Pages serves files up to 25 MiB), joined here before compiling.
'use strict'
;(() => {
  const parent = window.parent
  const post = (message, transfer) => parent.postMessage(message, location.origin, transfer || [])
  let started = false

  addEventListener('message', async (event) => {
    if (started || event.origin !== location.origin || event.source !== parent) return
    if (!event.data || event.data.type !== 'job') return
    started = true
    const { bytes, to } = event.data
    const fail = (message) => post({ type: 'error', message: String(message) })
    let parts
    try {
      parts = await (await fetch('parts.json')).json()
    } catch (error) {
      return fail(error)
    }
    const finish = () => {
      try {
        const out = FS.readFile(`/tmp/output.${to}`)
        post({ type: 'done', bytes: out }, [out.buffer])
      } catch (error) {
        fail(error)
      }
    }
    const watch = (line) => {
      if (String(line).startsWith('LOWA-DONE')) finish()
      else if (String(line).startsWith('LOWA-FAIL')) fail(line)
    }
    window.Module = {
      uno_scripts: [`./convert-${to}.js`],
      preRun: [() => FS.writeFile('/tmp/input', bytes)],
      print: watch,
      printErr: watch,
      instantiateWasm(imports, receive) {
        let loaded = 0
        post({ type: 'progress', phase: 'download', fraction: 0 })
        Promise.all(
          parts.wasm.map((name) =>
            fetch(name)
              .then((r) => {
                if (!r.ok) throw new Error(`${name}: ${r.status}`)
                return r.arrayBuffer()
              })
              .then((buffer) => {
                loaded++
                post({ type: 'progress', phase: 'download', fraction: loaded / parts.wasm.length })
                return buffer
              }),
          ),
        )
          .then((buffers) => {
            const whole = new Uint8Array(buffers.reduce((n, b) => n + b.byteLength, 0))
            let at = 0
            for (const b of buffers) {
              whole.set(new Uint8Array(b), at)
              at += b.byteLength
            }
            post({ type: 'progress', phase: 'start' })
            return WebAssembly.instantiate(whole, imports)
          })
          .then((result) => {
            post({ type: 'progress', phase: 'convert' })
            receive(result.instance, result.module)
          })
          .catch(fail)
        return {}
      },
    }
    const script = document.createElement('script')
    script.src = 'soffice.js'
    script.onerror = () => fail('soffice.js did not load')
    document.head.append(script)
  })

  post({ type: 'ready' })
})()
