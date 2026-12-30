// SPDX-License-Identifier: Apache-2.0
// The in-app assistant's project tools (docs/spec/editors/code-text.md, Project folder), through
// the same core as the panel and the CLI. A write is staged in the file's tab as an unsaved,
// undoable edit; the user saves it, as with the assistant's edits to the open file.
import type { AgentToolCall, AgentToolCapability, ToolExecution } from '@gladoffice/platform'
import type { ProjectFiles } from './files.svelte'
import { listProject, ProjectError } from './project'

export interface ProjectHost {
  /** the open project */
  project(): ProjectFiles | null
}

const PATH = { type: 'string', description: 'path in the project folder, a/b.ts' }

export const PROJECT_TOOL_NAMES = ['text_list', 'text_project_read', 'text_project_write']

export function projectTools(): AgentToolCapability[] {
  return [
    {
      tool: {
        name: 'text_list',
        description:
          'One level of the project folder open in the Project panel, folders first; skips hidden names and node_modules.',
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'subfolder, a/b' } },
        },
      },
      effect: 'read',
    },
    {
      tool: {
        name: 'text_project_read',
        description:
          'A UTF-8 text file of the open project folder (at most 5 MB), with the unsaved edits of its tab.',
        inputSchema: { type: 'object', properties: { path: PATH }, required: ['path'] },
      },
      effect: 'read',
    },
    {
      tool: {
        name: 'text_project_write',
        description:
          'Replace a text file of the open project folder (a new file when it is not there): the text goes into its tab as an unsaved, undoable edit the user saves. Read a file that is there first: refused over a text you have not read.',
        inputSchema: {
          type: 'object',
          properties: { path: PATH, text: { type: 'string' } },
          required: ['path', 'text'],
        },
      },
      effect: 'edit',
    },
  ]
}

const failed = (output: string): ToolExecution => ({ output, isError: true, summary: output })

export async function runProjectTool(
  host: ProjectHost | undefined,
  call: AgentToolCall,
): Promise<ToolExecution> {
  const project = host?.project()
  if (!project) return failed('No project folder is open: the user opens one in the Project panel.')
  const path = typeof call.input.path === 'string' ? call.input.path : ''
  // the desktop app grants no hidden file; the assistant reaches none in a browser either
  if (path.split('/').some((part) => part.startsWith('.'))) return failed(`${path}: bad-path`)
  try {
    if (call.name === 'text_list') {
      const { entries, hidden } = await project.run(() => listProject(project.root, path))
      const shown = entries.filter((e) => !e.name.startsWith('.'))
      const lines = shown.map((e) => (e.kind === 'directory' ? `${e.path}/` : e.path))
      if (hidden) lines.push(`(${hidden} more not listed)`)
      return {
        output: lines.join('\n') || '(empty folder)',
        summary: `Listed ${path || project.root.name}`,
      }
    }
    if (call.name === 'text_project_read')
      return { output: await project.read(path), summary: `Read ${path}` }
    if (typeof call.input.text !== 'string') return failed('text must be a string')
    await project.stage(path, call.input.text)
    return {
      output: `${path}: staged in its tab, unsaved`,
      summary: `Edited ${path}`,
      mutated: true,
    }
  } catch (error) {
    if (error instanceof ProjectError)
      return failed(
        `${path}: ${error.code === 'changed' ? 'not the text you last read; read it, then write' : error.code}`,
      )
    throw error
  }
}
