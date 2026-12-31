<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
  import { svgSamples } from '../../host/capabilities'
  import { t } from '../../i18n'
  import type { GroupElement } from '../../types'
  import { motionOf, motionParts, setAssetMotion, type AssetMotion } from '../../utils/assetMotion'
  import { GHOST_BTN } from './shared'

  /**
   * The ready motions of a placed library drawing (docs/spec/svg-asset-library.md, 10, The
   * Motion menu); nothing for a drawing without any. Its file is fetched when the menu first
   * opens, never on selection.
   */
  let {
    group,
    edit,
  }: {
    group: GroupElement
    /** changes the group in the document, one undo step */
    edit: (change: (group: GroupElement) => void) => void
  } = $props()

  const RIG_MOTIONS: Record<string, string> = {
    idle: 'Idle|character motion',
    walk: 'Walk|character motion',
    run: 'Run|character motion',
    wave: 'Wave|character motion',
    sit: 'Sit|character motion',
    jump: 'Jump|character motion',
    talk: 'Talk|character motion',
  }
  const assetId = $derived(group.assetId ?? '')
  const rig = $derived(group.assetRig?.id)
  const nameOf = (id: string) =>
    rig !== 'parts' && RIG_MOTIONS[id]
      ? t(RIG_MOTIONS[id])
      : (id[0]!.toUpperCase() + id.slice(1)).replaceAll('-', ' ')

  type Source = { id: string; name: string; url: string; motions: string[] }
  const sourceOf = (id: string): Promise<Source | null> =>
    svgSamples().then(
      (samples) => samples.svgLibraryAsset(id),
      () => null,
    )

  /** bakes the motions for the parts as they are now, once the drawing's file is here */
  let bake = $state.raw<((parts: GroupElement[]) => AssetMotion[]) | null>(null)
  let failed = $state(false)
  const motions = $derived(bake?.(motionParts(group)) ?? [])

  // once per selection: the open list reads its options again after a failure, which would
  // otherwise fetch without end
  let asked = false
  async function load(source: Source) {
    if (asked) return
    asked = true
    try {
      const [{ assetMotions }, samples] = await Promise.all([
        import('../../media/svg-asset-motion'),
        svgSamples(),
      ])
      const { bytes } = await samples.fetchSvgAsset(source)
      const svg = new TextDecoder().decode(bytes)
      bake = (parts) => assetMotions(svg, parts)
    } catch {
      failed = true
    }
  }

  function options(source: Source) {
    void load(source)
    const note = failed ? t('Could not load motions') : bake ? '' : t('Loading motions…')
    return [
      { value: '', label: t('None') },
      ...motions.map(({ id }) => ({ value: id, label: nameOf(id) })),
      ...(note ? [{ value: '?', label: note, disabled: true }] : []),
    ]
  }

  function pick(id: string) {
    if (id === motionOf(group, motions)) return
    const motion = motions.find((m) => m.id === id)
    edit((g) => setAssetMotion(g, motion))
  }
</script>

{#await sourceOf(assetId) then source}
  {#if source && (rig !== 'parts' || source.motions.length)}
    <div class="motion gladoffice-form" data-asset-motion>
      <MenuSelect
        label={t('Motion')}
        className={GHOST_BTN}
        command="toolbar.context.Motion"
        value={motionOf(group, motions) ?? '?'}
        emptyIsOption
        options={() => options(source)}
        onPick={pick}>{t('Motion')}</MenuSelect
      >
    </div>
  {/if}
{/await}

<style>
  .motion {
    display: flex;
    flex-shrink: 0;
  }
</style>
