// SPDX-License-Identifier: Apache-2.0
// LibreOffice WASM harness: static files with cross-origin isolation, and a job endpoint.
// usage: node server.mjs <instdir/program> [<dir with a trimmed soffice.data>]
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const program = process.argv[2]
const here = new URL('.', import.meta.url).pathname
const types = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.html': 'text/html',
  '.data': 'application/octet-stream',
}
let job = { filter: 'MS Word 2007 XML', ext: 'docx' }

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const headers = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-store',
  }
  if (url.pathname === '/job') {
    job = { filter: url.searchParams.get('filter'), ext: url.searchParams.get('ext') }
    res.writeHead(200, headers).end('ok')
    return
  }
  if (url.pathname === '/convert.js') {
    const js = `
      Module.uno_init.then(function () {
        const t0 = Date.now()
        const css = Module.uno.com.sun.star
        const desktop = css.frame.Desktop.create(Module.getUnoComponentContext())
        const loader = css.frame.XComponentLoader.query(desktop)
        const prop = (name, any) => ({ Name: name, Handle: 0, Value: any, State: css.beans.PropertyState.DIRECT_VALUE })
        const seq = (items) => new Module.uno_Sequence_com$sun$star$beans$PropertyValue(items)
        const hidden = new Module.uno_Any(Module.uno_Type.Boolean(), true)
        const args = seq([prop('Hidden', hidden)])
        const doc = loader.loadComponentFromURL('file:///tmp/input', '_blank', 0, args)
        const loaded = Date.now()
        const filter = new Module.uno_Any(Module.uno_Type.String(), ${JSON.stringify(job.filter)})
        const out = seq([prop('FilterName', filter)])
        css.frame.XStorable.query(doc).storeToURL('file:///tmp/output.${job.ext}', out)
        console.log('LOWA-DONE load=' + (loaded - t0) + ' store=' + (Date.now() - loaded))
      }).catch((e) => console.log('LOWA-FAIL ' + e))`
    res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript' }).end(js)
    return
  }
  // soffice.js: every thread's Module runs our conversion script once UNO is up
  const override =
    process.argv[3] && ['/soffice.data', '/soffice.data.js.metadata'].includes(url.pathname)
      ? process.argv[3]
      : null
  const base =
    override ??
    (url.pathname.startsWith('/fixtures/') || url.pathname === '/' || url.pathname === '/index.html'
      ? here
      : program)
  const path = normalize(join(base, url.pathname === '/' ? 'index.html' : url.pathname))
  try {
    await stat(path)
    let body = await readFile(path)
    if (url.pathname === '/soffice.js')
      body = Buffer.concat([
        Buffer.from(
          "var Module=typeof Module!='undefined'?Module:{};Module.uno_scripts=['./convert.js'];\n",
        ),
        body,
      ])
    res
      .writeHead(200, {
        ...headers,
        'Content-Type': types[extname(path)] ?? 'application/octet-stream',
      })
      .end(body)
  } catch {
    res.writeHead(404, headers).end()
  }
}).listen(4177, '127.0.0.1')
