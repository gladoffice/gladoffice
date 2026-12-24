// SPDX-License-Identifier: Apache-2.0
import { agentGateContract } from '../../platform/tests/agent-gate-contract'
import { createSceneAgentSurface } from '../src/agent/index'
import { SceneDoc, sceneEdits } from '../src/doc/index'

agentGateContract('3D', async () => {
  const doc = SceneDoc.create()
  await doc.apply([{ op: 'add', id: 'mine', node: { kind: 'group' } }])
  let n = 0
  let shell = 0
  const edits = sceneEdits(doc, { onEdit: (rev) => (shell = rev), onDirty() {} })
  const surface = createSceneAgentSurface(doc, { edits })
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
    content: () => doc.stepId,
    edit: () => ({
      name: 'model3d_apply',
      input: { ops: [{ op: 'add', node: { kind: 'group' } }] },
    }),
    fails: () => ({
      name: 'model3d_apply',
      input: {
        ops: [
          { op: 'add', node: { kind: 'group' } },
          { op: 'remove', id: 'none' },
        ],
      },
    }),
    read: { name: 'model3d_read', input: {} },
    idle: { 'an edit of nothing': () => doc.apply([]) },
    dispose: () => surface.dispose(),
  }
})
