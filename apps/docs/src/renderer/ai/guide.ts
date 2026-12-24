// SPDX-License-Identifier: Apache-2.0
/**
 * The Docs agent's `guide` topics (docs/spec/agent-editors.md, Guides and the token
 * budget): the apply_ops reference and the field lists of the tools with long inputs,
 * read on demand instead of riding along with every request. The tools keep their full
 * definitions for validation and for the CLI's `guide docs`; the surface advertises a
 * compact view of the guided ones.
 */
import type { AgentToolDef } from '@gladoffice/platform'
import {
  advertisedTool,
  guideTool,
  readGuide,
  toolTopic,
  type GuideTopic,
} from '@gladoffice/platform/op-catalog'
import { opsGuide } from '@gladoffice/docs-core/ai/protocol'

/** Tools whose fields live in a topic, by topic. */
const TOOL_TOPICS: Record<string, { summary: string; tools: string[] }> = {
  page: {
    summary:
      'set_page_setup, set_design, set_watermark, set_header_footer, insert_section_break, insert_break',
    tools: [
      'set_page_setup',
      'set_design',
      'set_watermark',
      'set_header_footer',
      'insert_section_break',
      'insert_break',
    ],
  },
  references: {
    summary:
      'update_toc, list_sources, add_source, insert_citation, insert_bibliography, mark_index_entry, insert_index',
    tools: [
      'update_toc',
      'list_sources',
      'add_source',
      'insert_citation',
      'insert_bibliography',
      'mark_index_entry',
      'insert_index',
    ],
  },
  styles: { summary: 'define_style', tools: ['define_style'] },
  objects: {
    summary:
      'insert_text_box, insert_picture, replace_picture, crop_picture, insert_chart, edit_chart, insert_smart_art, edit_smart_art',
    tools: [
      'insert_text_box',
      'insert_picture',
      'replace_picture',
      'crop_picture',
      'insert_chart',
      'edit_chart',
      'insert_smart_art',
      'edit_smart_art',
    ],
  },
  review: {
    summary: 'track, accept and reject changes, comments, footnotes and endnotes',
    tools: [
      'set_track_changes',
      'accept_changes',
      'reject_changes',
      'add_comment',
      'reply_comment',
      'resolve_comment',
      'edit_comment',
      'delete_comment',
      'insert_footnote',
      'insert_endnote',
      'edit_note',
      'delete_note',
    ],
  },
}

const TOPIC_OF = new Map(
  Object.entries(TOOL_TOPICS).flatMap(([topic, { tools }]) => tools.map((name) => [name, topic])),
)

const OPS_TOPIC: GuideTopic = {
  name: 'ops',
  summary: 'every apply_ops op with its fields, targets, recipes and known mistakes',
  text: opsGuide,
}

/** The topics for the offered tools: `ops` with apply_ops, a tool topic when one of its tools is offered. */
function docsGuideTopics(offered: readonly AgentToolDef[]): GuideTopic[] {
  const names = new Set(offered.map((tool) => tool.name))
  const topics: GuideTopic[] = names.has('apply_ops') ? [OPS_TOPIC] : []
  for (const [name, { summary, tools }] of Object.entries(TOOL_TOPICS)) {
    const listed = offered.filter((tool) => tools.includes(tool.name))
    if (listed.length) topics.push(toolTopic(name, summary, listed))
  }
  return topics
}

/** The offered tools as the model sees them, the guide tool first. */
export function advertiseDocsTools(offered: readonly AgentToolDef[]): AgentToolDef[] {
  const topics = docsGuideTopics(offered)
  return [
    ...(topics.length ? [guideTool(topics)] : []),
    ...offered.map((tool) => {
      const topic = TOPIC_OF.get(tool.name)
      return topic ? advertisedTool(tool, topic) : tool
    }),
  ]
}

export function readDocsGuide(offered: readonly AgentToolDef[], input: Record<string, unknown>) {
  return readGuide(docsGuideTopics(offered), input)
}
