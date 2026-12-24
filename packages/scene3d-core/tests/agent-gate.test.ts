// SPDX-License-Identifier: Apache-2.0
import { Group } from 'three'
import { agentGateContract } from '../../platform/tests/agent-gate-contract'
import { createSceneAgentSurface } from '../src/agent/index'
import { SceneDoc, sceneEdits } from '../src/doc/index'

agentGateContract('3D', async () => {
  // a model that takes a moment to build, as one of the library does
  const buildRecipe = async () => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    return new Group()
  }
  const doc = SceneDoc.create({ buildRecipe })
  await doc.apply([{ op: 'add', id: 'mine', node: { kind: 'group' } }])
  let n = 0
  let shell = 0
  const edits = sceneEdits(doc, { onEdit: (rev) => (shell = rev), onDirty() {} })
  const surface = createSceneAgentSurface(doc, { edits })
  const apply = (...ops: object[]) => ({ name: 'model3d_apply', input: { ops } })
  const group = { op: 'add', node: { kind: 'group' } }
  const tree = { op: 'add', node: { kind: 'recipe', recipe: { name: 'Tree', parts: [] } } }
  return {
    surface,
    shell: () => shell,
    takeBack: () => doc.undo(),
    async person(n) {
      await doc.apply([{ op: 'add', id: `p${n}`, node: { kind: 'group', name: `typed ${n}` } }])
      return `p${n}`
    },
    kept: () => !!doc.node('p1'),
    others: {
      'a node moved': async () => {
        await doc.apply([{ op: 'transform', id: 'mine', position: [++n, 0, 0] }])
        return 'mine'
      },
    },
    slow: {
      name: 'model3d_apply',
      input: { ops: Array.from({ length: 30 }, () => ({ op: 'add', node: { kind: 'group' } })) },
    },
    waits: { 'a model that is built after another node': () => apply(group, tree) },
    content: () => doc.stepId,
    edit: () => apply(group),
    fails: () => apply(group, { op: 'remove', id: 'none' }),
    failsWaiting: () => apply(group, tree, { op: 'remove', id: 'none' }),
    read: { name: 'model3d_read', input: {} },
    idle: { 'an edit of nothing': () => doc.apply([]) },
    dispose: () => surface.dispose(),
  }
})
