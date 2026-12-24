// SPDX-License-Identifier: Apache-2.0
import { agentGateContract } from '../../platform/tests/agent-gate-contract'
import { createSceneAgentSurface } from '../src/agent/index'
import { SceneDoc } from '../src/doc/index'

agentGateContract(
  '3D',
  () => {
    const doc = SceneDoc.create()
    const surface = createSceneAgentSurface(doc)
    return {
      surface,
      async person(n) {
        await doc.apply([{ op: 'add', id: `p${n}`, node: { kind: 'group', name: `typed ${n}` } }])
        return `typed ${n}`
      },
      content: () => doc.stepId,
      edit: () => ({
        name: 'model3d_apply',
        input: { ops: [{ op: 'add', node: { kind: 'group' } }] },
      }),
      read: { name: 'model3d_read', input: {} },
      idle: { 'an edit of nothing': () => doc.apply([]) },
      dispose: () => surface.dispose(),
    }
  },
  { names: false },
)
