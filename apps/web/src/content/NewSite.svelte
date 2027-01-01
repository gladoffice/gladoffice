<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Framework } from '@gladoffice/platform/github-place'
  import Choice from './Choice.svelte'
  import { t } from './strings'

  /** A website made here, from a template or blank (docs/spec/site-content.md, 1, A) */
  let project = $state<Framework>('astro')
</script>

<div class="new" data-content-new-site>
  <Choice
    label={t('builtWith')}
    options={[
      { value: 'astro', title: 'Astro', about: t('astroAbout'), mark: t('recommended') },
      { value: 'hugo', title: 'Hugo', about: t('hugoAbout') },
    ]}
    bind:value={project}
  />
  <div class="ways">
    <a class="button primary" href="#/templates?category=website&project={project}"
      >{t('chooseTemplate')}</a
    >
    <a class="button" href="#/new/site?project={project}" data-opens-document>{t('blankSite')}</a>
  </div>
  <p class="note">{t('newSiteNext')}</p>
</div>

<style>
  .new {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
  .ways {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
  }
  .note {
    margin: 0;
  }
</style>
