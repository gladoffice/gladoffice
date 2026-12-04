// SPDX-License-Identifier: Apache-2.0
// The design catalog's op groups, in guide order (docs/spec/agent-editors.md): the guide
// topics and the in-app design_apply description follow them. design-ops.ts checks every
// name against its op schemas; the registered groups (video, bulk create) come after them.
import { MORE_GROUPS, MORE_TABLE_OPS } from './more-ops'

export const DESIGN_OP_GROUPS = [
  {
    name: 'elements',
    summary: 'add, change and remove elements',
    ops: [
      'addElement',
      'addEmbed',
      'addModel3d',
      'setModel3dCamera',
      'setModel3dInteractive',
      'addNumberInput',
      'addResult',
      'setInteractive',
      'addFormControl',
      'setFormControl',
      'updateElement',
      'removeElement',
      'setText',
      'setRichText',
      'setFill',
      'move',
      'resize',
    ],
  },
  {
    name: 'arrange',
    summary: 'z-order, group, align, distribute, rows, columns, grids',
    ops: [
      'reorderElement',
      'groupElements',
      'ungroupElement',
      'fixPositions',
      'alignElements',
      'distributeElements',
      'arrange',
    ],
  },
  {
    name: 'layout',
    summary: 'auto layout and breakpoints (websites, apps)',
    ops: ['setAutoLayout', 'setSizing', 'setConstraints', 'setBreakpoint', 'makePageResponsive'],
  },
  {
    name: 'format',
    summary: 'effects, picture fill, links and shades',
    ops: ['setEffects', 'setGrain', 'setImageFill', 'setLink', 'makeRamp'],
  },
  {
    name: 'tables',
    summary: 'tables and charts',
    ops: [
      'addTable',
      'setTableCell',
      'tableStructure',
      'tableMerge',
      'setTableStyle',
      'addChart',
      'setChartData',
      ...MORE_TABLE_OPS,
    ],
  },
  {
    name: 'animation',
    summary: 'animations and transitions',
    ops: ['addAnimation', 'setAnimation', 'removeAnimation', 'reorderAnimation', 'setTransition'],
  },
  {
    name: 'pages',
    summary: 'pages: add, copy, remove, move, hide, roles, posts, notes, layout, background, size',
    ops: [
      'addPage',
      'setPage',
      'removePage',
      'moveSlide',
      'setHidden',
      'setNotes',
      'setSlideLayout',
      'setBackground',
      'resizeDocument',
    ],
  },
  {
    name: 'document',
    summary: 'name, theme, find and replace, header and footer, sections, slide show settings',
    ops: [
      'renameDocument',
      'setSiteSettings',
      'applyTheme',
      'importDesignMd',
      'findReplace',
      'applyHeaderFooter',
      'addSection',
      'renameSection',
      'removeSection',
      'moveSection',
      'setShowSettings',
    ],
  },
  { name: 'content', summary: 'template placeholders', ops: ['fillFields'] },
  ...MORE_GROUPS,
  {
    name: 'masters',
    summary: 'slide master and layouts',
    ops: ['editMasters', 'addLayout', 'renameLayout', 'removeLayout'],
  },
] as const
