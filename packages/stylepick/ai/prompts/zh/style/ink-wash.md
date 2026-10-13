---
id: ink-wash
dimension: style
name: "水墨"
summary: "以墨色浓淡和大片留白造境，笔少而意足。"
swatch: ["#F4F1EA", "#2B2B2B", "#8C8C8C", "#C8C3B8"]
winsBack: []
finish: [matte]
tier: full
---

## 做法
用墨的浓、淡、干、湿表现一切，黑到浅灰之间至少分出四个层次。主体只用几笔准确的笔触交代，其余交给留白和雾气。留白至少占画面一半，它本身就是天空、水面或雾，不要用颜色填满。

## 质感与构图
宣纸纹理和墨在纸上的晕开要看得见；干笔的飞白用在石头、树皮和屋脊上。构图取高远或平远：近景压在一角，远景淡到几乎消失。文字放在大片留白处，像题款一样克制，但不要真的加印章或题诗。

## 作为点缀时
只借两样：大片留白，以及一处淡墨晕染作为背景或分隔。

## 避免
印章和题字、彩色填充、西式焦点透视的写实、用数码渐变冒充墨色、所有元素一样浓。

## 生图提示词模板
`Chinese ink-wash painting on xuan rice paper of {subject}. Ink ranging from dense black to pale grey wash, dry-brush texture, soft mist between layers, generous empty space, few precise strokes, monochrome. No seals, no calligraphy, no text, no logos, no human faces.`

## 代码实现提示
底色用宣纸色，可叠一层很淡的纸纹位图；正文用深墨灰，不用纯黑。分隔和背景装饰用一张淡墨晕染的位图，不要用 CSS 渐变模拟墨色。插图必须是生成的位图，不要用 SVG 画山水。
