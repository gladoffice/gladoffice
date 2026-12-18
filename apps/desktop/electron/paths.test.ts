// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { comparable, within } from './paths'

it('Windows paths compare without letter case, by drive or share, with either slash', () => {
  const inside = (child: string, folder: string) => within(child, folder, 'win32')
  const data = 'C:\\Users\\Tom\\AppData\\Roaming\\GladOffice'
  expect(inside(`${data}\\keys.json`, data.toLowerCase())).toBe(true)
  expect(inside('C:/users/Tom/Documents/a.docx', 'C:\\Users\\Tom\\')).toBe(true)
  expect(inside('C:\\Users\\Tom', 'C:\\Users\\Tom\\\\')).toBe(true)
  expect(inside('C:\\Users\\Tomas\\a.docx', 'C:\\Users\\Tom'), 'a longer name').toBe(false)
  expect(inside('D:\\Users\\Tom\\a.docx', 'C:\\Users\\Tom'), 'another drive').toBe(false)
  expect(inside('D:\\a.docx', 'd:\\')).toBe(true)
  expect(inside('\\\\server\\share\\team\\a.docx', '\\\\SERVER\\Share')).toBe(true)
  expect(inside('//server/share/team/a.docx', '\\\\server\\share\\team\\')).toBe(true)
  expect(inside('\\\\server\\other\\a.docx', '\\\\server\\share')).toBe(false)
  expect(inside('C:\\Users\\Tom\\..\\Ann\\a.docx', 'C:\\Users\\Tom')).toBe(false)
  // a root keeps its separator; a folder loses its trailing one
  expect(comparable('C:/', 'win32')).toBe('c:\\')
  expect(comparable('\\\\Server\\Share', 'win32')).toBe('\\\\server\\share\\')
  expect(comparable('C:/USERS/Tom/', 'win32')).toBe('c:\\users\\tom')
  // the long form a resolution can answer
  expect(inside('\\\\?\\C:\\Users\\Tom\\a.docx', 'C:\\Users\\Tom')).toBe(true)
  expect(comparable('\\\\?\\UNC\\server\\share', 'win32')).toBe('\\\\server\\share\\')
})

it('macOS paths compare without letter case, Linux paths with it', () => {
  const support = '/Users/tom/Library/Application Support/GladOffice'
  const given = '/users/Tom/library/application support/gladoffice/x'
  expect(within(given, support, 'darwin')).toBe(true)
  expect(within(given, support, 'linux')).toBe(false)
  // a name typed with a composed á, one from the disk with a and a combining accent
  expect(within('/Users/ágnes/Library/x', '/Users/ágnes/Library', 'darwin')).toBe(true)
  expect(within('/home/tom/GladOffice/x', '/home/tom/GladOffice/', 'linux')).toBe(true)
  expect(within('/home/tom/GladOffice2', '/home/tom/GladOffice', 'linux')).toBe(false)
  expect(within('/anything', '/', 'linux')).toBe(true)
  // a backslash is a letter of a name there, never a separator
  expect(within('/home/tom\\x', '/home/tom', 'linux')).toBe(false)
  expect(comparable('/', 'darwin')).toBe('/')
})
