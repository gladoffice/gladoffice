#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# End-to-end smoke of the gladoffice CLI from a temp dir: create, apply an op and read back a
# docx, xlsx, pptx, gladoffice and txt file, then list and call tools on `gladoffice mcp` over stdio.
# Usage: packages/cli/scripts/smoke.sh <path of bin/gladoffice> (the checkout's, or an installed
# package's node_modules/gladoffice/bin/gladoffice)
set -euo pipefail
GLADOFFICE=${1:?launcher}
o() { node "$GLADOFFICE" "$@"; }
D=$(mktemp -d)
cd "$D"
echo "== workdir $D"
o --version

echo "== docx"
printf '# Report\n\nFirst paragraph.\n' > r.md
o create --type docx --from r.md --out r.docx --json > /dev/null
echo '[{"op":"insert_content","afterBlockIndex":0,"html":"<p>Inserted by smoke.</p>"}]' > d-ops.json
o docs apply r.docx --ops d-ops.json --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0));if(r.status!=="ok")throw new Error(JSON.stringify(r))'
o docs read r.docx --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0));const t=r.detail.items.map(i=>i.text).join("|");if(!t.includes("Inserted by smoke"))throw new Error(t);console.log("docx ok:",t)'
o docs check r.docx --json > /dev/null

echo "== xlsx"
# sheet apply caches values only for formulas written in the batch, so B4 keeps its old value
echo '[["item","qty"],["Apple",2],["Pear",3],["Total","=SUM(B2:B3)"]]' > t.json
o create --type xlsx --from t.json --out b.xlsx --json > /dev/null
echo '[{"op":"set_cell","sheet":"t","address":"B2","value":10}]' > x-ops.json
o sheet apply b.xlsx --ops x-ops.json --json > /dev/null
o sheet read b.xlsx --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0));const rows=r.detail.rows;if(rows[1][1]!==10||r.detail.formulas.B4!=="=SUM(B2:B3)")throw new Error(JSON.stringify(rows));console.log("xlsx ok:",JSON.stringify(rows))'
o sheet check b.xlsx --json > /dev/null

echo "== pptx"
echo '[{"op":"addElement","target":{"slide":0},"kind":"textbox","offset":{"x":914400,"y":914400,"cx":5486400,"cy":914400},"paragraphs":[{"runs":[{"text":"Hello deck"}]}]}]' > p-create.json
o create --type pptx --ops p-create.json --out deck.pptx --json > /dev/null
ID=$(o slides read deck.pptx --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0));console.log(r.detail.pages[0].elements.find(e=>e.text==="Hello deck").id)')
echo "[{\"op\":\"setText\",\"target\":{\"slide\":0,\"el\":\"$ID\"},\"paragraphs\":[{\"runs\":[{\"text\":\"Edited deck\"}]}]}]" > p-ops.json
o slides apply deck.pptx --ops p-ops.json --json > /dev/null
o slides read deck.pptx --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0));const t=r.detail.pages[0].elements.map(e=>e.text).join("|");if(!t.includes("Edited deck"))throw new Error(t);console.log("pptx ok:",t)'
o slides audit deck.pptx --json > /dev/null

echo "== gladoffice"
o design create --blank 1080x1080 --name Smoke --out s.glad --json > /dev/null
# a .glad is a ZIP package (docs/spec/editors/design.md, The .glad file)
node -e 'if(require("fs").readFileSync("s.glad").subarray(0,4).toString("latin1")!=="PK\x03\x04")throw new Error("s.glad is not a package")'
echo '[{"op":"addElement","page":0,"element":{"type":"text","id":"t","text":"Hello {{Name}}","x":80,"y":80,"width":900}},{"op":"fillFields","values":{"Name":"Ada"}},{"op":"setFill","page":0,"fill":"#202830"}]' > o-ops.json
o design apply s.glad --ops o-ops.json --json > /dev/null
o design read s.glad --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0));const e=r.detail.pages[0].elements[0];if(e.text!=="Hello Ada")throw new Error(JSON.stringify(e));console.log("gladoffice ok:",e.text)'
o design check s.glad --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0));if(r.detail.counts.error)throw new Error(JSON.stringify(r.detail));console.log("gladoffice check:",r.summary)'

echo "== txt"
printf 'alpha\r\nbeta\r\ngamma\r\n' > n.txt
cat > t-ops.json <<'EOF'
[{"op":"replaceLines","from":2,"to":2,"text":"BETA"},{"op":"applyDiff","diff":"@@ -3,1 +3,2 @@\n gamma\n+delta\n"}]
EOF
o text apply n.txt --ops t-ops.json --json > /dev/null
o text read n.txt --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0));const t=r.detail.content.map(l=>l.text).join("|");if(t!=="alpha|BETA|gamma|delta"||r.detail.eol!=="crlf")throw new Error(t);console.log("txt ok:",t,r.detail.eol)'

echo "== mcp stdio"
node - "$GLADOFFICE" <<'EOF'
const { spawn } = require('node:child_process')
const child = spawn(process.execPath, [process.argv[2], 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] })
let buf = ''
const waiters = new Map()
child.stdout.on('data', (d) => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i)
    buf = buf.slice(i + 1)
    if (!line.trim()) continue
    const msg = JSON.parse(line)
    waiters.get(msg.id)?.(msg)
  }
})
let id = 0
const call = (method, params) =>
  new Promise((resolve) => {
    const n = ++id
    waiters.set(n, resolve)
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n')
  })
;(async () => {
  const init = await call('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'smoke', version: '1' },
  })
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  console.log('server:', init.result.serverInfo.name, init.result.serverInfo.version)
  const tools = await call('tools/list', {})
  const names = tools.result.tools.map((t) => t.name)
  console.log(`tools (${names.length}):`, names.join(', '))
  for (const t of ['design_apply', 'text_apply', 'docs_apply', 'sheet_apply', 'slides_apply']) {
    if (!names.includes(t)) throw new Error(`missing tool ${t}`)
  }
  const r = await call('tools/call', { name: 'design_read', arguments: { file: process.cwd() + '/s.glad' } })
  const text = r.result.content[0].text
  const env = JSON.parse(text)
  if (env.status !== 'ok' || env.detail.pages[0].elements[0].text !== 'Hello Ada') throw new Error(text)
  console.log('design_read via MCP:', env.summary)
  const t = await call('tools/call', {
    name: 'text_apply',
    arguments: { file: process.cwd() + '/n.txt', ops: [{ op: 'insert', line: 1, text: 'mcp' }] },
  })
  if (JSON.parse(t.result.content[0].text).status !== 'ok') throw new Error(t.result.content[0].text)
  console.log('text_apply via MCP: ok')
  child.kill()
})().catch((e) => {
  console.error(e)
  child.kill()
  process.exit(1)
})
EOF
echo "== smoke passed"
