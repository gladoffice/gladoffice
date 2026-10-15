---
id: paper-layers
dimension: style
name: "重ね切り絵"
summary: "5〜7枚の色厚紙を重ね、鮮明な切り口と層の間の柔らかな影で表現します。"
swatch: ["#F6EFE6", "#2D4B5A", "#E07A5F", "#81B29A", "#F2CC8F"]
winsBack: []
finish: [matte]
tier: full
---

## 表現方法
鋭い刃で切った色厚紙を5〜7枚使い、少しずつ隙間を空けて重ねて絵を作ってください。各層は単色のベタ塗りとし、奥行きは各紙が背後の紙に落とす柔らかな影で表現してください。形は、滑らかな曲線や明確な先端など、はさみで切れるものに簡略化し、細かな質感は付けないでください。

## 質感と構図
厚紙にはかすかな繊維の質感と少し浮いた縁を持たせてください。正面から均等に、さらに少し上から照らし、影を下と片側に落としてください。奥を明るく、手前を暗く重ね、夜景では逆にしてください。一番奥の層の左側は文字用に無地にしてください。

## アクセントとして使う場合
柔らかな影のある波形の切り紙の縁を1本だけ取り入れ、セクションの区切りにしてください。

## 避けるもの
光沢素材、3Dレンダリングのような滑らかさ、輪郭線、1層内のグラデーション、刃物で切れない微細な形。

## 画像生成プロンプトのテンプレート
`Layered paper-cut art of {subject} made of five to seven sheets of coloured card stock with crisp cut edges, soft realistic shadows between layers creating depth, photographed straight on with even light. No text, no logos, no people, no faces.`

## コード実装の注意点
メイン画像には生成したラスター画像を使ってください。単純な層状の区切りはSVGやCSSの図形で作成し、`filter: drop-shadow(0 4px 6px rgb(0 0 0 / 0.15))`を使ってパレットの色で3〜5層に重ね、描画後に確認してください。丸みのあるヒューマニスト書体がよく合います。
