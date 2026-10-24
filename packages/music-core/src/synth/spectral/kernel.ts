// SPDX-License-Identifier: Apache-2.0
/** Scalar f64 DSP loops, compiled from the WAT source below. Rebuild with spectral-kernel-build.ts. */
const wasmBase64 =
  'AGFzbQEAAAABMgVgBH9/f3wBfGAIf398fHx8fHwBfGAFf3x8fHwBfGAMf3x8fHx8fHx8fHx/AGACf3wAAwYFAAECAwQFAwEAAgcsBQZtZW1vcnkCAAV0YWJsZQABBGNvcHkAAgpvc2NpbGxhdG9yAAMDZmZ0AAQK1AYFJQEBfCAAIAFBA3RqKwMAIQQgBCADIAAgAkEDdGorAwAgBKGioAugAQIEfwN8AkADQCAIIABPDQEgAqshCSAJQQFqIAFxIQogAiAJuKEhDEEAIAkgCiAMEAAhDUGAgAIgCSAKIAwQACEOQYCABCAIQQN0aiELIAsgCysDACAGIA0gBCAOIA2hoqCioDkDACACIAOgIQIgAiABQQFquGYEQCACIAFBAWq4oSECCyAEIAWgIQQgBiAHoiEGIAhBAWohCAwACwsgAgtpAgN/AXwCQANAIAUgAE8NASABqyEGQQAgBiAGQQFqIAEgBrihEAAhCEGAgAQgBUEDdGohByAHIAcrAwAgAyAIoqA5AwAgASACoCEBIAMgBKIhAyAFQQFqIQUMAAsLQcCpByADOQMAIAELjQECAn8BfAJAA0AgDCAATw0BQYCABCAMQQN0aiENIAsEQCANIA0rAwAgA6AgBqAgCaA5AwAgBSAGoiACIAeioSEOIAYhByAOIQYgCCAJoiACIAqioSEOIAkhCiAOIQkFIA0gDSsDACADoDkDAAsgASADoiACIASioSEOIAMhBCAOIQMgDEEBaiEMDAALCwuQAwIKfwl8QQEhAgJAA0AgAiAATw0BQYCABiACQQJ0aigCACEDIAIgA0kEQCACQQN0IQkgA0EDdCEKIAkrAwAhDCAJIAorAwA5AwAgCiAMOQMAQYCAAiAJaisDACEMQYCAAiAJakGAgAIgCmorAwA5AwBBgIACIApqIAw5AwALIAJBAWohAgwACwtBAiEEAkADQCAEIABLDQEgBEEBdiEFIAAgBG4hBkEAIQcCQANAIAcgAE8NAUEAIQgCQANAIAggBU8NASAHIAhqQQN0IQkgCSAFQQN0aiEKIAggBmxBA3QhC0GAgAQgC2orAwAhDSABQYCABSALaisDAKIhDiAJKwMAIQ9BgIACIAlqKwMAIRAgCisDACERQYCAAiAKaisDACESIBEgDaIgEiAOoqEhEyARIA6iIBIgDaKgIRQgCiAPIBOhOQMAQYCAAiAKaiAQIBShOQMAIAkgDyAToDkDAEGAgAIgCWogECAUoDkDACAIQQFqIQgMAAsLIAcgBGohBwwACwsgBEEBdCEEDAALCws='
interface Kernels {
  memory: { buffer: ArrayBuffer }
  fft(n: number, sign: number): void
  oscillator(
    count: number,
    c: number,
    gg: number,
    y: number,
    previous: number,
    cp: number,
    yp: number,
    pp: number,
    cm: number,
    ym: number,
    pm: number,
    beating: number,
  ): void
  table(
    count: number,
    mask: number,
    position: number,
    increment: number,
    mix: number,
    mixStep: number,
    gain: number,
    gainStep: number,
  ): number
  copy(count: number, position: number, increment: number, gain: number, gainStep: number): number
}
// music-core deliberately excludes DOM types; describe the standard synchronous API locally.
const wasm = (
  globalThis as typeof globalThis & {
    WebAssembly: {
      Module: new (bytes: Uint8Array) => object
      Instance: new (module: object) => { exports: Kernels }
    }
  }
).WebAssembly
const module = new wasm.Module(Uint8Array.from(atob(wasmBase64), (byte) => byte.charCodeAt(0)))
const kernel = new wasm.Instance(module).exports
// One synchronous scratch area per worker. Calls copy results back before another kernel runs.
const floats = new Float64Array(kernel.memory.buffer)
const integers = new Uint32Array(kernel.memory.buffer)

