// SPDX-License-Identifier: Apache-2.0
// The everyday tools of the Tools page, in its order (docs/spec/tools.md). A tool is
// `<id>/Tool.svelte`, its name `tool_<id>` and its line `about_<id>` (locales/en.ts).
import { CalendarDays, Calculator, Globe, QrCode, Ruler, Timer, Type } from 'lucide'

export const tools = [
  { id: 'calculator', icon: Calculator, load: () => import('./calculator/Tool.svelte') },
  { id: 'qr', icon: QrCode, load: () => import('./qr/Tool.svelte') },
  { id: 'zones', icon: Globe, load: () => import('./zones/Tool.svelte'), wide: true },
  { id: 'timer', icon: Timer, load: () => import('./timer/Tool.svelte') },
  { id: 'dates', icon: CalendarDays, load: () => import('./dates/Tool.svelte'), wide: true },
  { id: 'units', icon: Ruler, load: () => import('./units/Tool.svelte') },
  { id: 'text', icon: Type, load: () => import('./text/Tool.svelte'), wide: true },
] as const

export type Tool = (typeof tools)[number]
export type ToolId = Tool['id']
