// SPDX-License-Identifier: Apache-2.0
/**
 * Fetches the real-file test corpus (fixtures/corpus/README.md): every file listed in
 * fixtures/corpus/MANIFEST.tsv is put at fixtures/corpus/<path>, from its original source
 * (the `url` column) or, with `--from <dir>`, as a hard link to a local copy laid out the
 * same way. Each file must match the manifest's size and SHA-256; files already present
 * and correct are skipped, so an interrupted run is simply started again. Downloads are
 * untrusted data: only their bytes are written, nothing is opened or run. With `--from <dir>`
 * the `<dir>/word-pdf/` and `<dir>/office-pdf/` folders (Word's and Excel's own PDFs, made on
 * Windows: no URL, no hash) are linked too.
 *
 *   node tools/corpus/fetch.mjs [--from <dir>] [--source a,b]
 *                               [--kind docx,xlsx,other,word-pdf,office-pdf]
 *                               [--jobs 4] [--limit N] [--dest <dir>] [--no-download]
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPO_ROOT, placeFile, sha256File } from '../packs/packs-lib.mjs'

export const CORPUS_ROOT = join(REPO_ROOT, 'fixtures', 'corpus')
const REQUIRED = ['sha256', 'path', 'source', 'licence', 'size', 'kind', 'url']
/** docx/<name>, xlsx/<name> or other/<docx|xlsx>/<class>/<name>; no '..', no other folder */
const SAFE_PATH = /^(?:docx|xlsx|other\/(?:docx|xlsx)\/[a-z0-9-]+)\/[^/\\]+$/
const MAX_BYTES = 25 * 1024 * 1024
const USER_AGENT = 'gladoffice-corpus-fetch/1.0 (test data)'

/**
 * Parses MANIFEST.tsv into rows of { sha256, path, source, licence, size, kind, url, ... }
 * (every column by its header name, size as a number). Throws on a missing column, a bad
 * hash, size or URL, a path outside the corpus folders, or a path listed twice.
 * @param {string} text
 */
