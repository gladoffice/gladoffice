import { registerLocaleDict } from '@artboard/editor'

/**
 * Translations for every UI string used by the web app (gallery, home page,
 * editor shell). Keys are the exact English source strings passed to t()/tr().
 */

registerLocaleDict('fr', {
  // SiteNav / SiteFooter
  Templates: 'Modèles',
  'Start designing': 'Créer un design',
  Language: 'Langue',
  'free & open-source design editor': 'éditeur de design gratuit et open source',
  'Apache-2.0 License': 'Licence Apache-2.0',

  // HomePage
  'Design anything.': 'Créez tout.',
  'Own everything.': 'Possédez tout.',
  'Posters, presentations, social posts, résumés and more — a beautiful editor with every Google font and a growing library of templates. Your work never leaves your device.':
    'Affiches, présentations, posts pour les réseaux, CV et bien plus — un bel éditeur avec toutes les polices Google et une bibliothèque de modèles qui ne cesse de grandir. Votre travail ne quitte jamais votre appareil.',
  'Search thousands of templates — “birthday”, “minimal resume”, “sale”…':
    'Recherchez parmi des milliers de modèles — « anniversaire », « CV minimaliste », « soldes »…',
  Search: 'Rechercher',
  'Instagram Post': 'Post Instagram',
  'Instagram Story': 'Story Instagram',
  'Presentation 16:9': 'Présentation 16:9',
  'Poster 18×24 in': 'Affiche 18×24 po',
  'Flyer A4': 'Flyer A4',
  Resume: 'CV',
  'Business Card': 'Carte de visite',
  'YouTube Thumbnail': 'Miniature YouTube',
  'Open .oab file…': 'Ouvrir un fichier .oab…',
  'Recent designs': 'Créations récentes',
  'Delete design': 'Supprimer la création',
  Delete: 'Supprimer',
  'Browse by category': 'Parcourir par catégorie',
  'Start from a template': 'Partir d’un modèle',
  'Browse all': 'Parcourir les',

  // TemplateCard
  'Opening…': 'Ouverture…',
  'Click to edit': 'Cliquer pour modifier',
  'Searching…': 'Recherche…',
  Presentations: 'Présentations',
  Websites: 'Sites web',
  'Mobile apps': 'Applis mobiles',
  'More kinds of templates': 'Autres types de modèles',
  'See all': 'Tout voir',
  'Use this template': 'Utiliser ce modèle',

  // TemplatesPage
  Categories: 'Catégories',
  'All templates': 'Tous les modèles',
  Clear: 'Effacer',
  All: 'Tout',
  Portrait: 'Portrait',
  Landscape: 'Paysage',
  Square: 'Carré',
  template: 'modèle',
  templates: 'modèles',
  'No templates found': 'Aucun modèle trouvé',
  'Try a different keyword or category.': 'Essayez un autre mot-clé ou une autre catégorie.',
  'Made with': 'Créé avec',
  'Long page': 'Page longue',

  // EditorPage
  'Design not found': 'Création introuvable',
  'Back to home': 'Retour à l’accueil',

  // docs.ts
  'just now': 'à l’instant',
})

