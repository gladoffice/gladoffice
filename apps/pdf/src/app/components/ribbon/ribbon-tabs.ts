// SPDX-License-Identifier: Apache-2.0
/** The PDF ribbon's tabs in order and what each one draws (docs/spec/editors.md, PDF ribbon). */
import type { Component } from 'svelte';
import type { RibbonTab } from '@/app/stores/viewStore';
import HomeTab from './tabs/HomeTab.svelte';
import ConvertTab from './tabs/ConvertTab.svelte';
import ReviewTab from './tabs/ReviewTab.svelte';
import FormsTab from './tabs/FormsTab.svelte';
import ProtectTab from './tabs/ProtectTab.svelte';
import PagesTab from './tabs/PagesTab.svelte';
import EditTab from './tabs/EditTab.svelte';

export const TABS: readonly RibbonTab[] = [
  'home',
  'pages',
  'convert',
  'edit',
  'review',
  'forms',
  'protect',
];

export const CONTENT: Record<RibbonTab, Component> = {
  home: HomeTab,
  pages: PagesTab,
  convert: ConvertTab,
  edit: EditTab,
  review: ReviewTab,
  forms: FormsTab,
  protect: ProtectTab,
};