/** Exact damped carrier and optional AM sidebands; at most 4096 output samples. */
export function oscillatorBlock(
  out: Float64Array,
  from: number,
  to: number,
  c: number,
  gg: number,
  y: number,
  previous: number,
  cp: number,
  yp: number,
  pp: number,
  cm: number,
  ym: number,
  pm: number,
  beating: boolean,
) {
  const count = to - from
  floats.set(out.subarray(from, to), 8192)
  kernel.oscillator(count, c, gg, y, previous, cp, yp, pp, cm, ym, pm, beating ? 1 : 0)
  out.set(floats.subarray(8192, 8192 + count), from)
}

export function fftKernel(
  re: Float64Array,
  im: Float64Array,
  reverse: Uint32Array,
  cos: Float64Array,
  sin: Float64Array,
  inverse: boolean,
) {
  floats.set(re, 0)
  floats.set(im, 4096)
  floats.set(cos, 8192)
  floats.set(sin, 10240)
  integers.set(reverse, 24576)
  kernel.fft(re.length, inverse ? 1 : -1)
  re.set(floats.subarray(0, re.length))
  im.set(floats.subarray(4096, 4096 + im.length))
}

export function prepareTables(first: Float64Array, second: Float64Array) {
  floats.set(first, 0)
  floats.set(second, 4096)
}

export function tableBlock(
  out: Float64Array,
  from: number,
  to: number,
  mask: number,
  position: number,
  increment: number,
  mix: number,
  mixStep: number,
  gain = 1,
  gainStep = 1,
) {
  const count = to - from
  floats.set(out.subarray(from, to), 8192)
  const end = kernel.table(count, mask, position, increment, mix, mixStep, gain, gainStep)
  out.set(floats.subarray(8192, 8192 + count), from)
  return end
}

export function copyBlock(
  out: Float64Array,
  source: Float64Array,
  from: number,
  to: number,
  position: number,
  increment: number,
  gain: number,
  gainStep: number,
) {
  const base = Math.floor(position)
  const count = to - from
  floats.set(source.subarray(base, Math.ceil(position + count * increment) + 2), 0)
  floats.set(out.subarray(from, to), 8192)
  const end = kernel.copy(count, position - base, increment, gain, gainStep)
  out.set(floats.subarray(8192, 8192 + count), from)
  return base + end
}