registerLocaleDict('zh', {
  // SiteNav / SiteFooter
  Templates: '模板',
  'Start designing': '开始设计',
  Language: '语言',
  'free & open-source design editor': '免费开源的设计编辑器',
  'Apache-2.0 License': 'Apache-2.0 许可证',

  // HomePage
  'Design anything.': '设计一切。',
  'Own everything.': '拥有一切。',
  'Posters, presentations, social posts, résumés and more — a beautiful editor with every Google font and a growing library of templates. Your work never leaves your device.':
    '海报、演示文稿、社交帖子、简历等等——精美的编辑器，内置全部 Google 字体和持续增长的模板库。您的作品永远不会离开您的设备。',
  'Search thousands of templates — “birthday”, “minimal resume”, “sale”…':
    '搜索海量模板——“生日”“简约简历”“促销”…',
  Search: '搜索',
  'Instagram Post': 'Instagram 帖子',
  'Instagram Story': 'Instagram 快拍',
  'Presentation 16:9': '演示文稿 16:9',
  'Poster 18×24 in': '海报 18×24 英寸',
  'Flyer A4': 'A4 传单',
  Resume: '简历',
  'Business Card': '名片',
  'YouTube Thumbnail': 'YouTube 封面',
  'Open .oab file…': '打开 .oab 文件…',
  'Recent designs': '最近的设计',
  'Delete design': '删除设计',
  Delete: '删除',
  'Browse by category': '按类别浏览',
  'Start from a template': '从模板开始',
  'Browse all': '浏览全部',

  // TemplateCard
  'Opening…': '打开中…',
  'Click to edit': '点击编辑',
  'Searching…': '搜索中…',
  Presentations: '演示文稿',
  Websites: '网页',
  'Mobile apps': '手机应用',
  'More kinds of templates': '更多类型的模板',
  'See all': '查看全部',
  'Use this template': '使用此模板',

  // TemplatesPage
  Categories: '类别',
  'All templates': '全部模板',
  Clear: '清除',
  All: '全部',
  Portrait: '竖版',
  Landscape: '横版',
  Square: '方形',
  template: '个模板',
  templates: '个模板',
  'No templates found': '未找到模板',
  'Try a different keyword or category.': '试试其他关键词或类别。',
  'Made with': '创作模型',
  'Long page': '长页面',

  // EditorPage
  'Design not found': '未找到该设计',
  'Back to home': '返回首页',

  // docs.ts
  'just now': '刚刚',
})

// ── designs manager, template preview, gallery filters, backups
registerLocaleDict('fr', {
  'No account. No cloud. Your designs stay on your device.':
    'Pas de compte. Pas de cloud. Vos créations restent sur votre appareil.',
  'Free · Open source · Works offline · No account':
    'Gratuit · Open source · Fonctionne hors ligne · Sans compte',
  'Search by name, tag or style': 'Recherche par nom, tag ou style',
  'My designs': 'Mes designs',
  'All my designs': 'Tous mes designs',
  Preview: 'Aperçu',
  Use: 'Utiliser',
  Size: 'Format',
  Pages: 'Pages',
  'Photos to add': 'Photos à ajouter',
  'None — ready to edit': 'Aucune — prêt à modifier',
  'Opens as your own copy — the template stays untouched.':
    'S’ouvre comme votre propre copie — le modèle reste intact.',
  'No photos needed': 'Sans photos à ajouter',
  'Made with: any model': 'Créé avec : tous les modèles',
  Color: 'Couleur',
  Red: 'Rouge',
  Orange: 'Orange',
  Yellow: 'Jaune',
  Green: 'Vert',
  Teal: 'Turquoise',
  Blue: 'Bleu',
  Purple: 'Violet',
  Pink: 'Rose',
  Black: 'Noir',
  White: 'Blanc',
  'This is not an Artboard backup file.': 'Ce n’est pas un fichier de sauvegarde Artboard.',
  'designs backed up': 'designs sauvegardés',
  'designs restored': 'designs restaurés',
  'already up to date': 'déjà à jour',
  'Delete this design?': 'Supprimer ce design ?',
  'will be removed from this browser. This cannot be undone.':
    'sera supprimé de ce navigateur. Cette action est irréversible.',
  designs: 'designs',
  'stored only in this browser': 'enregistrés uniquement dans ce navigateur',
  'protected from automatic clean-up': 'protégés contre le nettoyage automatique',
  'Back up all': 'Tout sauvegarder',
  'Restore backup…': 'Restaurer une sauvegarde…',
  'Your designs never leave this device — which also means clearing this site’s data deletes them. Back up now and then to keep a copy you can restore anywhere.':
    'Vos designs ne quittent jamais cet appareil — ce qui signifie aussi qu’effacer les données de ce site les supprime. Sauvegardez de temps en temps pour garder une copie restaurable partout.',
  'No backup yet.': 'Aucune sauvegarde pour l’instant.',
  'Last backup: today.': 'Dernière sauvegarde : aujourd’hui.',
  'Last backup:': 'Dernière sauvegarde : il y a',
  'days ago': 'jours',
  'Search your designs': 'Rechercher dans vos designs',
  Sort: 'Trier',
  'Last edited': 'Dernière modification',
  Name: 'Nom',
  'No designs yet': 'Pas encore de design',
  'Start from a template or a blank page.': 'Partez d’un modèle ou d’une page blanche.',
  'Browse templates': 'Parcourir les modèles',
  Open: 'Ouvrir',
  Rename: 'Renommer',
  'Copy of': 'Copie de',
  Download: 'Télécharger',
  Duplicate: 'Dupliquer',
  Cancel: 'Annuler',
  'Your designs live only in this browser. Save a backup file so clearing site data can never erase them.':
    'Vos designs ne vivent que dans ce navigateur. Enregistrez une sauvegarde pour qu’un effacement des données du site ne puisse jamais les faire disparaître.',
  'Back up now': 'Sauvegarder maintenant',
  Later: 'Plus tard',
})

