// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    '웹용 일반 SVG로 파일 크기를 줄입니다. 다시 열면 타임라인, 본, 레이어 이름이 사라집니다.',
  'export.optimize.precision': '정밀도',
  'export.optimize.precisionHint':
    '좌표와 크기에 남길 소수 자릿수입니다. 자릿수를 줄이면 파일이 작아지지만, 너무 줄이면 점의 위치가 눈에 띄게 달라집니다.',
  'export.optimize.transformPrecision': '변형 정밀도',
  'export.optimize.transformPrecisionHint': '변형과 패스 행렬에 남길 소수 자릿수입니다.',
  'export.optimize.multipass': '반복 최적화',
  'export.optimize.multipassHint': '파일 크기가 더 이상 줄지 않을 때까지 최적화를 반복합니다.',
  'export.optimize.pretty': '마크업 서식 지정',
  'export.optimize.prettyHint': '마크업을 읽기 쉽게 들여씁니다. 파일 크기가 커집니다.',
  'export.optimize.indent': '들여쓰기',
  'export.optimize.advanced': '고급',
  'export.optimize.reset': '기본값으로 재설정',
  'export.optimize.info': '{option} 설명',
  'export.optimize.group.document': '문서',
  'export.optimize.group.ids': 'ID',
  'export.optimize.group.numbers': '숫자 및 패스',
  'export.optimize.group.colours': '색상',
  'export.optimize.group.styles': '스타일',
  'export.optimize.group.structure': '구조',
  'export.optimize.group.attributes': '속성',
  'export.optimize.plugin.removeDoctype': '문서 유형 선언 제거',
  'export.optimize.plugin.removeDoctypeHint': 'SVG에 필요 없는 <!DOCTYPE> 줄을 제거합니다.',
  'export.optimize.plugin.removeXMLProcInst': 'XML 선언 제거',
  'export.optimize.plugin.removeXMLProcInstHint': '맨 위의 <?xml …?> 줄을 제거합니다.',
  'export.optimize.plugin.removeComments': '주석 제거',
  'export.optimize.plugin.removeCommentsHint': '<!-- comments --> 형식의 주석을 제거합니다.',
  'export.optimize.plugin.removeMetadata': '메타데이터 제거',
  'export.optimize.plugin.removeMetadataHint':
    '<metadata> 요소(제작 및 라이선스 정보)를 제거합니다.',
  'export.optimize.plugin.removeEditorsNSData': '편집기 데이터 제거',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Inkscape, Illustrator 등의 편집기가 자체적으로 추가한 속성과 요소를 제거합니다.',
  'export.optimize.plugin.removeTitle': '제목 제거',
  'export.optimize.plugin.removeTitleHint':
    '<title> 요소를 제거합니다. 스크린 리더와 도구 설명에서 사용하는 제목이므로 접근성을 높이려면 유지하세요.',
  'export.optimize.plugin.removeDesc': '빈 설명 제거',
  'export.optimize.plugin.removeDescHint':
    '비어 있거나 어떤 앱으로 만들었는지만 적힌 <desc> 요소를 제거합니다.',
  'export.optimize.plugin.removeDimensions': '너비와 높이 제거',
  'export.optimize.plugin.removeDimensionsHint':
    'viewBox는 유지하고 너비와 높이를 제거해 이미지가 컨테이너 크기에 맞춰 조절되도록 합니다.',
  'export.optimize.plugin.removeViewBox': 'viewBox 제거',
  'export.optimize.plugin.removeViewBoxHint':
    'viewBox가 너비와 높이에 일치하면 제거합니다. 이 경우 이미지 크기가 자동으로 조절되지 않습니다.',
  'export.optimize.plugin.cleanupIds': 'id 값 줄이기',
  'export.optimize.plugin.cleanupIdsHint':
    'id 값을 짧게 바꾸고 쓰이지 않는 id를 제거합니다. 스타일시트나 스크립트에서 참조할 수 있는 id는 그대로 둡니다.',
  'export.optimize.plugin.cleanupNumericValues': '숫자 반올림',
  'export.optimize.plugin.cleanupNumericValuesHint':
    '설정한 소수 자릿수에 맞춰 숫자를 반올림하고 px 같은 기본 단위를 제거합니다.',
  'export.optimize.plugin.cleanupListOfValues': '숫자 목록 반올림',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'points, viewBox, 점선 배열 등 목록에 있는 숫자도 반올림합니다.',
  'export.optimize.plugin.convertPathData': '패스 데이터 줄이기',
  'export.optimize.plugin.convertPathDataHint':
    '상대 좌표 명령과 더 짧은 명령을 사용해 패스 데이터를 기록하고 숫자는 설정한 자릿수에 맞춰 반올림합니다.',
  'export.optimize.plugin.convertTransform': '변형 목록 줄이기',
  'export.optimize.plugin.convertTransformHint': '변형을 합쳐 목록을 줄입니다.',
  'export.optimize.plugin.convertShapeToPath': '도형을 패스로 변환',
  'export.optimize.plugin.convertShapeToPathHint':
    '직사각형, 선, 다각형을 패스로 바꿉니다. 애니메이션이 적용된 도형이 움직이지 않게 되므로 기본적으로 꺼져 있습니다.',
  'export.optimize.plugin.convertEllipseToCircle': '타원을 원으로 변환',
  'export.optimize.plugin.convertEllipseToCircleHint': '두 반지름이 같은 타원을 원으로 기록합니다.',
  'export.optimize.plugin.mergePaths': '패스 병합',
  'export.optimize.plugin.mergePathsHint': '표시 스타일이 같은 인접 패스를 하나로 합칩니다.',
  'export.optimize.plugin.convertColors': '색상 표기 줄이기',
  'export.optimize.plugin.convertColorsHint': '#f00처럼 가장 짧은 형식으로 색상을 기록합니다.',
  'export.optimize.plugin.convertOneStopGradients': '단일 정지점 그라디언트를 단색으로',
  'export.optimize.plugin.convertOneStopGradientsHint':
    '정지점이 하나인 그라디언트를 해당 정지점의 색상으로 바꿉니다.',
  'export.optimize.plugin.mergeStyles': '스타일 요소 병합',
  'export.optimize.plugin.mergeStylesHint': '여러 <style> 요소를 하나로 합칩니다.',
  'export.optimize.plugin.inlineStyles': '스타일을 요소로 이동',
  'export.optimize.plugin.inlineStylesHint':
    '요소 하나에만 적용되는 CSS 규칙을 해당 요소의 style 속성으로 옮깁니다. 그림의 모양이 달라질 수 있어 기본적으로 꺼져 있습니다.',
  'export.optimize.plugin.minifyStyles': '스타일 코드 줄이기',
  'export.optimize.plugin.minifyStylesHint':
    '<style> 요소와 style 속성의 CSS 코드를 줄입니다. 애니메이션은 유지됩니다.',
  'export.optimize.plugin.convertStyleToAttrs': '스타일을 속성으로 변환',
  'export.optimize.plugin.convertStyleToAttrsHint':
    '코드가 더 짧아질 때 CSS 스타일 속성을 요소의 속성으로 기록합니다.',
  'export.optimize.plugin.collapseGroups': '그룹 단순화',
  'export.optimize.plugin.collapseGroupsHint':
    '효과가 없는 그룹을 제거합니다. 본을 사용하는 캐릭터 애니메이션이 제대로 재생되지 않으므로 기본적으로 꺼져 있습니다.',
  'export.optimize.plugin.moveElemsAttrsToGroup': '공통 속성을 그룹으로 이동',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    '모든 하위 요소에 공통으로 적용된 속성을 상위 그룹으로 옮깁니다.',
  'export.optimize.plugin.moveGroupAttrsToElems': '그룹 변형을 하위 요소로 이동',
  'export.optimize.plugin.moveGroupAttrsToElemsHint': '그룹의 변형을 그룹 안의 패스로 옮깁니다.',
  'export.optimize.plugin.removeHiddenElems': '숨겨진 요소 제거',
  'export.optimize.plugin.removeHiddenElemsHint':
    '보이지 않는 요소를 제거합니다. 처음에 숨겨졌다가 서서히 나타나는 도형도 제거되므로 기본적으로 꺼져 있습니다.',
  'export.optimize.plugin.removeEmptyContainers': '빈 그룹 제거',
  'export.optimize.plugin.removeEmptyContainersHint':
    '내용이 없는 그룹과 기타 컨테이너를 제거합니다.',
  'export.optimize.plugin.removeUselessDefs': '사용하지 않는 정의 제거',
  'export.optimize.plugin.removeUselessDefsHint':
    '어디에서도 사용하지 않는 그라디언트, 패턴 등의 정의를 제거합니다.',
  'export.optimize.plugin.removeEmptyText': '빈 텍스트 제거',
  'export.optimize.plugin.removeEmptyTextHint': '내용이 없는 텍스트 요소를 제거합니다.',
  'export.optimize.plugin.sortDefsChildren': '정의 정렬',
  'export.optimize.plugin.sortDefsChildrenHint': '파일이 더 잘 압축되도록 정의를 정렬합니다.',
  'export.optimize.plugin.cleanupAttrs': '속성 값의 공백 정리',
  'export.optimize.plugin.cleanupAttrsHint': '속성 값에서 줄바꿈과 불필요한 공백을 제거합니다.',
  'export.optimize.plugin.removeDeprecatedAttrs': '폐기된 속성 제거',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'SVG에서 더 이상 정의하지 않는 속성 중 효과가 없는 속성을 제거합니다.',
  'export.optimize.plugin.removeUnknownsAndDefaults': '알 수 없거나 기본값인 속성 제거',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'SVG에 정의되어 있지 않거나 값이 기본값과 같은 속성을 제거합니다.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': '불필요한 그룹 속성 제거',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    '하위 요소가 상속할 수 없는 그룹 속성을 제거합니다.',
  'export.optimize.plugin.removeUselessStrokeAndFill': '불필요한 획과 칠 제거',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    '아무것도 표시하지 않는 획과 칠 설정을 제거합니다.',
  'export.optimize.plugin.cleanupEnableBackground': 'enable-background 제거',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    '어떤 필터에서도 필요하지 않으면 구형 enable-background 속성을 제거합니다.',
  'export.optimize.plugin.removeEmptyAttrs': '빈 속성 제거',
  'export.optimize.plugin.removeEmptyAttrsHint': '값이 비어 있는 속성을 제거합니다.',
  'export.optimize.plugin.removeUnusedNS': '사용하지 않는 네임스페이스 제거',
  'export.optimize.plugin.removeUnusedNSHint':
    '어디에서도 쓰이지 않는 네임스페이스 선언을 제거합니다.',
  'export.optimize.plugin.sortAttrs': '속성 정렬',
  'export.optimize.plugin.sortAttrsHint':
    '파일이 더 잘 압축되도록 속성을 일정한 순서로 기록합니다.',
  'export.optimize.plugin.removeXlink': 'xlink:href 대신 href 사용',
  'export.optimize.plugin.removeXlinkHint':
    '최신 브라우저에서 읽을 수 있는 href로 링크를 기록합니다. 아주 오래된 뷰어에는 xlink:href가 필요합니다.',
} satisfies Record<OptimizeKey, string>
