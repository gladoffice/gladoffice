// SPDX-License-Identifier: Apache-2.0
/**
 * The model library browser's strings (English source). The lead merges these keys into
 * `../locales/en.ts`; the browser takes them as its `strings`.
 */
export const libraryStrings = {
  libraryTitle: 'Model library',
  libraryClose: 'Close',
  librarySearch: 'Search models',
  libraryCategory: 'Category',
  librarySource: 'Source',
  libraryAll: 'All ({count})',
  libraryCount: '{name} ({count})',
  libraryEmpty: 'No models match',
  libraryLoading: 'Loading the library…',
  libraryUnavailable:
    'The model library is not available here: its files have not been published yet.',
  libraryFailed: 'The model library could not be loaded.',
  libraryAdding: 'Adding {name}… {percent}%',
  libraryAddFailed: '{name} could not be added.',
  libraryTip: '{source} · CC0 · {triangles} triangles · {x} × {y} × {z} m',
  libraryAddLabel: 'Add {name}',
  libraryCategory_furniture: 'Furniture',
  libraryCategory_office: 'Office',
  libraryCategory_electronics: 'Electronics',
  libraryCategory_kitchen: 'Kitchen',
  libraryCategory_food: 'Food',
  libraryCategory_buildings: 'Buildings',
  libraryCategory_street: 'Street',
  libraryCategory_nature: 'Nature',
  libraryCategory_vehicles: 'Vehicles',
  libraryCategory_space: 'Space',
  libraryCategory_people: 'People',
  libraryCategory_animals: 'Animals',
  libraryCategory_props: 'Props',
  libraryCategory_shapes: 'Shapes',
} as const

export type LibraryStrings = Record<keyof typeof libraryStrings, string>
