// SPDX-License-Identifier: Apache-2.0
// What Excel writes beside the period of a date rule ("last week"); `#` is the rule's first cell.
const month = (add: string) =>
  `AND(MONTH(#)=MONTH(EDATE(TODAY(),${add})),YEAR(#)=YEAR(EDATE(TODAY(),${add})))`

const FORMULAS: Readonly<Record<string, string>> = {
  today: 'FLOOR(#,1)=TODAY()',
  yesterday: 'FLOOR(#,1)=TODAY()-1',
  tomorrow: 'FLOOR(#,1)=TODAY()+1',
  last7Days: 'AND(TODAY()-FLOOR(#,1)<=6,FLOOR(#,1)<=TODAY())',
  lastWeek:
    'AND(TODAY()-ROUNDDOWN(#,0)>=(WEEKDAY(TODAY())),TODAY()-ROUNDDOWN(#,0)<(WEEKDAY(TODAY())+7))',
  thisWeek:
    'AND(TODAY()-ROUNDDOWN(#,0)<=WEEKDAY(TODAY())-1,ROUNDDOWN(#,0)-TODAY()<=7-WEEKDAY(TODAY()))',
  nextWeek:
    'AND(ROUNDDOWN(#,0)-TODAY()>(7-WEEKDAY(TODAY())),ROUNDDOWN(#,0)-TODAY()<(15-WEEKDAY(TODAY())))',
  lastMonth: month('0-1'),
  thisMonth: 'AND(MONTH(#)=MONTH(TODAY()),YEAR(#)=YEAR(TODAY()))',
  nextMonth: month('0+1'),
}

export const dateRuleFormula = (period: string | undefined, cell: string): string | undefined =>
  FORMULAS[period ?? '']?.replaceAll('#', () => cell)
