// SPDX-License-Identifier: Apache-2.0
/* global FS -- Emscripten's file system, defined by soffice.js */
// The converter frame (packages/office-convert): one LibreOffice (this module's soffice.js)
// for every file of its family on the page, one job at a time. The first job starts it;
// each job's document goes in as /tmp/in-<id>, convert.js on LibreOffice's main thread
// (a worker) stores it as /tmp/out-<id>.<format>, and the bytes go back to the parent.
// Jobs reach that worker on the message port LibreOffice opens to this page once its
// scripts run (Module.uno_main): a port keeps what is posted until the other end
// listens, where a BroadcastChannel lost a job sent just as LibreOffice came up. The
// wasm and the data file come in gzip pieces (Pages serves files up to 25 MiB; the web
// build writes them, apps/web/config/convert-files.ts), unpacked and joined here.
'use strict'
;(() => {
  // The desktop app's profile seed (PROFILE_SETTINGS in apps/desktop/native/core/src/native/
  // libreoffice.rs; runner.test.ts keeps the two equal): document macros never run, links
  // from a document to other places are not followed, linked content is never updated, and
  // a request LibreOffice makes all the same goes to a proxy that is not there.
  const PROFILE_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>1</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetProxyType" oor:op="fuse"><value>2</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetNoProxy" oor:op="fuse"><value></value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetHTTPProxyName" oor:op="fuse"><value>127.0.0.1</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetHTTPProxyPort" oor:op="fuse"><value>9</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetHTTPSProxyName" oor:op="fuse"><value>127.0.0.1</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetHTTPSProxyPort" oor:op="fuse"><value>9</value></prop></item>
</oor:items>
`
  // Trusted Types (docs/spec/architecture.md): this page loads soffice.js, and starts its
  // threads from it, by plain addresses; no other script or worker starts here
  const glue = new URL('soffice.js', location.href).href
  window.trustedTypes?.createPolicy('default', {
    createScriptURL: (url) => (new URL(url, location.href).href === glue ? url : null),
  })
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

  // Every piece is fetched at once, unpacked as it streams in, and the pieces of one file
  // joined in order. `received` counts packed bytes as they arrive.
  const download = (names, received) =>
    Promise.all(
      names.map(async (name) => {
        const response = await fetch(name)
        if (!response.ok) throw new Error(`${name}: ${response.status}`)
        const counted = response.body.pipeThrough(
          new TransformStream({
            transform(chunk, controller) {
              received(chunk.byteLength)
              controller.enqueue(chunk)
            },
          }),
        )
        // a host that sends the file as `Content-Encoding: gzip` (vite preview, sirv) has
        // the browser unpack it already
        const unpacked = /gzip/i.test(response.headers.get('content-encoding') || '')
          ? counted
          : counted.pipeThrough(new DecompressionStream('gzip'))
        return new Uint8Array(await new Response(unpacked).arrayBuffer())
      }),
    ).then((pieces) => {
      const whole = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.byteLength, 0))
      let at = 0
      for (const piece of pieces) {
        whole.set(piece, at)
        at += piece.byteLength
      }
      return whole
    })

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
    // progress as the bytes arrive, not per finished piece: the parent gives up on a job
    // that stays quiet, and a slow download that keeps moving is not stalled
    let received = 0
    let reported = 0
    const count = (bytes) => {
      received += bytes
      if (Date.now() - reported < 250) return
      reported = Date.now()
      // (more than `bytes` arrive when the browser unpacked them)
      const fraction = parts.bytes ? Math.min(1, received / parts.bytes) : undefined
      post({ type: 'progress', id, phase: 'download', fraction })
    }
    post({ type: 'progress', id, phase: 'download', fraction: 0 })
    let wasm = download(parts.wasm, count)
    // reported once, by whichever waits for it first
    wasm.catch(() => {})
    let data
    try {
      // Emscripten asks for the data file at once (getPreloadedPackage) once soffice.js
      // runs, so it is whole before the script loads; the wasm may still be arriving
      data = await download(parts.data, count)
    } catch (error) {
      return finish(id, error)
    }
    window.Module = {
      uno_scripts: ['./convert.js'],
      preRun: [
        () => {
          // bootstraprc puts the profile at $ORIGIN/.., so /instdir/user, made at first start
          FS.mkdirTree('/instdir/user')
          FS.writeFile('/instdir/user/registrymodifications.xcu', PROFILE_SETTINGS)
          FS.writeFile(`/tmp/in-${id}`, input)
        },
      ],
      print: watch,
      printErr: watch,
      getPreloadedPackage() {
        const bytes = data.buffer
        data = null
        return bytes
      },
      instantiateWasm(imports, receive) {
        // Module lives as long as the frame: a fulfilled promise here would keep the
        // whole downloaded wasm (about 100 MB) after it is compiled
        const pending = wasm
        wasm = null
        pending
          .then((bytes) => {
            post({ type: 'progress', id, phase: 'start' })
            return WebAssembly.instantiate(bytes, imports)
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
      window.Module.uno_main.then(
        (opened) => {
          port = opened
          if (current) send()
        },
        (error) => current && finish(current.id, error),
      )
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
    current.bytes = null
    try {
      FS.writeFile(`/tmp/in-${data.id}`, data.bytes)
    } catch (error) {
      return finish(data.id, error)
    }
    if (port) send()
  })

  post({ type: 'ready' })
})()
