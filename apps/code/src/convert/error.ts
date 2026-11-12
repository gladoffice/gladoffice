// SPDX-License-Identifier: Apache-2.0

/**
 * Why a conversion wrote nothing: the source did not parse (`reason` is the parser's
 * message with its line), or the data does not fit the target.
 */
export class ConvertError extends Error {
  constructor(
    readonly code: 'parse' | 'csvRecords' | 'tomlObject' | 'xmlName',
    readonly params: Record<string, string> = {},
  ) {
    super(params.reason ?? code)
    this.name = 'ConvertError'
  }
}
