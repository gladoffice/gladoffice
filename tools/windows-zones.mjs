// SPDX-License-Identifier: Apache-2.0
// Writes packages/viewer-calendar/src/windows-zones.json from Unicode CLDR's
// common/supplemental/windowsZones.xml (Unicode License V3; NOTICE.md, Windows time zone
// names; tools/gen-web-notices.mjs adds the licence text to the build's
// licenses/THIRD-PARTY-NOTICES.txt): the "001" row of each Windows zone, its main IANA
// zone. Run it by hand when CLDR adds a zone:
//   curl -sSfLO https://raw.githubusercontent.com/unicode-org/cldr/release-<n>/common/supplemental/windowsZones.xml
//   node tools/windows-zones.mjs windowsZones.xml
import { readFileSync, writeFileSync } from 'node:fs'

const source = process.argv[2]
if (!source) throw new Error('usage: node tools/windows-zones.mjs <windowsZones.xml>')
const xml = readFileSync(source, 'utf8')
const rows = [...xml.matchAll(/<mapZone other="([^"]+)" territory="001" type="([^"]+)"\/>/g)]
if (rows.length < 100) throw new Error(`only ${rows.length} rows: is this windowsZones.xml?`)
const zones = Object.fromEntries(rows.map(([, windows, iana]) => [windows, iana]))
writeFileSync(
  new URL('../packages/viewer-calendar/src/windows-zones.json', import.meta.url),
  `${JSON.stringify(zones, null, 2)}\n`,
)
console.log(`${rows.length} zones`)
