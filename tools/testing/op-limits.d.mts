// SPDX-License-Identifier: Apache-2.0
type Schema = Record<string, unknown>
type Known = (name: string, schema: Schema) => unknown
export declare function smallest(schema: Schema, known?: Known, name?: string): unknown
export declare function limitOps(
  schema: Schema,
  known?: Known,
  more?: Record<string, unknown>,
): Record<string, unknown>[]
