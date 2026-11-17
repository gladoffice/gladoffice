<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { i18next } from '@/app/i18n';
  import './view-controls.css';
  let { lang, collapsed, onToggle }: { lang: string; collapsed: boolean; onToggle(): void } =
    $props();
  const t = $derived(i18next.getFixedT(lang));
  const label = $derived(t(collapsed ? 'view.expandRibbon' : 'view.collapseRibbon'));
</script>

<button
  class="pdf-ribbon-toggle"
  type="button"
  aria-label={label}
  title={label}
  aria-expanded={!collapsed}
  aria-controls="pdf-ribbon-panel"
  data-command="ribbon.collapse"
  onclick={onToggle}
>
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"
    ><polyline
      points={collapsed ? '3,5 8,10 13,5' : '3,10 8,5 13,10'}
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
    /></svg
  >
</button>