registerLocaleDict('zh', {
  'No account. No cloud. Your designs stay on your device.':
    '无需账号，无需云端。您的设计只保存在您的设备上。',
  'Free · Open source · Works offline · No account': '免费 · 开源 · 可离线使用 · 无需账号',
  'Search by name, tag or style': '按名称、标签或风格搜索',
  'My designs': '我的设计',
  'All my designs': '我的全部设计',
  Preview: '预览',
  Use: '使用',
  Size: '尺寸',
  Pages: '页数',
  'Photos to add': '需添加的照片',
  'None — ready to edit': '无，可直接编辑',
  'Opens as your own copy — the template stays untouched.':
    '将以您自己的副本打开，模板本身不受影响。',
  'No photos needed': '无需添加照片',
  'Made with: any model': '创作模型：全部',
  Color: '颜色',
  Red: '红色',
  Orange: '橙色',
  Yellow: '黄色',
  Green: '绿色',
  Teal: '青色',
  Blue: '蓝色',
  Purple: '紫色',
  Pink: '粉色',
  Black: '黑色',
  White: '白色',
  'This is not an Artboard backup file.': '这不是 Artboard 备份文件。',
  'designs backed up': '个设计已备份',
  'designs restored': '个设计已恢复',
  'already up to date': '个已是最新',
  'Delete this design?': '删除这个设计？',
  'will be removed from this browser. This cannot be undone.': '将从此浏览器中删除，且无法恢复。',
  designs: '个设计',
  'stored only in this browser': '仅保存在此浏览器中',
  'protected from automatic clean-up': '已防止被浏览器自动清理',
  'Back up all': '全部备份',
  'Restore backup…': '恢复备份…',
  'Your designs never leave this device — which also means clearing this site’s data deletes them. Back up now and then to keep a copy you can restore anywhere.':
    '您的设计从不离开这台设备，这也意味着清除本站数据会把它们一并删除。请不时备份一下，这样在任何地方都能恢复。',
  'No backup yet.': '还没有备份过。',
  'Last backup: today.': '上次备份：今天。',
  'Last backup:': '上次备份：',
  'days ago': '天前',
  'Search your designs': '搜索我的设计',
  Sort: '排序',
  'Last edited': '最近编辑',
  Name: '名称',
  'No designs yet': '还没有设计',
  'Start from a template or a blank page.': '从模板或空白页面开始吧。',
  'Browse templates': '浏览模板',
  Open: '打开',
  Rename: '重命名',
  'Copy of': '副本 -',
  Download: '下载',
  Duplicate: '创建副本',
  Cancel: '取消',
  'Your designs live only in this browser. Save a backup file so clearing site data can never erase them.':
    '您的设计只保存在此浏览器中。保存一份备份文件，即使清除了网站数据也不会丢失。',
  'Back up now': '立即备份',
  Later: '稍后',
})
