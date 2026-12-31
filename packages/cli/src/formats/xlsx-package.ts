// SPDX-License-Identifier: Apache-2.0
import { crc32, deflateRawSync } from 'node:zlib'
import {
  canonicalEntryName,
  type EntrySource,
  type MutationPlan,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { ZipSource } from '@gladoffice/platform/file-zip'
import {
  misspelledParts,
  RELS_PART,
  RELS_SCAN_LIMIT,
} from '@gladoffice/ooxml-repair/part-case-check'
import { utf8Part } from '@gladoffice/xlsx-gateway/glad/utf8-part'
import type { CentralEntry } from '@gladoffice/zip-gate'
import { CliError, EXIT } from '../result'
import { PACKAGE_LIMITS, readPartBytes, readZipDirectory } from '../limits'

export function workbookPackage(bytes: Buffer) {
  const dir = readZipDirectory(bytes, PACKAGE_LIMITS.xlsx)
  if (!dir) throw new Error('zip: end of central directory not found')
  const entries = new Map<string, CentralEntry>()
  const texts = new Map<string, string>()
  const checked = new Set<CentralEntry>()
  const check = (entry: CentralEntry) => {
    const data = readPartBytes(bytes, entry)
    if (data.length !== entry.usize || crc32(data) !== Buffer.from(entry.header).readUInt32LE(16))
      throw new CliError(
        EXIT.file,
        `${entry.name} in the workbook is damaged: its checksum does not match`,
        undefined,
        { reason: 'invalid_file' },
      )
    checked.add(entry)
    return data
  }
  for (const entry of dir.entries) {
    const path = Buffer.from(entry.rawName).toString()
    const name = canonicalEntryName(path)
    if (name === null) throw new Error('Workbook contains an unsafe ZIP path.')
    if (name && (name === path || !entries.has(name))) entries.set(name, entry)
  }
  const source: EntrySource = {
    paths: async () => [...entries.keys()],
    has: async (name) => entries.has(name),
    readText: async (name) => {
      const entry = entries.get(name)
      if (!entry) throw new Error(`Workbook is missing ${name}.`)
      if (!texts.has(name)) texts.set(name, check(entry).toString())
      return texts.get(name)!
    },
  }
  function plan(mutation?: MutationPlan) {
    const names = new Set(entries.keys())
    for (const name of mutation?.removedEntries ?? []) names.delete(name)
    const changes = new Map([...(mutation?.replaced ?? []), ...(mutation?.added ?? [])])
    for (const name of mutation?.addedEntries ?? []) names.add(name)
    const saved = {
      paths: async () => [...names],
      readText: async (name: string) => {
        if (!names.has(name)) throw new Error(`Workbook is missing ${name}.`)
        return changes.get(name) ?? source.readText(name)
      },
    }
    async function write() {
      // A save checks even the pictures it copies. A dry run only checks what it reads.
      for (const entry of dir!.entries) if (!checked.has(entry)) check(entry)
      if (!mutation && !changes.size) return bytes
      const { writeZip } = await import('@gladoffice/docx-engine/zip-splice')
      return writeZip(
        [...names].map((name) => {
          const entry = entries.get(name)
          const header = entry && Buffer.from(entry.header)
          const changed = changes.get(name) ?? mutation?.addedBinary.get(name)
          const raw = typeof changed === 'string' ? Buffer.from(changed) : changed
          const data = raw
            ? deflateRawSync(raw)
            : bytes.subarray(entry!.dataStart, entry!.dataStart + entry!.csize)
          return {
            data,
            meta: {
              name,
              nameBytes: Buffer.from(name),
              flags: 0x800,
              verMade: 20,
              verNeed: 20,
              intAttr: 0,
              extAttr: 0,
              time: header?.readUInt16LE(12) ?? 0,
              date: header?.readUInt16LE(14) ?? 33,
              method: raw ? 8 : entry!.method,
              crc: raw ? crc32(raw) : header!.readUInt32LE(16),
              csize: data.length,
              usize: raw?.length ?? entry!.usize,
            },
          }
        }),
      )
    }
    return { saved, changes, write }
  }
  return { source, plan }
}

export type WorkbookPackage = ReturnType<typeof workbookPackage>

const WORKBOOK = 'xl/workbook.xml'

/** The workbook part in UTF-8 when the package stores it as UTF-16; else null. */
export function utf16Workbook(input: ZipSource): Uint8Array | null {
  const dir = readZipDirectory(input, PACKAGE_LIMITS.xlsx)
  const entry = dir?.entries.find((e) => Buffer.from(e.rawName).toString() === WORKBOOK)
  return entry ? utf8Part(readPartBytes(input, entry)) : null
}

/**
 * The entries to rename before the workbook is read (spreadsheet.md, Part names in any letter
 * case); null when each is spelled as its relationship spells it. Everything is read from
 * `input` before the first await, so an open file may be closed then.
 */
export function partRenames(input: ZipSource): Promise<ReadonlyMap<string, string> | null> {
  const names: string[] = []
  const texts = new Map<string, string>()
  for (const entry of readZipDirectory(input, PACKAGE_LIMITS.xlsx)?.entries ?? []) {
    const name = Buffer.from(entry.rawName).toString()
    names.push(name)
    if (
      (RELS_PART.test(name) || name.toLowerCase() === '[content_types].xml') &&
      entry.usize <= RELS_SCAN_LIMIT
    )
      texts.set(name, readPartBytes(input, entry).toString())
  }
  return misspelledParts(names, async () => texts)
}

/** The workbook as its readers and writers take it: its entries spelled as its relationships
 * spell them, its workbook part in UTF-8. */
export async function readableWorkbook(bytes: Uint8Array): Promise<Uint8Array> {
  const renames = await partRenames(bytes)
  const spelled = renames
    ? (await import('@gladoffice/ooxml-repair/part-case')).renameZipEntries(bytes, renames)
    : bytes
  const part = utf16Workbook(spelled)
  return part ? withWorkbookPart(spelled, part) : spelled
}

/** `bytes`, an Office file of any kind, with its entries renamed, and `parts`, all of its parts
 * already read, renamed with them. */
export async function respelled(
  bytes: Uint8Array,
  parts: Record<string, Buffer>,
): Promise<Uint8Array> {
  const renames = await misspelledParts(
    Object.keys(parts),
    async (names) => new Map(names.map((name) => [name, parts[name]!.toString()])),
  )
  if (!renames) return bytes
  for (const [stored, name] of renames) {
    parts[name] = parts[stored]!
    delete parts[stored]
  }
  return (await import('@gladoffice/ooxml-repair/part-case')).renameZipEntries(bytes, renames)
}

/** The package with `part` as its workbook part, every other part as it was. */
function withWorkbookPart(bytes: Uint8Array, part: Uint8Array): Promise<Uint8Array> {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const { write } = workbookPackage(buffer).plan({
    replaced: new Map([[WORKBOOK, new TextDecoder().decode(part)]]),
    added: new Map(),
    addedBinary: new Map(),
    removedEntries: [],
    addedEntries: [],
    touchedEntries: [WORKBOOK],
  })
  return write()
}
