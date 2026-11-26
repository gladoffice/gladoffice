// SPDX-License-Identifier: Apache-2.0
/**
 * What the equation dialogs say about LaTeX they cannot read (docs/spec/equations.md, Error
 * messages): the English source. {name} is a command, environment or character exactly as
 * typed (\frac, matrix, {); {n} is the character's position in the formula, from 1.
 */
export const en = {
  /** no place known */
  unreadable: 'This formula cannot be read. Check the LaTeX.',
  unknownCommand: 'Unknown command “{name}” at character {n}.',
  unknownEnvironment: 'Unknown environment “{name}” at character {n}.',
  /** an opening {, [ or \left that is never closed */
  missingClose: '“{name}” at character {n} is never closed.',
  /** a closing }, \right or \end with nothing open to close */
  unmatchedClose: '“{name}” at character {n} has nothing to close.',
  missingArgument: '“{name}” at character {n} needs an argument.',
  /** \begin{name} without its \end{name} */
  missingEnd: 'The “{name}” environment at character {n} is never ended.',
  badDelimiter: '“{name}” at character {n} cannot be used as a bracket.',
  unexpected: 'Unexpected “{name}” at character {n}.',
}
