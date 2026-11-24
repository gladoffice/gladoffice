// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Web向けにファイルサイズを抑えた通常のSVGです。このファイルを開き直すと、タイムライン、ボーン、レイヤー名は失われます。',
  'export.optimize.precision': '精度',
  'export.optimize.precisionHint':
    '座標とサイズの小数点以下の桁数です。桁数を減らすとファイルが小さくなりますが、減らしすぎると点の位置が目に見えてずれます。',
  'export.optimize.transformPrecision': '変形の精度',
  'export.optimize.transformPrecisionHint': '変形やパスの行列に使う数値の小数点以下の桁数です。',
  'export.optimize.multipass': '繰り返し最適化',
  'export.optimize.multipassHint': 'ファイルサイズが縮まらなくなるまで最適化を繰り返します。',
  'export.optimize.pretty': '整形',
  'export.optimize.prettyHint':
    'マークアップにインデントを付けて読みやすくします。ファイルサイズは大きくなります。',
  'export.optimize.indent': 'インデント',
  'export.optimize.advanced': '詳細設定',
  'export.optimize.reset': '初期設定に戻す',
  'export.optimize.info': '{option}について',
  'export.optimize.group.document': 'ドキュメント',
  'export.optimize.group.ids': 'ID',
  'export.optimize.group.numbers': '数値とパス',
  'export.optimize.group.colours': '色',
  'export.optimize.group.styles': 'スタイル',
  'export.optimize.group.structure': '構造',
  'export.optimize.group.attributes': '属性',
  'export.optimize.plugin.removeDoctype': 'DOCTYPE宣言を削除',
  'export.optimize.plugin.removeDoctypeHint': 'SVGには不要な<!DOCTYPE>の行を削除します。',
  'export.optimize.plugin.removeXMLProcInst': 'XML宣言を削除',
  'export.optimize.plugin.removeXMLProcInstHint': '先頭の<?xml …?>の行を削除します。',
  'export.optimize.plugin.removeComments': 'コメントを削除',
  'export.optimize.plugin.removeCommentsHint': '<!-- comments -->を削除します。',
  'export.optimize.plugin.removeMetadata': 'メタデータを削除',
  'export.optimize.plugin.removeMetadataHint':
    '作成情報やライセンス情報を含む<metadata>要素を削除します。',
  'export.optimize.plugin.removeEditorsNSData': 'エディター固有のデータを削除',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'InkscapeやIllustratorなどのエディターが独自に追加した属性や要素を削除します。',
  'export.optimize.plugin.removeTitle': 'タイトルを削除',
  'export.optimize.plugin.removeTitleHint':
    '<title>を削除します。スクリーンリーダーやツールチップで使われるので、アクセシビリティを確保するには残してください。',
  'export.optimize.plugin.removeDesc': '空の説明を削除',
  'export.optimize.plugin.removeDescHint':
    '空の<desc>要素や、作成に使ったアプリ名しか含まない<desc>要素を削除します。',
  'export.optimize.plugin.removeDimensions': '幅と高さを削除',
  'export.optimize.plugin.removeDimensionsHint':
    'viewBoxを残して幅と高さを削除し、画像をコンテナーのサイズに合わせて拡大・縮小できるようにします。',
  'export.optimize.plugin.removeViewBox': 'viewBoxを削除',
  'export.optimize.plugin.removeViewBoxHint':
    'viewBoxの寸法が指定された幅と高さに一致する場合にviewBoxを削除します。画像は拡大・縮小できなくなります。',
  'export.optimize.plugin.cleanupIds': 'IDを短縮',
  'export.optimize.plugin.cleanupIdsHint':
    'IDを短くし、未使用のIDを削除します。スタイルシートやスクリプトが参照する可能性のあるIDはそのまま残します。',
  'export.optimize.plugin.cleanupNumericValues': '数値を丸める',
  'export.optimize.plugin.cleanupNumericValuesHint':
    '指定した精度で数値を丸め、pxなどの既定の単位を省きます。',
  'export.optimize.plugin.cleanupListOfValues': 'リスト内の数値を丸める',
  'export.optimize.plugin.cleanupListOfValuesHint':
    '座標やviewBox、破線の配列など、リストに含まれる数値も丸めます。',
  'export.optimize.plugin.convertPathData': 'パスデータを短縮',
  'export.optimize.plugin.convertPathDataHint':
    'パスデータを指定した精度で丸め、相対コマンドや短いコマンドで書き出します。',
  'export.optimize.plugin.convertTransform': '変形の記述を短縮',
  'export.optimize.plugin.convertTransformHint': '変形のリストをまとめて短くします。',
  'export.optimize.plugin.convertShapeToPath': 'シェイプをパスに変換',
  'export.optimize.plugin.convertShapeToPathHint':
    '長方形、直線、多角形をパスに変換します。変換したシェイプのアニメーションが失われるため、初期設定ではオフです。',
  'export.optimize.plugin.convertEllipseToCircle': '楕円を円に変換',
  'export.optimize.plugin.convertEllipseToCircleHint':
    '縦横の半径が等しい楕円を円として書き出します。',
  'export.optimize.plugin.mergePaths': 'パスを結合',
  'export.optimize.plugin.mergePathsHint': '同じ見た目の隣り合うパスを1つにまとめます。',
  'export.optimize.plugin.convertColors': '色の表記を短縮',
  'export.optimize.plugin.convertColorsHint': '色を#f00などの最短の表記で書き出します。',
  'export.optimize.plugin.convertOneStopGradients': '分岐点が1つのグラデーションを単色に',
  'export.optimize.plugin.convertOneStopGradientsHint':
    '分岐点が1つしかないグラデーションを、その分岐点の色に置き換えます。',
  'export.optimize.plugin.mergeStyles': 'スタイル要素を結合',
  'export.optimize.plugin.mergeStylesHint': '複数の<style>要素を1つにまとめます。',
  'export.optimize.plugin.inlineStyles': 'スタイルを要素に移す',
  'export.optimize.plugin.inlineStylesHint':
    '1つの要素だけに適用されるCSSルールを、その要素のstyle属性に移します。見た目が変わることがあるため、初期設定ではオフです。',
  'export.optimize.plugin.minifyStyles': 'スタイルを圧縮',
  'export.optimize.plugin.minifyStylesHint':
    '<style>要素やstyle属性のCSSを短くします。アニメーションは保持されます。',
  'export.optimize.plugin.convertStyleToAttrs': 'スタイルを属性に変換',
  'export.optimize.plugin.convertStyleToAttrsHint':
    '記述が短くなる場合は、スタイルのプロパティを属性として書き出します。',
  'export.optimize.plugin.collapseGroups': '不要なグループを削除',
  'export.optimize.plugin.collapseGroupsHint':
    '描画に影響しないグループを取り除きます。ボーンを使ったキャラクターのアニメーションが崩れるため、初期設定ではオフです。',
  'export.optimize.plugin.moveElemsAttrsToGroup': '共通属性をグループに移す',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'すべての子要素に共通する属性を親グループに移します。',
  'export.optimize.plugin.moveGroupAttrsToElems': 'グループの変形を子要素に移す',
  'export.optimize.plugin.moveGroupAttrsToElemsHint': 'グループの変形を、その中のパスに移します。',
  'export.optimize.plugin.removeHiddenElems': '非表示の要素を削除',
  'export.optimize.plugin.removeHiddenElemsHint':
    '非表示の要素を削除します。非表示からフェードインするシェイプも削除されるため、初期設定ではオフです。',
  'export.optimize.plugin.removeEmptyContainers': '空のグループを削除',
  'export.optimize.plugin.removeEmptyContainersHint':
    '中身のないグループやコンテナーを削除します。',
  'export.optimize.plugin.removeUselessDefs': '未使用の定義を削除',
  'export.optimize.plugin.removeUselessDefsHint':
    '使われていないグラデーション、パターンなどの定義を削除します。',
  'export.optimize.plugin.removeEmptyText': '空のテキストを削除',
  'export.optimize.plugin.removeEmptyTextHint': '文字が入っていないテキスト要素を削除します。',
  'export.optimize.plugin.sortDefsChildren': '定義を並べ替え',
  'export.optimize.plugin.sortDefsChildrenHint': 'ファイルを圧縮しやすい順序に定義を並べ替えます。',
  'export.optimize.plugin.cleanupAttrs': '属性値の空白を整理',
  'export.optimize.plugin.cleanupAttrsHint': '属性値に含まれる改行や余分な空白を削除します。',
  'export.optimize.plugin.removeDeprecatedAttrs': '非推奨の属性を削除',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    '現在のSVG仕様から外れた属性のうち、描画に影響しないものを削除します。',
  'export.optimize.plugin.removeUnknownsAndDefaults': '未定義の属性と既定値の属性を削除',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'SVGに定義されていない属性と、値が既定値のままの属性を削除します。',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'グループの不要な属性を削除',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    '子要素が継承できない属性をグループから削除します。',
  'export.optimize.plugin.removeUselessStrokeAndFill': '不要な線と塗りを削除',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    '描画に何も加えない線と塗りの設定を削除します。',
  'export.optimize.plugin.cleanupEnableBackground': 'enable-backgroundを削除',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'どのフィルターも必要としない箇所では、古いenable-background属性を削除します。',
  'export.optimize.plugin.removeEmptyAttrs': '空の属性を削除',
  'export.optimize.plugin.removeEmptyAttrsHint': '値が空の属性を削除します。',
  'export.optimize.plugin.removeUnusedNS': '未使用の名前空間を削除',
  'export.optimize.plugin.removeUnusedNSHint': '使われていない名前空間の宣言を削除します。',
  'export.optimize.plugin.sortAttrs': '属性を並べ替え',
  'export.optimize.plugin.sortAttrsHint':
    '属性を決まった順序で書き出し、ファイルを圧縮しやすくします。',
  'export.optimize.plugin.removeXlink': 'xlink:hrefをhrefに置き換え',
  'export.optimize.plugin.removeXlinkHint':
    '現在のブラウザーで読めるhrefでリンクを書き出します。かなり古いビューアーではxlink:hrefが必要です。',
} satisfies Record<OptimizeKey, string>
