// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'Modelo 3D',
  editIn3d: 'Edit in 3D editor',
  resetView: 'Redefinir visualização',
  wireframe: 'Wireframe',
  grid: 'Grade',
  axes: 'Eixos',
  size: 'Tamanho {x} × {y} × {z}',
  triangles: 'Triângulos: {count}',
  vertices: 'Vértices: {count}',
  missing: 'Não carregado, fora deste arquivo: {names}',
  errorOutside: 'Este modelo precisa de arquivos que não estão incluídos nele: {names}',
  errorDecoder: 'Este modelo precisa de um decodificador que não está incluído: {names}',
  errorUnreadable: 'Não foi possível ler este modelo',
  errorWebgl: 'Este navegador não consegue exibir modelos 3D (o WebGL não está disponível)',
  saveFailed: 'Não foi possível salvar este modelo neste formato',
} satisfies Record<keyof typeof en, string>
