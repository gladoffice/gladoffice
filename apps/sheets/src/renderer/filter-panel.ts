// SPDX-License-Identifier: Apache-2.0
// The filter panel over a criterion of the file it has no form for (spreadsheet.md, Filters)
import { ICommandService, Injector, type IAccessor, type IDisposable } from '@univerjs/core'
import {
  CloseFilterPanelOperation,
  OpenFilterPanelOperation,
  type FilterModel,
} from '@univerjs/preset-sheets-filter'
import type { FileFilterColumn } from './univer-sync/file-criteria'

type Panel = { filterByModel$: { subscribe(next: (model?: Model | null) => void): void } }
type Model = {
  col: number
  apply(): Promise<boolean>
  _filterModel: FilterModel
  _commandService: Pick<ICommandService, 'executeCommand'>
}

/// The panel shows such a column with every value ticked, and its OK takes that for "no
/// criterion", as Clear does. Here only Clear, or a choice of values, takes it away.
export function keepFileCriteria(injector: Injector): IDisposable {
  const commands = injector.get(ICommandService)
  const opening = commands.beforeCommandExecuted(({ id }) => {
    if (id !== OpenFilterPanelOperation.id) return
    opening.dispose()
    // Univer exports no name for the panel's service: closing a closed panel asks for it only
    const get = (name: never, ...rest: never[]) => {
      if ('setupCol' in ((name as { prototype?: object }).prototype ?? {}))
        injector.get<Panel>(name).filterByModel$.subscribe((model) => model && keepIn(model))
      return injector.get(name, ...rest)
    }
    injector.invoke((accessor) =>
      CloseFilterPanelOperation.handler({ ...accessor, get } as IAccessor, {}),
    )
  })
  return opening
}

function keepIn(model: Model): void {
  const apply = model.apply.bind(model)
  model.apply = () => {
    const own: FileFilterColumn | undefined = model._filterModel
      .getFilterColumn(model.col)
      ?.getColumnData()
    if (own?.file === undefined) return apply()
    const { _commandService } = model
    model._commandService = {
      executeCommand: async <R>(id: string, params?: { criteria?: unknown }) =>
        params?.criteria ? _commandService.executeCommand<object, R>(id, params) : (true as R),
    } as typeof _commandService
    return apply().finally(() => (model._commandService = _commandService))
  }
}
