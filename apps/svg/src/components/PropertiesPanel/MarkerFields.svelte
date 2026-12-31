<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Start and end markers of the selected lines, paths and polygons (docs/spec/svg-effects.md, Markers). -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { MARKER_KINDS } from '../../model/markers'
  import type { MarkerKind, SceneNode } from '../../model/types'
  import { forAll, SetNodePropsCommand } from '../../store/commands'
  import { getEditor } from '../../store/editor.svelte'
  import '../../i18n/en-late'

  let { nodes }: { nodes: SceneNode[] } = $props()
  const uid = $props.id()

  const editor = getEditor()
  const { t } = editor
  const ENDS = [
    { field: 'markerStart', labelKey: 'props.markerStart' },
    { field: 'markerEnd', labelKey: 'props.markerEnd' },
  ] as const
  const kindKey = (kind: MarkerKind) => `props.marker.${kind}` as const

  function change(field: 'markerStart' | 'markerEnd', value: string) {
    const command = SetNodePropsCommand(
      nodes.map((node) => node.id),
      forAll({ [field]: value === 'none' ? undefined : (value as MarkerKind) }),
    )
    command.label = 'Set marker'
    editor.document.execute(command)
  }
</script>

{#each ENDS as { field, labelKey } (field)}
  <div class="wide-property-field">
    <span id="{uid}-{field}">{t(labelKey)}</span>
    <Select
      value={nodes[0]?.[field] ?? 'none'}
      labelledby="{uid}-{field}"
      options={[
        { value: 'none', label: t('props.marker.none') },
        ...MARKER_KINDS.map((kind) => ({ value: kind, label: t(kindKey(kind)) })),
      ]}
      onchange={(event) => change(field, event.currentTarget.value)}
    />
  </div>
{/each}
