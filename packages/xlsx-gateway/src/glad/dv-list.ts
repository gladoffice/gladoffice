// SPDX-License-Identifier: Apache-2.0
/** A dropdown list's choices as Excel holds them (docs/spec/sheets-agent.md, Data validation). */

/** Excel's limit for the choices together: it repairs a longer list away when the file opens */
export const DV_LIST_MAX = 255

/** Commas separate the choices, and a source that starts with =, spaces dropped, is a formula. */
export const isListChoice = (choice: string): boolean => !/,|^\s*=/.test(choice)

/** The choices of a list typed in the Data Validation panel, which Univer keeps as JSON; else null. */
export function typedChoices(source: string): string[] | null {
  if (!source.startsWith('[')) return null
  try {
    const choices: unknown = JSON.parse(source)
    return Array.isArray(choices) && choices.every((choice) => typeof choice === 'string')
      ? choices.filter(Boolean)
      : null
  } catch {
    return null
  }
}

/** A list rule's source with typed choices as Excel's `a,b`; null where Excel cannot hold them. */
export function dvListText(source: string): string | null {
  const choices = typedChoices(source)
  if (!choices) return source
  const text = choices.join(',')
  return choices.every(isListChoice) && text.length <= DV_LIST_MAX ? text : null
}

/** `a,b` a person or a file gave, for Univer: it takes a text that looks like its JSON for JSON. */
export const univerListText = (text: string): string =>
  typedChoices(text) ? JSON.stringify(text.split(',')) : text

/** `a,b` for the file. Readers drop the space, which tells a text from an older version's JSON
 * and the choices 1 and 0 from a checkbox. */
export const fileListText = (text: string): string =>
  typedChoices(text) || text === '1,0' ? ` ${text}` : text
