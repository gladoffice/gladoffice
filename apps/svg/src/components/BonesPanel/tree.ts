// SPDX-License-Identifier: Apache-2.0
// The bone tree as the panels list it: parents before children, in `boneOrder`.
import { orderedBoneIds } from '../../bones/pose'
import type { Bone, BoneId, Project } from '../../model/types'

export interface BoneEntry {
  bone: Bone
  depth: number
}

/** Every bone once, depth first; a bone whose parent is missing is a root. */
export function boneEntries(project: Project): BoneEntry[] {
  const bones = project.bones ?? {}
  const order = orderedBoneIds(project)
  const children = new Map<BoneId | null, BoneId[]>()
  for (const id of order) {
    const parentId = bones[id].parentId
    const key = parentId && bones[parentId] ? parentId : null
    children.set(key, [...(children.get(key) ?? []), id])
  }
  const entries: BoneEntry[] = []
  const seen = new Set<BoneId>()
  const visit = (id: BoneId, depth: number) => {
    if (seen.has(id)) return
    seen.add(id)
    entries.push({ bone: bones[id], depth })
    for (const child of children.get(id) ?? []) visit(child, depth + 1)
  }
  for (const id of children.get(null) ?? []) visit(id, 0)
  // a parent cycle has no root: list what is left at the top level
  for (const id of order) visit(id, 0)
  return entries
}

/** A bone's name indented by its depth, for the Bone dropdowns and menus. */
export function indentedName(entry: BoneEntry): string {
  return `${'   '.repeat(entry.depth)}${entry.bone.name}`
}