/* WAT
(module
  (memory (export "memory") 2)
  (func $sample (param $base i32) (param $j i32) (param $next i32) (param $u f64) (result f64)
    (local $a f64)
    (local.set $a (f64.load (i32.add (local.get $base) (i32.shl (local.get $j) (i32.const 3)))))
    (f64.add (local.get $a) (f64.mul (local.get $u)
      (f64.sub (f64.load (i32.add (local.get $base) (i32.shl (local.get $next) (i32.const 3)))) (local.get $a)))))
  (func (export "table") (param $count i32) (param $mask i32) (param $pos f64) (param $increment f64) (param $mix f64) (param $mixStep f64) (param $gain f64) (param $gainStep f64) (result f64)
    (local $i i32) (local $j i32) (local $next i32) (local $address i32) (local $u f64) (local $a f64) (local $b f64)
    (block $end (loop $samples
      (br_if $end (i32.ge_u (local.get $i) (local.get $count)))
      (local.set $j (i32.trunc_f64_u (local.get $pos)))
      (local.set $next (i32.and (i32.add (local.get $j) (i32.const 1)) (local.get $mask)))
      (local.set $u (f64.sub (local.get $pos) (f64.convert_i32_u (local.get $j))))
      (local.set $a (call $sample (i32.const 0) (local.get $j) (local.get $next) (local.get $u)))
      (local.set $b (call $sample (i32.const 32768) (local.get $j) (local.get $next) (local.get $u)))
      (local.set $address (i32.add (i32.const 65536) (i32.shl (local.get $i) (i32.const 3))))
      (f64.store (local.get $address) (f64.add (f64.load (local.get $address)) (f64.mul (local.get $gain) (f64.add (local.get $a) (f64.mul (local.get $mix) (f64.sub (local.get $b) (local.get $a)))))))
      (local.set $pos (f64.add (local.get $pos) (local.get $increment)))
      (if (f64.ge (local.get $pos) (f64.convert_i32_u (i32.add (local.get $mask) (i32.const 1))))
        (then (local.set $pos (f64.sub (local.get $pos) (f64.convert_i32_u (i32.add (local.get $mask) (i32.const 1)))))))
      (local.set $mix (f64.add (local.get $mix) (local.get $mixStep)))
      (local.set $gain (f64.mul (local.get $gain) (local.get $gainStep)))
      (local.set $i (i32.add (local.get $i) (i32.const 1))) (br $samples)))
    (local.get $pos))
  (func (export "copy") (param $count i32) (param $pos f64) (param $increment f64) (param $gain f64) (param $gainStep f64) (result f64)
    (local $i i32) (local $j i32) (local $address i32) (local $sample f64)
    (block $end (loop $samples
      (br_if $end (i32.ge_u (local.get $i) (local.get $count)))
      (local.set $j (i32.trunc_f64_u (local.get $pos)))
      (local.set $sample (call $sample (i32.const 0) (local.get $j) (i32.add (local.get $j) (i32.const 1)) (f64.sub (local.get $pos) (f64.convert_i32_u (local.get $j)))))
      (local.set $address (i32.add (i32.const 65536) (i32.shl (local.get $i) (i32.const 3))))
      (f64.store (local.get $address) (f64.add (f64.load (local.get $address)) (f64.mul (local.get $gain) (local.get $sample))))
      (local.set $pos (f64.add (local.get $pos) (local.get $increment)))
      (local.set $gain (f64.mul (local.get $gain) (local.get $gainStep)))
      (local.set $i (i32.add (local.get $i) (i32.const 1))) (br $samples)))
    (f64.store (i32.const 120000) (local.get $gain)) (local.get $pos))
  (func (export "oscillator") (param $count i32) (param $c f64) (param $gg f64) (param $y f64) (param $previous f64) (param $cp f64) (param $yp f64) (param $pp f64) (param $cm f64) (param $ym f64) (param $pm f64) (param $beating i32)
    (local $i i32) (local $address i32) (local $next f64)
    (block $end (loop $samples
      (br_if $end (i32.ge_u (local.get $i) (local.get $count)))
      (local.set $address (i32.add (i32.const 65536) (i32.shl (local.get $i) (i32.const 3))))
      (if (local.get $beating)
        (then
          (f64.store (local.get $address) (f64.add (f64.add (f64.add (f64.load (local.get $address)) (local.get $y)) (local.get $yp)) (local.get $ym)))
          (local.set $next (f64.sub (f64.mul (local.get $cp) (local.get $yp)) (f64.mul (local.get $gg) (local.get $pp))))
          (local.set $pp (local.get $yp)) (local.set $yp (local.get $next))
          (local.set $next (f64.sub (f64.mul (local.get $cm) (local.get $ym)) (f64.mul (local.get $gg) (local.get $pm))))
          (local.set $pm (local.get $ym)) (local.set $ym (local.get $next)))
        (else (f64.store (local.get $address) (f64.add (f64.load (local.get $address)) (local.get $y)))))
      (local.set $next (f64.sub (f64.mul (local.get $c) (local.get $y)) (f64.mul (local.get $gg) (local.get $previous))))
      (local.set $previous (local.get $y)) (local.set $y (local.get $next))
      (local.set $i (i32.add (local.get $i) (i32.const 1))) (br $samples))))
  (func (export "fft") (param $n i32) (param $sign f64)
    (local $i i32) (local $j i32) (local $size i32) (local $half i32) (local $stride i32) (local $start i32) (local $k i32)
    (local $a i32) (local $b i32) (local $twiddle i32) (local $temp f64) (local $cr f64) (local $ci f64) (local $ar f64) (local $ai f64) (local $br f64) (local $bi f64) (local $tr f64) (local $ti f64)
    (local.set $i (i32.const 1))
    (block $reversed (loop $reverse
      (br_if $reversed (i32.ge_u (local.get $i) (local.get $n)))
      (local.set $j (i32.load (i32.add (i32.const 98304) (i32.shl (local.get $i) (i32.const 2)))))
      (if (i32.lt_u (local.get $i) (local.get $j)) (then
        (local.set $a (i32.shl (local.get $i) (i32.const 3)))
        (local.set $b (i32.shl (local.get $j) (i32.const 3)))
        (local.set $temp (f64.load (local.get $a)))
        (f64.store (local.get $a) (f64.load (local.get $b))) (f64.store (local.get $b) (local.get $temp))
        (local.set $temp (f64.load (i32.add (i32.const 32768) (local.get $a))))
        (f64.store (i32.add (i32.const 32768) (local.get $a)) (f64.load (i32.add (i32.const 32768) (local.get $b))))
        (f64.store (i32.add (i32.const 32768) (local.get $b)) (local.get $temp))))
      (local.set $i (i32.add (local.get $i) (i32.const 1))) (br $reverse)))
    (local.set $size (i32.const 2))
    (block $done (loop $stages
      (br_if $done (i32.gt_u (local.get $size) (local.get $n)))
      (local.set $half (i32.shr_u (local.get $size) (i32.const 1)))
      (local.set $stride (i32.div_u (local.get $n) (local.get $size)))
      (local.set $start (i32.const 0))
      (block $groupsDone (loop $groups
        (br_if $groupsDone (i32.ge_u (local.get $start) (local.get $n)))
        (local.set $k (i32.const 0))
        (block $binsDone (loop $bins
          (br_if $binsDone (i32.ge_u (local.get $k) (local.get $half)))
          (local.set $a (i32.shl (i32.add (local.get $start) (local.get $k)) (i32.const 3)))
          (local.set $b (i32.add (local.get $a) (i32.shl (local.get $half) (i32.const 3))))
          (local.set $twiddle (i32.shl (i32.mul (local.get $k) (local.get $stride)) (i32.const 3)))
          (local.set $cr (f64.load (i32.add (i32.const 65536) (local.get $twiddle))))
          (local.set $ci (f64.mul (local.get $sign) (f64.load (i32.add (i32.const 81920) (local.get $twiddle)))))
          (local.set $ar (f64.load (local.get $a)))
          (local.set $ai (f64.load (i32.add (i32.const 32768) (local.get $a))))
          (local.set $br (f64.load (local.get $b)))
          (local.set $bi (f64.load (i32.add (i32.const 32768) (local.get $b))))
          (local.set $tr (f64.sub (f64.mul (local.get $br) (local.get $cr)) (f64.mul (local.get $bi) (local.get $ci))))
          (local.set $ti (f64.add (f64.mul (local.get $br) (local.get $ci)) (f64.mul (local.get $bi) (local.get $cr))))
          (f64.store (local.get $b) (f64.sub (local.get $ar) (local.get $tr)))
          (f64.store (i32.add (i32.const 32768) (local.get $b)) (f64.sub (local.get $ai) (local.get $ti)))
          (f64.store (local.get $a) (f64.add (local.get $ar) (local.get $tr)))
          (f64.store (i32.add (i32.const 32768) (local.get $a)) (f64.add (local.get $ai) (local.get $ti)))
          (local.set $k (i32.add (local.get $k) (i32.const 1))) (br $bins)))
        (local.set $start (i32.add (local.get $start) (local.get $size))) (br $groups)))
      (local.set $size (i32.shl (local.get $size) (i32.const 1))) (br $stages))))
)
*/
