// SPDX-License-Identifier: Apache-2.0
/* global FS -- Emscripten's file system, defined by soffice.js */
// The converter frame (packages/office-convert): one LibreOffice (this module's soffice.js)
// for every file of its family on the page, one job at a time. The first job starts it;
// each job's document goes in as /tmp/in-<id>, convert.js on LibreOffice's main thread
// (a worker) stores it as /tmp/out-<id>.<format>, and the bytes go back to the parent.
// Jobs reach that worker on the message port LibreOffice opens to this page once its
// scripts run (Module.uno_main): a port keeps what is posted until the other end
// listens, where a BroadcastChannel lost a job sent just as LibreOffice came up. The
// wasm comes in parts (Pages serves files up to 25 MiB), joined here before compiling.
'use strict'
;(() => {
  const parent = window.parent
  const post = (message, transfer) => parent.postMessage(message, location.origin, transfer || [])
  /** the job being converted: { id, to, filter } */
  let current = null
  let started = false
  /** LibreOffice's main thread, once its scripts run (convert.js listens on the other end) */
  let port = null

  const fail = (id, message) => post({ type: 'error', id, message: String(message) })
  const forget = (id, to) => {
    for (const path of [`/tmp/in-${id}`, `/tmp/out-${id}.${to}`])
      try {
        FS.unlink(path)
      } catch {
        /* not there */
      }
  }
  const send = () => {
    post({ type: 'progress', id: current.id, phase: 'convert' })
    port.postMessage({ job: current.id, to: current.to, filter: current.filter })
  }
  const finish = (id, error) => {
    if (!current || current.id !== id) return
    const { to } = current
    current = null
    if (error !== undefined) {
      forget(id, to)
      return fail(id, error)
    }
    try {
      const out = FS.readFile(`/tmp/out-${id}.${to}`)
      forget(id, to)
      post({ type: 'done', id, bytes: out }, [out.buffer])
    } catch (e) {
      fail(id, e)
    }
  }
  // LibreOffice's output: convert.js reports through it, among LibreOffice's own lines
  const watch = (line) => {
    const text = String(line)
    if (text.startsWith('LOWA-DONE ')) finish(text.slice(10))
    else if (text.startsWith('LOWA-FAIL ')) {
      const [id, ...rest] = text.slice(10).split(' ')
      // a failure before LibreOffice converts (its scripts failed) is the current job's
      finish(id === '-' && current ? current.id : id, rest.join(' ') || text)
    }
  }

  const startLibreOffice = async () => {
    const id = current.id
    let parts
    try {
      parts = await (await fetch('parts.json')).json()
    } catch (error) {
      return finish(id, error)
    }
    const input = current.bytes
    current.bytes = null
    window.Module = {
      uno_scripts: ['./convert.js'],
      preRun: [() => FS.writeFile(`/tmp/in-${id}`, input)],
      print: watch,
      printErr: watch,
      instantiateWasm(imports, receive) {
        // progress as the bytes arrive, not per finished part: the parent gives up on a
        // job that stays quiet, and a slow download that keeps moving is not stalled
        let received = 0
        let reported = 0
        const report = () => {
          if (Date.now() - reported < 250) return
          reported = Date.now()
          const fraction = parts.bytes ? received / parts.bytes : undefined
          post({ type: 'progress', id, phase: 'download', fraction })
        }
        post({ type: 'progress', id, phase: 'download', fraction: 0 })
        Promise.all(
          parts.wasm.map(async (name) => {
            const response = await fetch(name)
            if (!response.ok) throw new Error(`${name}: ${response.status}`)
            const reader = response.body.getReader()
            const chunks = []
            for (;;) {
              const { done, value } = await reader.read()
              if (done) return chunks
              chunks.push(value)
              received += value.byteLength
              report()
            }
          }),
        )
          .then((files) => {
            const whole = new Uint8Array(received)
            let at = 0
            for (const chunk of files.flat()) {
              whole.set(chunk, at)
              at += chunk.byteLength
            }
            post({ type: 'progress', id, phase: 'start' })
            return WebAssembly.instantiate(whole, imports)
          })
          .then((result) => receive(result.instance, result.module))
          .catch((error) => finish(id, error))
        return {}
      },
    }
    const script = document.createElement('script')
    script.src = 'soffice.js'
    script.onerror = () => finish(id, 'soffice.js did not load')
    // the first job goes as soon as the port opens; convert.js receives it once it listens
    script.onload = () =>
      window.Module.uno_main.then((opened) => {
        port = opened
        if (current) send()
      })
    document.head.append(script)
  }

  addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== parent) return
    const data = event.data
    if (!data || data.type !== 'job') return
    // the parent (packages/office-convert) sends the next job only after this one ends
    current = { id: data.id, to: data.to, filter: data.filter, bytes: data.bytes }
    if (!started) {
      started = true
      return void startLibreOffice()
    }
    FS.writeFile(`/tmp/in-${data.id}`, data.bytes)
    current.bytes = null
    if (port) send()
  })

  post({ type: 'ready' })
})()
