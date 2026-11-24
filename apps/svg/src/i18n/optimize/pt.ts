// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Um SVG simples e mais leve para a web. Ao reabri-lo, você perde a linha do tempo, os ossos e os nomes das camadas.',
  'export.optimize.precision': 'Precisão',
  'export.optimize.precisionHint':
    'Define quantas casas decimais manter nas coordenadas e dimensões. Menos casas reduzem o tamanho do arquivo, e poucas demais deslocam visivelmente os pontos.',
  'export.optimize.transformPrecision': 'Precisão das transformações',
  'export.optimize.transformPrecisionHint':
    'Casas decimais mantidas nas transformações e nas matrizes dos traçados.',
  'export.optimize.multipass': 'Várias passagens',
  'export.optimize.multipassHint': 'Repete a otimização até que o arquivo pare de diminuir.',
  'export.optimize.pretty': 'Formatar marcação',
  'export.optimize.prettyHint':
    'Adiciona recuos à marcação para facilitar a leitura. Isso aumenta o tamanho do arquivo.',
  'export.optimize.indent': 'Recuo',
  'export.optimize.advanced': 'Avançado',
  'export.optimize.reset': 'Restaurar padrões',
  'export.optimize.info': 'Sobre a opção {option}',
  'export.optimize.group.document': 'Documento',
  'export.optimize.group.ids': 'IDs',
  'export.optimize.group.numbers': 'Números e traçados',
  'export.optimize.group.colours': 'Cores',
  'export.optimize.group.styles': 'Estilos',
  'export.optimize.group.structure': 'Estrutura',
  'export.optimize.group.attributes': 'Atributos',
  'export.optimize.plugin.removeDoctype': 'Remover doctype',
  'export.optimize.plugin.removeDoctypeHint':
    'Remove a linha <!DOCTYPE>, que é dispensável em SVG.',
  'export.optimize.plugin.removeXMLProcInst': 'Remover declaração XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'Remove a linha <?xml …?> no início do arquivo.',
  'export.optimize.plugin.removeComments': 'Remover comentários',
  'export.optimize.plugin.removeCommentsHint': 'Remove <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Remover metadados',
  'export.optimize.plugin.removeMetadataHint':
    'Remove elementos <metadata> (dados de autoria e licença).',
  'export.optimize.plugin.removeEditorsNSData': 'Remover dados de editores',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Remove atributos e elementos que Inkscape, Illustrator e outros editores adicionam para uso próprio.',
  'export.optimize.plugin.removeTitle': 'Remover título',
  'export.optimize.plugin.removeTitleHint':
    'Remove <title>, usado por leitores de tela e dicas de ferramenta. Mantenha-o para que a imagem seja acessível.',
  'export.optimize.plugin.removeDesc': 'Remover descrições vazias',
  'export.optimize.plugin.removeDescHint':
    'Remove elementos <desc> vazios ou que só informam qual aplicativo criou o arquivo.',
  'export.optimize.plugin.removeDimensions': 'Remover largura e altura',
  'export.optimize.plugin.removeDimensionsHint':
    'Remove a largura e a altura para que a imagem se ajuste ao contêiner, mantendo o viewBox.',
  'export.optimize.plugin.removeViewBox': 'Remover viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Remove o viewBox quando ele corresponde à largura e à altura. Com isso, a imagem deixa de se ajustar ao contêiner.',
  'export.optimize.plugin.cleanupIds': 'Encurtar IDs',
  'export.optimize.plugin.cleanupIdsHint':
    'Encurta os IDs e remove os que estão sem uso. Preserva os que uma folha de estilo ou um script pode usar.',
  'export.optimize.plugin.cleanupNumericValues': 'Arredondar números',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Arredonda os números conforme a precisão definida e remove unidades padrão, como px.',
  'export.optimize.plugin.cleanupListOfValues': 'Arredondar listas de números',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Arredonda também os números em listas (pontos, viewBox e valores do tracejado).',
  'export.optimize.plugin.convertPathData': 'Encurtar dados dos traçados',
  'export.optimize.plugin.convertPathDataHint':
    'Reescreve os dados dos traçados com comandos relativos e abreviados, com valores arredondados conforme a precisão definida.',
  'export.optimize.plugin.convertTransform': 'Encurtar transformações',
  'export.optimize.plugin.convertTransformHint': 'Mescla e encurta listas de transformações.',
  'export.optimize.plugin.convertShapeToPath': 'Converter formas em traçados',
  'export.optimize.plugin.convertShapeToPathHint':
    'Converte retângulos, linhas e polígonos em traçados. A opção fica desativada por padrão para evitar que formas animadas parem de se mover.',
  'export.optimize.plugin.convertEllipseToCircle': 'Converter elipses em círculos',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Grava elipses com raios iguais como círculos.',
  'export.optimize.plugin.mergePaths': 'Mesclar traçados',
  'export.optimize.plugin.mergePathsHint': 'Une traçados vizinhos com a mesma aparência em um só.',
  'export.optimize.plugin.convertColors': 'Encurtar cores',
  'export.optimize.plugin.convertColorsHint': 'Grava as cores na forma mais curta, como #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Converter gradientes de um marcador em cores',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Substitui um gradiente com um único marcador pela cor desse marcador.',
  'export.optimize.plugin.mergeStyles': 'Mesclar elementos de estilo',
  'export.optimize.plugin.mergeStylesHint': 'Une vários elementos <style> em um só.',
  'export.optimize.plugin.inlineStyles': 'Mover estilos para os elementos',
  'export.optimize.plugin.inlineStylesHint':
    'Move as regras CSS que se aplicam a um só elemento para o atributo style desse elemento. A opção fica desativada por padrão porque pode alterar a aparência do desenho.',
  'export.optimize.plugin.minifyStyles': 'Minificar estilos',
  'export.optimize.plugin.minifyStylesHint':
    'Encurta o CSS nos elementos <style> e nos atributos style. Preserva as animações.',
  'export.optimize.plugin.convertStyleToAttrs': 'Converter estilos em atributos',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Grava propriedades de estilo como atributos quando isso ocupa menos espaço.',
  'export.optimize.plugin.collapseGroups': 'Simplificar grupos',
  'export.optimize.plugin.collapseGroupsHint':
    'Remove grupos que podem ser dispensados. A opção fica desativada por padrão porque compromete a animação de personagens com ossos.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Mover atributos comuns para os grupos',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Move os atributos compartilhados por todos os elementos filhos para o grupo.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Mover transformações do grupo para os filhos',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Move a transformação de um grupo para os traçados dele.',
  'export.optimize.plugin.removeHiddenElems': 'Remover elementos ocultos',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Remove elementos invisíveis. A opção fica desativada por padrão porque também remove formas que começam invisíveis e aparecem aos poucos.',
  'export.optimize.plugin.removeEmptyContainers': 'Remover grupos vazios',
  'export.optimize.plugin.removeEmptyContainersHint': 'Remove grupos e outros contêineres vazios.',
  'export.optimize.plugin.removeUselessDefs': 'Remover definições sem uso',
  'export.optimize.plugin.removeUselessDefsHint':
    'Remove gradientes, padrões e outras definições sem uso.',
  'export.optimize.plugin.removeEmptyText': 'Remover textos vazios',
  'export.optimize.plugin.removeEmptyTextHint': 'Remove elementos de texto sem conteúdo.',
  'export.optimize.plugin.sortDefsChildren': 'Ordenar definições',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Ordena as definições para melhorar a compressão do arquivo.',
  'export.optimize.plugin.cleanupAttrs': 'Ajustar espaços nos atributos',
  'export.optimize.plugin.cleanupAttrsHint':
    'Remove quebras de linha e espaços extras nos valores dos atributos.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Remover atributos obsoletos',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Remove atributos que o SVG deixou de definir, quando eles já não têm efeito.',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'Remover atributos desconhecidos e padrão',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Remove atributos que o SVG não reconhece e os que estão com o valor padrão.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Remover atributos de grupo sem efeito',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Remove dos grupos os atributos que os elementos filhos não podem herdar.',
  'export.optimize.plugin.removeUselessStrokeAndFill':
    'Remover contorno e preenchimento sem efeito',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Remove configurações de contorno e preenchimento que não produzem efeito visual.',
  'export.optimize.plugin.cleanupEnableBackground': 'Remover enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Remove o antigo atributo enable-background quando nenhum filtro precisa dele.',
  'export.optimize.plugin.removeEmptyAttrs': 'Remover atributos vazios',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Remove atributos com valor vazio.',
  'export.optimize.plugin.removeUnusedNS': 'Remover espaços de nomes sem uso',
  'export.optimize.plugin.removeUnusedNSHint': 'Remove declarações de espaços de nomes sem uso.',
  'export.optimize.plugin.sortAttrs': 'Ordenar atributos',
  'export.optimize.plugin.sortAttrsHint':
    'Grava os atributos em uma ordem fixa para melhorar a compressão do arquivo.',
  'export.optimize.plugin.removeXlink': 'Usar href em vez de xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Grava os links com href, que os navegadores atuais reconhecem. Visualizadores muito antigos precisam de xlink:href.',
} satisfies Record<OptimizeKey, string>
