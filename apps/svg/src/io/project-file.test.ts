import { describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import { deserializeProject, serializeProject } from './project-file'

describe('project files', () => {
  it('serializes and restores a complete versioned project', () => {
    const project = createDefaultProject()
    const serialized = serializeProject(project)
    const restored = deserializeProject(serialized)
    expect(restored.warnings).toEqual([])
    expect(JSON.parse(serializeProject(restored.project))).toEqual(JSON.parse(serialized))
  })

  it('drops and warns for unknown fields', () => {
    const project = createDefaultProject()
    const value = JSON.parse(serializeProject(project)) as Record<string, unknown>
    value.futureProjectSetting = true
    const nodes = value.nodes as Record<string, Record<string, unknown>>
    nodes[project.rootIds[0]].futureNodeSetting = 'future'

    const restored = deserializeProject(JSON.stringify(value))
    expect(restored.warnings).toHaveLength(2)
    expect(restored.warnings.every((warning) => warning.includes('Ignored unknown field'))).toBe(true)
    expect('futureProjectSetting' in restored.project).toBe(false)
    expect('futureNodeSetting' in restored.project.nodes[project.rootIds[0]]).toBe(false)
  })

  it('throws friendly errors for corrupt JSON and wrong shapes', () => {
    expect(() => deserializeProject('{broken')).toThrow('Unable to open project: the file is not valid JSON.')
    expect(() => deserializeProject('[]')).toThrow(/Unable to open project/)
    expect(() => deserializeProject('{"version":2}')).toThrow(/version/)
    expect(() => deserializeProject('{"version":1}')).toThrow(/Unable to open project/)
  })
})
