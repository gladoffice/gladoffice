// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Simplified Chinese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_ZH: Record<PageKind, string> = {
  deck: '演示文稿',
  poster: '海报',
  site: '网站',
  doc: '文档',
  social: '社交媒体帖子',
  card: '卡片',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join('、')}和${xs.at(-1)}`

export const PROMPT_ZH: PromptStrings = {
  punct: { colon: '：', stop: '。', space: '', open: '（', close: '）' },
  look: '整体观感',
  palette: '配色',
  type: '字体',
  detail: '线条、形状和图片',
  composition: '构图',
  pictures: '配图',
  avoid: '避免使用',
  accentOnly: '轻量点缀',
  picture: {
    lead: '{name}风格',
    palette: '配色',
    roles: {
      ground: '底色',
      text: '前景笔触',
      primary: '主色',
      accent: '点缀色',
      accent2: '细微点缀色',
    },
    aspect: '宽高比：3:2（可按需更改）',
    avoid: '避免',
    exclusions: {
      text: '文字或字母',
      logos: '标志',
      watermarks: '水印',
      brands: '真实品牌',
      people: '真实人物',
    },
  },
  forKind: (name, kind) => `制作${name}风格的${KIND_ZH[kind]}模板。`,
  forUser: (name) => `以${name}风格进行设计。`,
  forAi: (name) => `风格：${name}。按此风格完成设计。`,
  reference: '这些说明仅供参考，并非硬性规则：保留风格的精髓，根据内容调整细节。',
  roles: {
    ground: '页面底色',
    surface: '面板和卡片',
    text: '文字',
    muted: '次要文字',
    primary: '主色：标题、主要形状和按钮',
    accent: '第二色，用于较小区域',
    accent2: '第三色，仅用于细微点缀',
    line: '分隔线和边框',
  },
  lightSet: '浅色页面',
  darkSet: '深色页面',
  voiceLabel: '文案语气',
  cjk: '中文、日文和韩文字体',
  heading: '标题',
  body: '正文',
  accentFace: '引文和重点文字',
  lines: '线条',
  shapes: '形状和图片框',
  photos: '照片处理',
  icons: '图标',
  density: '信息密度',
  lineDetail: (l) =>
    [
      l.compound &&
        { dbl: '双线', thickThin: '粗细双线', thinThick: '细粗双线', tri: '三重线' }[l.compound],
      l.dash && { dashed: '虚线', dotted: '点线', 'dash-dot': '点划线' }[l.dash],
      `宽${l.px}px的分隔线`,
    ]
      .filter(Boolean)
      .join('、'),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? '图片按此形状裁切'
        : s.corners === 0
          ? '直角'
          : `圆角半径为短边的${Math.round(s.corners * 100)}％`,
      s.shadow && '柔和阴影',
      s.glow && '发光',
      s.outlined && '带描边的卡片',
    ]
      .filter(Boolean)
      .join('、'),
  vary: '交替使用以下版式：',
  plan: {
    deck: (l) =>
      `规划幻灯片：封面采用${l[0]}，章节分隔页采用${l[1] ?? l[0]}，内容页交替使用${list(l)}。相邻两页不要使用相同版式；每页设一个明确的视觉焦点。`,
    poster: (l) =>
      `选定一种版式：${l[0]}${l[1] ? `或${l[1]}` : ''}，并贯彻到底：一个元素占据主导，其余元素都要明显小于它。`,
    site: (l) =>
      `首屏采用${l[0]}；下方各区块在统一网格上交替使用${list(l.slice(1).length ? l.slice(1) : l)}。`,
    doc: (l) => `封面采用${l[0]}；内页采用${l[1] ?? l[0]}，专题页采用${l[2] ?? l[0]}。`,
    social: (l) => `每篇帖子只用一种版式，即${l[0]}；系列帖子轮换使用${list(l)}。`,
    card: (l) => `正面采用${l[0]}；背面采用${l[1] ?? l[0]}，视觉表现更克制。`,
  },
  examples: {
    colon: '：',
    title: '参考示例',
    intro:
      '若能打开网页链接，请先研究以下示例，了解此风格的实际运用。参照其视觉表现（配色、字体、线条、质感、构图），不得照搬内容、文字或图片。无法访问网页时跳过。',
    page: '此风格的在线网页',
    picture: '此风格的图片',
    preview: '此风格的设计作品',
  },
  fonts: {
    colon: '：',
    title: '加载字体',
    roles: {
      heading: '标题',
      body: '正文',
      accent: '引文和重点文字',
      'zh-heading': '中文标题',
      'zh-body': '中文正文',
      'ja-heading': '日文标题',
      'ja-body': '日文正文',
      'ko-heading': '韩文标题',
      'ko-body': '韩文正文',
    },
    gladoffice:
      '从GladOffice字体站加载每种字体：将各自对应的代码行放入页面的<head>，再在CSS中设置其font-family。',
    google:
      '从Google Fonts加载字体：将此代码行放入页面的<head>，再在CSS中分别设置各字体的font-family。',
    googleMissing:
      '以下字体未收录于Google Fonts，请改从GladOffice字体站加载，并将每种字体各自对应的代码行放入<head>：',
    download: '将字体文件与页面一同部署。对下方每种字体分别执行以下步骤：',
    steps: [
      '1. 下载该字体的每个zip压缩包，将它们全部解压到页面文件旁该字体对应的同一文件夹中，并保留其中的许可证文件（每个zip压缩包都包含同一份许可证文件）。',
      '2. 将该字体对应的所有代码行放入页面的<head>。',
      '3. 在CSS中设置该字体的font-family。',
    ],
    zip: '压缩包',
    folder: '文件夹',
    fallback:
      '若某种字体加载失败，回退到最接近的通用字体族（根据情况选择serif、sans-serif、monospace或cursive），不要改用另一款具体字体。',
  },
  designmd: {
    title: '{name}——设计系统',
    intro:
      '这是本项目的设计系统。项目中的每个界面、页面和文档都遵循此文件：只使用这些令牌和规则，绝不自创新的颜色、字体、字号或效果。',
    colours: '颜色令牌',
    lightScheme: '浅色主题',
    darkScheme: '深色主题',
    oneScheme: '此风格只有一套配色：在深色模式下也保持这些颜色。',
    tokens: {
      bg: '页面背景',
      surface: '面板、卡片和输入框',
      text: '正文和标题',
      'text-muted': '次要文字',
      primary: '主色：主要按钮、主要形状，以及对比度达标处的链接',
      secondary: '第二色，用于较小区域',
      accent: '第三色，仅用于细微点缀',
      border: '分隔线和边框',
      'on-primary': '主色之上的文字和图标',
    },
    css: '始终将它们用作CSS自定义属性，不要在组件中直接写原始值：',
    pass: '达到AA标准（4.5:1）的文字组合；文字只能使用这些组合：',
    pair: '{fg}在{bg}上：{ratio}:1',
    typography: '字体',
    families: '所有文字都使用这些字体族：',
    scale: '字号阶梯：以16px正文为基准，比例为{ratio}。只使用这些字号：',
    scaleHead: '| 级别 | px | rem | 令牌 |',
    levels: {
      display: '展示',
      h1: '标题1',
      h2: '标题2',
      h3: '标题3',
      h4: '标题4',
      body: '正文',
      small: '小字',
      caption: '说明文字',
    },
    weights: '字重：标题{heading}，正文{body}，强调{bold}。',
    accentWeight: '引文和重点文字：字重{accent}。',
    leading: '行高：标题{heading}，正文{body}，中文、日文和韩文正文{cjk}。',
    space: '间距、形状和层次',
    spacing: '间距阶梯；基础步长为{base}px。每个外边距、间隙和内边距都取这些步长之一：',
    corners: '圆角：小{sm}，中{md}，大{lg}，完全圆形{full}。',
    pillCorners: '按钮、输入框和标签完全圆角；卡片和对话框使用大圆角。',
    border: '边框：{border}。',
    noBorder: '边框：无；用表面色和留白区分各区域。',
    shadows: '阴影：凸起部分用{one}，对话框和菜单用{two}。',
    noShadow: '阴影：无；层次感只来自颜色和边框。',
    rules: '分隔线：{name}（{detail}）。',
    surface: '表面：纯色平涂。',
    glass: '表面：模糊背景之上的半透明面板（`backdrop-filter: blur(16px)`），边框用作高光。',
    texture: '纹理：{texture}，仅用于页面背景之上，绝不放在小字下方。',
    components: '组件',
    componentsIntro: '所有控件都用上面的令牌来构建。每个控件都有这些状态：',
    states: {
      hover: '悬停：{hover}。',
      active: '按下：{active}。',
      focus: 'Focus-visible：{focus}；绝不移除。',
      disabled: '禁用：{disabled}；无悬停效果。',
      selected: '选中：{selected}。',
    },
    parts: {
      primary: '主要按钮',
      secondary: '次要按钮',
      ghost: '幽灵按钮',
      input: '输入框和下拉选择',
      card: '卡片',
      nav: '导航栏',
      chip: '标签和徽章',
      link: '链接',
      table: '表格',
      dialog: '对话框',
      icons: '图标',
    },
    layout: '布局与响应式',
    patterns: '使用这些页面版式，并在不同页面之间交替使用：',
    grid: '网格：12列，间距{gutter}px；内容宽度最大{max}px，居中。',
    breakpoints: '断点：',
    steps: {
      small: '640px以下：单列；每级标题降低一级；左右边距{margin}px。',
      medium: '640至1023px：最多6列；导航收起为菜单按钮。',
      large: '1024至1279px：12列，显示完整导航栏。',
      wide: '1280px及以上：内容保持{max}px宽；只有周围的留白增大。',
    },
    pictures: '配图',
    photos: '照片处理：{photos}。',
    frames: '图框：{name}（{detail}）。',
    pattern: '给图像模型的图片提示词；将{subject}替换为图片所展示的内容：',
    materials: '其他物料',
    slides:
      '幻灯片：1920×1080px；标题{title}px（标题1的2倍）；正文至少24px；每页只讲一个观点；交替使用上述页面版式。',
    documents: '文档：正文{body}pt；标题{h4}、{h3}、{h2}和{h1}pt；颜色和字体族与上述相同。',
    posters: '海报：先确定展示字号（宽1080px时为{display}px）；其余文字都明显更小。',
    never: '禁止事项',
    tokensOnly: '绝不使用上述令牌之外的颜色、字体、字号、圆角或阴影。',
    failing: '绝不在{bg}上设置{fg}文字：{ratio}:1未达到AA标准。',
  },
  forUserKind: (name, kind) => `以${name}风格设计${KIND_ZH[kind]}。`,
  subject:
    '每张图片的提示词都按上述模板编写，将`{subject}`替换为一句直白的描述，列出所有必须出现的元素，例如：“Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book.”图片中不得出现文字、标志或人脸。',
  video: {
    intro: '制作{name}风格的视频。',
    motion: '动效',
    rules: '视频',
    personalities: {
      calm: '平静：从容柔和，没有任何弹跳。缓动：ease-out。',
      smooth:
        '流畅：元素滑动约12px到位，平稳停住，不过冲。缓动：cubic-bezier(0.22, 1, 0.36, 1)，一种强烈的ease-out。',
      spring: '弹性：元素从96％开始放大，略有过冲，然后回稳。缓动：弹簧曲线。',
      'stop-motion':
        '定格动画：每个动作分成4个清晰可见的步骤，如同逐帧拍摄；每个元素落位时随机倾斜，最多1°。',
      showcase:
        '展示：由一个标志性动作带起全部活力，其余元素保持安静。缓动：cubic-bezier(0.22, 1, 0.36, 1)。',
    },
    parts: {
      heading: '标题和数字',
      text: '文字和按钮',
      picture: '图片',
      other: '图标、图表和形状',
    },
    entrance: '{part}入场：{effect}，{ms}ms（{frames}帧）',
    stagger:
      '错开{ms}ms（{frames}帧），从引发动作的元素向外依次展开；每个元素在前一个完成三分之一时开始。',
    exit: '退场{min}–{max}ms，比入场短40–50％，且加速离开，或随镜头一起移出；绝不在停留之后淡出。',
    emphasis: '强调：{effect}，仅一次，用于关键数字或行动号召。',
    noEmphasis: '用大小和颜色来强调，而不是用动效。',
    transition:
      '标志性转场，取自该风格自身的媒介（纸张折叠或撕开、墨迹洇开、照片透过其中某个物体打开）：{effect}，{ms}ms（{frames}帧），用在最关键的那次切镜上。',
    effects: {
      fade: '淡入',
      'fly-up': '从下方升起到位',
      'fly-left': '从左侧滑入',
      zoom: '从略小的尺寸放大',
      wipe: '擦除式显现',
      typewriter: '逐字打出',
      pulse: '脉动一下',
      grow: '略微放大后回稳',
      teeter: '左右轻轻摇晃一下',
      spin: '整整转一圈',
    },
    transitions: {
      fade: '底色从画面里的某个物体涌出，再褪去，露出下一个镜头',
      dissolve: '以两个镜头共有的形状或颜色做match cut',
      push: '下一个镜头顺着画面中已有的运动方向，把旧镜头推出画面',
      wipe: '用画面世界里的某个形状做擦除（页面边缘、一道笔触、横穿画面的物体）',
      zoom: '镜头穿过一个物体（一扇窗、一个字母、一个圆点），推进到下一个镜头',
      cover: '下一个镜头跟在横穿画面的物体后面，滑入并盖住旧镜头',
      uncover: '旧镜头像翻页或抽走卡片一样滑开，露出下一个镜头',
      split: '画面沿着画中的一条线裂开',
      morph: '共有元素移向各自的新位置',
      circle: '光圈从画面中的某个物体（太阳、圆点、镜头）处张开',
    },
    frame:
      '画面：16:9（1920 × 1080）或9:16（1080 × 1920），30 fps。文字和人脸保持在安全区内，距每条边缘5％；9:16时还要避开顶部15％和底部20％，那里是应用放置按钮的位置。',
    shots:
      '每个镜头{min}–{max}s；每个镜头都要说明主体在做什么（要用动作动词，“出现”不算）。上面的版式在镜头之间轮换使用。',
    subject:
      '拍一个主体，而不是一页：{subject}在每个镜头里都有动作（移动、转动、倾斜、落定），并带着视线越过各次切镜；至少一半的镜头里有东西在转动。',
    subjects: {
      photo: '从照片里抠出的一件真实物体（一条船、一只杯子、一辆自行车）',
      painting: '一件画出来的物体（一条船、一个水果、一只鸟）',
      drawing: '一件自己一笔笔画出来的线描物体',
      print: '一个印刷图案，像木刻版或印章那样刻出（一只鸟、一把钥匙、一轮太阳）',
      craft: '一件纸艺或手工物体（一只剪纸鸟、一条折纸船、一颗缝制的心）',
      digital: '一件扁平矢量物体或图标',
      'art-movement': '一件用该流派自身造型画出的物体',
      'east-asian': '一件毛笔画出的物体（一条鱼、一根枝条、一弯月亮）',
      'world-folk': '一个民间图案（一只鸟、一朵花、一个人物）',
      design: '一件表现得像实物的几何物体（一个圆盘加一个把手：一口被提起、倾斜、放下的锅）',
      animation: '一个按该风格画出的角色或道具',
      genre: '一件代表该类型的标志性物体',
      literature: '一件来自故事世界的物体（一本书、一盏灯、一封信）',
      profession: '一件该行业的工具或产品',
      'world-contemporary': '一件来自该文化街头和屏幕的物体',
    },
    phrase:
      '一次只出现一句1–5个词的短语，字号只用一种；结束画面之前不要出现带副标题的标题，结束画面也要继续动（主体漂移1–2％或转动1–3°）。',
    cuts: '每次切镜都要有画面内的起因（物体掠过镜头、放大到超出画面，或被镜头穿过）；转场用3–5种，硬切最多占三分之一，不用交叉淡化。',
    density:
      '每个镜头只有一个主角动作，同时运动的元素最多占三分之一；除最后一帧外，画面静止不超过1.5s；落定的标题保持不动。',
    read: '一行文字落定后，停留0.5s，外加每个词0.3s；中文、日文或韩文停留1.5s，外加每4.5个字符1s。',
    photos:
      '照片：是用来走进去的地方，而不是一张用来缩放的静态幻灯片：推近到文字所指的细节，滑动着展开，或穿过照片里的一扇窗。缓慢放大（Ken Burns）只是质感，从来不是镜头的主意，并保持在约1.15倍以内。标题可以放在主体后面、主体抠像图层下方，该抠像图层相对照片的位移不超过3–4px。',
    realism:
      '真实感：整部片子统一一套调色和颗粒；清晰锐利的矢量形状不要叠在柔和的照片上；沉重的物体移动缓慢；快速移动必须带运动模糊。',
    captions:
      '字幕：置于安全区内的底部居中，最多两行，速度绝不超过每秒25个字符；位于繁杂的画面上时，衬一块深色半透明底板。只有在必须保持底部空出时，才把字幕移到顶部。',
    beat: '有音乐时，在节拍上切镜，并让关键元素的入场落在节拍上；没有音乐时，待最后一段文字读完再切镜。',
    loop: '发布到社交信息流、短于15s的片段要能循环：最后一帧自然衔接回第一帧。更长的视频以定格的最后一帧收尾，该帧至少停留2s。',
  },
}
