// SPDX-License-Identifier: Apache-2.0
// The part of the engine's bindings that src/engine.ts uses.
interface Freed {
  delete(): void
}
interface Memory extends Freed {
  getByteArrayView(): Uint8Array
}
interface List<T> extends Freed {
  push_back(item: T): void
  size(): number
  get(index: number): T
}
type Model = Freed
type Options = List<{ qualityScores: boolean; alignment: boolean; html: boolean }>
type Responses = List<Freed & { getTranslatedText(): string }>

export interface Bergamot {
  AlignedMemory: new (size: number, alignment: number) => Memory
  AlignedMemoryList: new () => List<Memory>
  VectorString: new () => List<string>
  VectorResponseOptions: new () => Options
  TranslationModel: new (
    from: string,
    to: string,
    config: string,
    model: Memory,
    shortlist: Memory | null,
    vocabularies: List<Memory>,
    quality: null,
  ) => Model
  BlockingService: new (config: { cacheSize: number }) => {
    translate(model: Model, texts: List<string>, options: Options): Responses
    translateViaPivoting(
      first: Model,
      second: Model,
      texts: List<string>,
      options: Options,
    ): Responses
  }
}

export function loadBergamot(module: {
  INITIAL_MEMORY: number
  wasmBinary: Uint8Array
  print(line: string): void
  printErr(line: string): void
  onAbort(reason: unknown): void
  onRuntimeInitialized(): void
  /** Emscripten's hook of the engine: how a text is cut into sentences */
  getOrCreateSentenceSegmenter(lang: string): {
    segment(text: string): Iterable<{ segment: string }>
  }
}): Bergamot
