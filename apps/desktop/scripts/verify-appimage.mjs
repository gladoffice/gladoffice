// SPDX-License-Identifier: Apache-2.0
// Checks a built AppImage's runtime, the ELF program at its start that mounts the rest: it must
// be static. electron-builder's legacy runtime is a dynamic program that loads libfuse.so.2,
// which Ubuntu since 22.04, Fedora and others do not install, so the app did not start there
// (docs/spec/desktop-electron.md, Packaging and signing).
import { closeSync, openSync, readSync } from 'node:fs'
import { basename } from 'node:path'

const PT_INTERP = 3

/** Throws unless the file starts with a static 64-bit ELF program marked as a type 2 AppImage. */
export function verifyAppImage(file) {
  const head = Buffer.alloc(4096)
  const fd = openSync(file, 'r')
  try {
    readSync(fd, head, 0, head.length, 0)
  } finally {
    closeSync(fd)
  }
  const fail = (why) => {
    throw new Error(`${basename(file)}: ${why}`)
  }
  // 0x7f ELF, 64-bit, little-endian; then AI and 2 in the padding
  if (head.toString('latin1', 0, 6) !== '\x7fELF\x02\x01') fail('no 64-bit ELF runtime')
  if (head.toString('latin1', 8, 11) !== 'AI\x02') fail('not a type 2 AppImage')
  const offset = Number(head.readBigUInt64LE(32))
  const size = head.readUInt16LE(54)
  const count = head.readUInt16LE(56)
  if (!count || offset + size * count > head.length) fail('its program headers cannot be read')
  for (let index = 0; index < count; index++)
    if (head.readUInt32LE(offset + size * index) === PT_INTERP)
      fail('its runtime is not static, so it may need libfuse2 (toolsets.appimage)')
}
