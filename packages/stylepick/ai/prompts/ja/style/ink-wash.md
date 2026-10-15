---
id: ink-wash
dimension: style
name: "中国水墨画"
summary: "墨の濃淡と広い余白で情景を生む表現。少ない筆数に豊かな意味を込める。"
swatch: ["#F4F1EA", "#2B2B2B", "#8C8C8C", "#C8C3B8"]
winsBack: []
finish: [matte]
tier: full
---

## 制作方法
すべてを墨の濃淡、乾湿で表し、黒から薄い灰色まで少なくとも4段階の明確な濃度差を作ってください。主題は少数の的確な筆触で描き、残りは紙の余白と霧に委ねてください。画面の少なくとも半分は描かずに残してください。余白自体が空、水、霧なので、決して色で埋めないでください。

## 質感と構図
宣紙のきめと墨のにじみを見せてください。岩、樹皮、屋根の線には、かすれた乾いた筆触を使ってください。高遠または平遠で構成し、近景を一隅に据え、遠景はほとんど消えるほど淡くしてください。文字は題記のように控えめに余白へ配置してください。ただし、実際の落款や詩は決して加えないでください。

## アクセントとして使う場合
広い余白と、背景や区切りに使う1か所の淡い墨のにじみ、この2つだけを取り入れてください。

## 避けるもの
落款と書、色面の塗り、西洋の一点透視による写実、墨に見せかけたデジタルグラデーション、すべての要素を同じ濃度で描くこと。

## 画像生成プロンプトのテンプレート
`Chinese ink-wash painting on xuan rice paper of {subject}. Ink ranging from dense black to pale grey wash, dry-brush texture, soft mist between layers, generous empty space, few precise strokes, monochrome. No seals, no calligraphy, no text, no logos, no human faces.`

## 実装上の注意
宣紙の下地を使い、必要に応じてごく淡い紙のきめのビットマップを重ねてください。本文には純黒ではなく深い墨灰色を使ってください。区切りや背景には、CSSグラデーションではなく淡い墨のにじみのラスター画像を使ってください。イラストには必ず生成したラスター画像を使い、SVGで山水を描かないでください。
