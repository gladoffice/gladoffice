---
id: photo-editorial
dimension: style
name: "自然光のエディトリアル写真"
summary: "窓明かりに照らされた穏やかで誠実な写真に、本物の素材と柔らかな影を見せます。"
swatch: ["#F2EEE8", "#3A3632", "#A89F94", "#7C8B74", "#C9A27E"]
winsBack: []
finish: [matte]
tier: full
---

## 表現方法
実物を片側の日光、通常は午前半ばの窓光で撮ってください。35〜50mm相当の標準レンズを使って絞りを適度に開き、主題は鮮明に、背景は緩やかにぼかしてください。色は目に見えるものに近く、少し落ち着かせ、決して強めないでください。木目、カップの釉薬、リネンの織り目を忠実に見せてください。

## 質感と構図
画面の片側を影の壁やテーブルなど穏やかな面にし、文字を置けるようにしてください。影は柔らかく、光と反対側へ伸ばしてください。物は完璧に整列させず、人が置いたままのように少し重ねて奥行きを作ってください。地平線やテーブルの縁は水平にしてください。主題が画面の約3分の2を占める近さにトリミングしてください。

## アクセントとして使う場合
柔らかな側光と本物の素材の接写だけを補助画像1枚に取り入れてください。

## 避けるもの
HDR、過飽和色、ストックフォト風の作り笑い、大きな丸いボケ、レンズフレア、強い周辺減光、前から奥まですべて鮮明な描写。

## 画像生成プロンプトのテンプレート
`Editorial lifestyle photograph of {subject}. Soft window daylight from the left, late morning. 35mm lens at f/2, gentle shallow depth of field, natural slightly muted colours, real material textures, soft shadows. No text, no logos, no people, no faces.`

## コード実装の注意点
画像は必ず実写または生成した写真にし、CSSやSVGで模倣しないでください。写真から取った明るく暖かい中性色を背景にし、本文は深い暖灰色、余白は広くしてください。画像に`object-fit: cover`を使い、穏やかな側を文字に隣接させてください。