export function parseManifest(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter(Boolean)
  const head = (lines.shift() ?? '').split('\t')
  const missing = REQUIRED.filter((name) => !head.includes(name))
  if (missing.length) throw new Error(`MANIFEST.tsv lacks column(s): ${missing.join(', ')}`)
  const seen = new Set()
  return lines.map((line, i) => {
    const cells = line.split('\t')
    const where = `MANIFEST.tsv line ${i + 2}`
    if (cells.length !== head.length)
      throw new Error(`${where}: ${cells.length} columns, the header has ${head.length}`)
    /** @type {Record<string, any>} */
    const row = Object.fromEntries(head.map((name, j) => [name, cells[j]]))
    if (!/^[0-9a-f]{64}$/.test(row.sha256)) throw new Error(`${where}: bad sha256`)
    if (!SAFE_PATH.test(row.path) || row.path.split('/').some((s) => s === '..' || s === '.'))
      throw new Error(`${where}: path ${JSON.stringify(row.path)} is outside the corpus folders`)
    if (seen.has(row.path)) throw new Error(`${where}: ${row.path} is listed twice`)
    seen.add(row.path)
    row.size = Number(row.size)
    if (!Number.isInteger(row.size) || row.size <= 0 || row.size > MAX_BYTES)
      throw new Error(`${where}: bad size`)
    if (!/^https:\/\//.test(row.url)) throw new Error(`${where}: url must be https`)
    return row
  })
}

/** Whether `path` is a file with exactly the manifest's size and SHA-256. */
export function matches(path, { size, sha256 }) {
  try {
    return statSync(path).size === size && sha256File(path) === sha256
  } catch {
    return false
  }
}

/** Rows kept by the --source, --kind and --limit options. */
export function selectRows(rows, { sources = [], kinds = [], limit = 0 } = {}) {
  const kept = rows.filter(
    (row) =>
      (!sources.length || sources.includes(row.source)) &&
      (!kinds.length || kinds.includes(row.path.split('/')[0])),
  )
  return limit > 0 ? kept.slice(0, limit) : kept
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Downloads `row.url` to `dest` through `<dest>.part`, keeping it only when its bytes match
 * the manifest. Retries network errors, 429 and 5xx with growing pauses; a 4xx or other
 * bytes than the manifest's fail at once (the source moved or changed the file).
 */
export async function download(row, dest, { retries = 3, retryMs = 2000, fetchImpl = fetch } = {}) {
  let lastError
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await sleep(retryMs * 2 ** (attempt - 1))
    let res
    try {
      res = await fetchImpl(row.url, {
        headers: { 'User-Agent': USER_AGENT },
        redirect: 'follow',
        signal: AbortSignal.timeout(120_000),
      })
    } catch (error) {
      lastError = error
      continue
    }
    if (res.status === 429 || res.status >= 500) {
      lastError = new Error(`HTTP ${res.status}`)
      continue
    }
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const chunks = []
    let got = 0
    for await (const chunk of res.body) {
      got += chunk.length
      if (got > row.size) throw new Error(`more bytes than the manifest's ${row.size}`)
      chunks.push(chunk)
    }
    const bytes = Buffer.concat(chunks)
    const hash = createHash('sha256').update(bytes).digest('hex')
    if (got !== row.size || hash !== row.sha256)
      throw new Error(`other bytes than the manifest (${got} bytes, sha256 ${hash.slice(0, 12)})`)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(`${dest}.part`, bytes)
    renameSync(`${dest}.part`, dest)
    return
  }
  throw new Error(`gave up after ${retries + 1} tries: ${lastError?.message ?? lastError}`)
}

/**
 * Brings every row to `<dest>/<path>`. Returns counts { present, linked, copied, downloaded }
 * and `failed`, a list of { row, reason }.
 */
export async function fetchCorpus(
  rows,
  {
    dest = CORPUS_ROOT,
    from,
    download: online = true,
    jobs = 4,
    log = () => {},
    fetchImpl,
    retryMs,
  } = {},
) {
  const counts = { present: 0, linked: 0, copied: 0, downloaded: 0 }
  /** @type {{ row: any, reason: string }[]} */
  const failed = []
  let next = 0
  let done = 0
  const one = async (row) => {
    const target = join(dest, row.path)
    if (matches(target, row)) return counts.present++
    if (from) {
      const local = join(from, row.path)
      if (matches(local, row)) {
        const how = placeFile(local, target, { replace: true })
        return how === 'copy' ? counts.copied++ : counts.linked++
      }
    }
    if (!online) return failed.push({ row, reason: 'not in --from and downloads are off' })
    try {
      rmSync(target, { force: true })
      await download(row, target, { fetchImpl, retryMs })
      counts.downloaded++
    } catch (error) {
      rmSync(`${target}.part`, { force: true })
      failed.push({ row, reason: String(error?.message ?? error) })
    }
  }
  const worker = async () => {
    while (next < rows.length) {
      await one(rows[next++])
      if (++done % 500 === 0) log(`${done} / ${rows.length}`)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker))
  return { ...counts, failed }
}

/**
 * The folders of Office's own PDFs of corpus files, next to the corpus folders: `word-pdf/<set>/`
 * (a Word kit set) and `office-pdf/<set>/` (Word's and Excel's PDFs of the whole corpus).
 * Not corpus files: not in MANIFEST.tsv, and the sweeps skip them.
 */
const REFERENCE_FOLDERS = ['word-pdf', 'office-pdf']

/**
 * Links the reference sets (`word-pdf/<set>/…`, `office-pdf/<set>/…`, fixtures/corpus/README.md)
 * of `folders` from a local copy into `dest`. Office's PDFs have no URL and no hash in the
 * manifest and cannot be made again without Windows and Office, so they only ever come from a
 * local copy. A file already the same inode is skipped; any other file under the same name is
 * replaced. Returns counts { present, linked, copied } (all 0 when `from` has none of the folders).
 */
export function linkReferencePdfs(from, dest, folders = REFERENCE_FOLDERS) {
  const counts = { present: 0, linked: 0, copied: 0 }
  const walk = (dir) => {
    for (const entry of readdirSync(join(from, dir), { withFileTypes: true })) {
      const relative = join(dir, entry.name)
      if (entry.isDirectory()) walk(relative)
      else if (entry.isFile()) {
        const how = placeFile(join(from, relative), join(dest, relative), { replace: true })
        counts[how === 'present' ? 'present' : how === 'copy' ? 'copied' : 'linked']++
      }
    }
  }
  for (const folder of folders) if (existsSync(join(from, folder))) walk(folder)
  return counts
}

async function main(argv) {
  const option = (name) => {
    const i = argv.indexOf(name)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const list = (name) => (option(name) ?? '').split(',').filter(Boolean)
  const dest = resolve(option('--dest') ?? CORPUS_ROOT)
  const from = option('--from') ? resolve(/** @type {string} */ (option('--from'))) : undefined
  const rows = selectRows(parseManifest(readFileSync(join(CORPUS_ROOT, 'MANIFEST.tsv'), 'utf8')), {
    sources: list('--source'),
    kinds: list('--kind'),
    limit: Number(option('--limit') ?? 0),
  })
  console.log(
    `corpus: ${rows.length} file(s) into ${dest}${from ? ` (local copies from ${from})` : ''}`,
  )
  const result = await fetchCorpus(rows, {
    dest,
    from,
    download: !argv.includes('--no-download'),
    jobs: Number(option('--jobs') ?? 4),
    log: (line) => console.log(line),
  })
  const { failed, ...counts } = result
  rmSync(join(dest, 'fetch-failures.tsv'), { force: true })
  console.log(
    Object.entries(counts)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') + `, failed ${failed.length}`,
  )
  const folders = REFERENCE_FOLDERS.filter(
    (folder) => !list('--kind').length || list('--kind').includes(folder),
  )
  if (from && folders.length) {
    const links = linkReferencePdfs(from, dest, folders)
    if (links.present + links.linked + links.copied)
      console.log(
        `${folders.join(', ')}: ${Object.entries(links)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ')}`,
      )
  }
  if (failed.length) {
    const report = join(dest, 'fetch-failures.tsv')
    mkdirSync(dest, { recursive: true })
    writeFileSync(
      report,
      [
        'path\tsource\turl\treason',
        ...failed.map(({ row, reason }) => [row.path, row.source, row.url, reason].join('\t')),
      ].join('\n') + '\n',
    )
    console.log(`failures listed in ${report}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2))
