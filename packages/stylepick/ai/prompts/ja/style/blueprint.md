---
id: blueprint
dimension: style
name: "青焼き図面"
summary: "深い青の紙に細い白線で描く技術図面。補助線と正投影の精密さが特徴です。"
swatch: ["#123A73", "#F2F6FC", "#7FA4D9", "#0B2550"]
winsBack: [decorative-dots]
finish: [matte]
tier: full
---

## 表現方法
主題を技術図面として描いてください。深い青の紙に細く均一な白線を引き、正面図、側面図、平面図と簡単な軸測図を使ってください。補助線、中心線、矢印付きの寸法線も画面の一部にしてください。曲線はコンパスのように正確に描いてください。陰影は付けず、視図の重なりと線の強弱で奥行きを出してください。

## 質感と構図
線幅を2〜3種類にしてください。輪郭は太線、細部は中程度、補助線は極細にしてください。図面の下に薄いグリッドを敷いてもかまいません。紙にはかすかな色むらや折り跡を加えてもかまいません。右側に複数の視図を共通の軸で揃えて配置し、左側には文字用の空白を確保してください。

## アクセントとして使う場合
少数の寸法線か、1つのセクションの背後の薄いグリッドだけを取り入れてください。

## 避けること
図中の読める文字や数字、陰影、白と青以外の色、雑なフリーハンドの線、図のない装飾だけのグリッドは避けてください。

## 画像生成プロンプトのテンプレート
`Technical blueprint of {subject}: thin white line drawing on deep blue paper, construction lines, orthographic and axonometric views, dimension lines without numbers, precise and clean. No text, no letters, no numbers, no logos, no people, no faces.`

## 実装上の注意
このスタイルはSVGに適しています。2〜3種類の固定幅の白い線を使い、塗りを付けず、グリッドに揃えてください。各図は60パス未満に収め、描画後に確認してください。背景は深い青、文字はオフホワイトとし、等幅フォントは寸法とデータにだけ使ってください。
