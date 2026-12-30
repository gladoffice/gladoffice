// SPDX-License-Identifier: Apache-2.0
// patches/@univerjs%2Fdocs-ui: docs/spec/editors/spreadsheet.md, Text committed in one step
import {
  ICommandService,
  IUniverInstanceService,
  RedoCommand,
  UndoCommand,
  Univer,
  UniverInstanceType,
  type DocumentDataModel,
} from '@univerjs/core'
import {
  DocSelectionManagerService,
  DocSkeletonManagerService,
  DocStateEmitService,
  RichTextEditingMutation,
} from '@univerjs/docs'
import {
  DocIMEInputManagerService,
  DocSelectionRenderService,
  DocStateChangeManagerService,
  IMEInputCommand,
  InsertCommand,
  UniverDocsUIPlugin,
} from '@univerjs/docs-ui'
import { IRenderManagerService } from '@univerjs/engine-render'
import { Subject } from 'rxjs'
import { afterEach, expect, it } from 'vitest'

type Range = { startOffset: number; endOffset: number; collapsed: boolean }
type Constructed = new (...args: unknown[]) => { dispose(): void }

const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach((dispose) => dispose()))

/** The classes Univer keeps to itself, from the lists its plugin registers. */
function privateClasses(): Record<string, Constructed> {
  const found: Record<string, Constructed> = {}
  const add = ([part]: [Constructed & { name: string }]) => (found[part.name] = part)
  const plugin = UniverDocsUIPlugin.prototype as unknown as {
    _initRenderModules(): void
    _initDependencies(injector: object): void
  }
  const registerRenderModule = (_type: unknown, module: Parameters<typeof add>[0]) => add(module)
  plugin._initRenderModules.call({ _renderManagerSrv: { registerRenderModule } })
  plugin._initDependencies.call({ _config: {} }, { add })
  return found
}

/** Univer's document, commands, undo and input controllers; only drawing is left out. */
function cell(text: string, caret = text.length) {
  const univer = new Univer()
  const injector = univer.__getInjector()
  const doc = univer.createUnit<object, DocumentDataModel>(UniverInstanceType.UNIVER_DOC, {
    id: 'cell',
    documentStyle: {},
    body: { dataStream: `${text}\r\n`, paragraphs: [{ startIndex: text.length }] },
  })
  let range: Range = { startOffset: caret, endOffset: caret, collapsed: true }
  const events = Object.fromEntries(
    ['Compositionstart', 'Compositionupdate', 'Compositionend', 'Input'].map((name) => [
      name,
      new Subject<object>(),
    ]),
  )
  const selection = Object.fromEntries(
    Object.entries(events).map(([name, subject]) => [`on${name}$`, subject]),
  )
  const ime = new DocIMEInputManagerService({} as never)
  const skeletons = { getSkeleton: () => ({}), getViewModel: () => ({ reset() {} }) }
  const parts = new Map<unknown, unknown>([
    [DocIMEInputManagerService, ime],
    [DocSkeletonManagerService, skeletons],
    [DocSelectionRenderService, selection],
  ])
  const { DocIMEInputController, DocInputController, DocMenuStyleService } = privateClasses()
  const styles = { getDefaultStyle: () => ({}), getStyleCache: () => null }
  injector.add([
    IRenderManagerService,
    { useValue: { getRenderById: () => ({ with: (part: unknown) => parts.get(part) }) } as never },
  ])
  injector.add([DocMenuStyleService!, { useValue: styles as never }])
  injector.add([
    DocSelectionManagerService,
    {
      useValue: {
        getDocRanges: () => [range],
        getActiveTextRange: () => range,
        replaceDocRanges: ([next]: Range[]) => (range = next!),
      } as never,
    },
  ])
  injector.add([DocStateEmitService])
  injector.add([DocStateChangeManagerService])
  injector.get(DocStateChangeManagerService)
  const commands = injector.get(ICommandService)
  for (const command of [RichTextEditingMutation, IMEInputCommand, InsertCommand])
    commands.registerCommand(command)
  injector.get(IUniverInstanceService).focusUnit('cell')

  const context = { unitId: 'cell', unit: doc }
  const emits = injector.get(DocStateEmitService)
  const controllers = [
    new DocIMEInputController!(context, selection, ime, skeletons, emits, commands),
    new DocInputController!(context, selection, skeletons, commands, styles),
  ]
  cleanup.push(() => {
    controllers.forEach((controller) => controller.dispose())
    univer.dispose()
  })

  const send = (name: string, data: string, content = '') =>
    events[name]!.next({ event: { type: name.toLowerCase(), data }, content, activeRange: range })
  const settle = () => new Promise((resolve) => setTimeout(resolve))
  return {
    settle,
    text: () => doc.getBody()!.dataStream.slice(0, -2),
    caret: () => range.startOffset,
    type: async (key: string) => {
      send('Input', key, key)
      await settle()
    },
    /** Firefox's events; `inOneTask` leaves the page no moment between them. */
    compose: async (updates: string[], committed: string, inOneTask = false) => {
      const steps: [string, string][] = [
        ['Compositionstart', ''],
        ...updates.map((update): [string, string] => ['Compositionupdate', update]),
        ['Compositionend', committed],
        // Firefox sends one more input event after the end; its text is already in the cell
        ['Input', committed],
      ]
      for (const [name, data] of steps) {
        send(name, data)
        if (!inOneTask) await settle()
      }
      if (inOneTask) await settle()
    },
    undo: () => commands.executeCommand(UndoCommand.id),
    redo: () => commands.executeCommand(RedoCommand.id),
  }
}

it('text committed in one step enters the cell once, before what is typed next', async () => {
  const { compose, type, text } = cell('')
  await compose(['£'], '£', true)
  await type('5')
  await type('0')
  expect(text()).toBe('£50')
})

it('text committed in one step goes where the caret is, and Undo takes it out', async () => {
  const { compose, text, caret, undo, redo } = cell('ab', 1)
  await compose(['中文'], '中文', true)
  expect(text()).toBe('a中文b')
  await undo()
  expect(text()).toBe('ab')
  await redo()
  expect(text()).toBe('a中文b')
  expect(caret()).toBe(3)
})

for (const inOneTask of [false, true])
  it(`a composition with several updates, one cancelled${inOneTask ? ', in one task' : ''}`, async () => {
    const { compose, type, text, undo } = cell('ab', 1)
    await compose(['z', 'zh', '中文'], '中文', inOneTask)
    expect(text()).toBe('a中文b')
    await undo()
    expect(text()).toBe('ab')
    await compose(['z', 'zh', ''], '', inOneTask)
    expect(text()).toBe('ab')
    await compose(['ni'], '你', inOneTask)
    await type('x')
    expect(text()).toBe('a你xb')
  })
