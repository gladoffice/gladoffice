// SPDX-License-Identifier: Apache-2.0
/** Small helpers for moving data across the wasm boundary. */
import { PdfError } from '../errors';
import type { Pdfium } from './module';

interface WasmMemoryExports {
  malloc: (size: number) => number;
  free: (ptr: number) => void;
  memory: WebAssembly.Memory;
}

function exportsOf(m: Pdfium): WasmMemoryExports {
  return m.pdfium.wasmExports as unknown as WasmMemoryExports;
}

/** A fresh view over the wasm heap. Never cache it: the memory can grow. */
export function heapU8(m: Pdfium): Uint8Array {
  return new Uint8Array(exportsOf(m).memory.buffer);
}

export function alloc(m: Pdfium, size: number): number {
  const ptr = exportsOf(m).malloc(Math.max(1, size));
  if (!ptr) throw new PdfError('OUT_OF_MEMORY', `pdfium: malloc(${size}) failed`);
  return ptr;
}

export function free(m: Pdfium, ptr: number): void {
  if (ptr) exportsOf(m).free(ptr);
}

export function withAlloc<T>(m: Pdfium, size: number, fn: (ptr: number) => T): T {
  const ptr = alloc(m, size);
  try {
    return fn(ptr);
  } finally {
    free(m, ptr);
  }
}

/** Copy bytes into the heap. The caller owns the returned pointer. */
export function writeBytes(m: Pdfium, bytes: Uint8Array): number {
  const ptr = alloc(m, bytes.length);
  heapU8(m).set(bytes, ptr);
  return ptr;
}

/** Copy `len` bytes out of the heap. */
export function readBytes(m: Pdfium, ptr: number, len: number): Uint8Array {
  return heapU8(m).slice(ptr, ptr + len);
}

export function readF32(m: Pdfium, ptr: number): number {
  return new DataView(exportsOf(m).memory.buffer).getFloat32(ptr, true);
}

export function readF64(m: Pdfium, ptr: number): number {
  return new DataView(exportsOf(m).memory.buffer).getFloat64(ptr, true);
}

export function readI32(m: Pdfium, ptr: number): number {
  return new DataView(exportsOf(m).memory.buffer).getInt32(ptr, true);
}

export function readU32(m: Pdfium, ptr: number): number {
  return new DataView(exportsOf(m).memory.buffer).getUint32(ptr, true);
}

export function writeF32(m: Pdfium, ptr: number, v: number): void {
  new DataView(exportsOf(m).memory.buffer).setFloat32(ptr, v, true);
}

export function writeI32(m: Pdfium, ptr: number, v: number): void {
  new DataView(exportsOf(m).memory.buffer).setInt32(ptr, v, true);
}

const utf16 = new TextDecoder('utf-16le');

/**
 * The classic two-call PDFium string pattern: `getter(0, 0)` returns the
 * needed buffer size in bytes (including the terminating NUL), then the
 * second call fills the buffer with UTF-16LE.
 */
export function readUtf16(m: Pdfium, getter: (buf: number, len: number) => number): string {
  const len = getter(0, 0);
  if (len <= 2) return '';
  return withAlloc(m, len, (buf) => {
    const written = getter(buf, len);
    const bytes = readBytes(m, buf, Math.min(len, written));
    return utf16.decode(bytes).replace(/\0+$/, '');
  });
}

/** Same pattern for byte strings (UTF-8 or raw). */
export function readUtf8(m: Pdfium, getter: (buf: number, len: number) => number): string {
  const len = getter(0, 0);
  if (len <= 1) return '';
  return withAlloc(m, len, (buf) => {
    const written = getter(buf, len);
    const bytes = readBytes(m, buf, Math.min(len, written));
    return new TextDecoder().decode(bytes).replace(/\0+$/, '');
  });
}

/** NUL-terminated UTF-16LE copy of `s`. `len` counts bytes including the NUL. */
export function writeUtf16(m: Pdfium, s: string): { ptr: number; len: number } {
  const buf = new Uint8Array((s.length + 1) * 2);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < s.length; i++) view.setUint16(i * 2, s.charCodeAt(i), true);
  const ptr = writeBytes(m, buf);
  return { ptr, len: buf.length };
}

export function withUtf16<T>(m: Pdfium, s: string, fn: (ptr: number, len: number) => T): T {
  const { ptr, len } = writeUtf16(m, s);
  try {
    return fn(ptr, len);
  } finally {
    free(m, ptr);
  }
}

/** NUL-terminated UTF-8 copy of `s`. */
export function withUtf8<T>(m: Pdfium, s: string, fn: (ptr: number) => T): T {
  const bytes = new TextEncoder().encode(s + '\0');
  const ptr = writeBytes(m, bytes);
  try {
    return fn(ptr);
  } finally {
    free(m, ptr);
  }
}
