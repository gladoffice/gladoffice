/** Canonical template categories — every template uses exactly one */
export const TEMPLATE_CATEGORIES = [
  { id: 'social-post', label: 'Social Post', fr: 'Post réseaux sociaux', zh: '社交帖子', width: 1080, height: 1080 },
  { id: 'social-story', label: 'Story', fr: 'Story', zh: '社交故事', width: 1080, height: 1920 },
  { id: 'presentation', label: 'Presentation', fr: 'Présentation', zh: '演示文稿', width: 1920, height: 1080 },
  { id: 'poster', label: 'Poster', fr: 'Affiche', zh: '海报', width: 1296, height: 1728 },
  { id: 'flyer', label: 'Flyer', fr: 'Flyer', zh: '传单', width: 794, height: 1123 },
  { id: 'business-card', label: 'Business Card', fr: 'Carte de visite', zh: '名片', width: 525, height: 300 },
  { id: 'resume', label: 'Resume', fr: 'CV', zh: '简历', width: 816, height: 1056 },
  { id: 'letterhead', label: 'Letterhead', fr: 'Papier à en-tête', zh: '信纸', width: 816, height: 1056 },
  { id: 'invitation', label: 'Invitation', fr: 'Invitation', zh: '邀请函', width: 1000, height: 1400 },
  { id: 'certificate', label: 'Certificate', fr: 'Certificat', zh: '证书', width: 1123, height: 794 },
  { id: 'menu', label: 'Menu', fr: 'Menu', zh: '菜单', width: 794, height: 1123 },
  { id: 'newsletter', label: 'Newsletter', fr: 'Newsletter', zh: '简报', width: 816, height: 1056 },
  { id: 'youtube-thumbnail', label: 'YouTube Thumbnail', fr: 'Miniature YouTube', zh: 'YouTube 封面', width: 1280, height: 720 },
  { id: 'banner', label: 'Banner', fr: 'Bannière', zh: '横幅', width: 1500, height: 500 },
  { id: 'card', label: 'Card', fr: 'Carte', zh: '卡片', width: 1400, height: 1000 },
  { id: 'infographic', label: 'Infographic', fr: 'Infographie', zh: '信息图', width: 800, height: 2000 },
  { id: 'logo', label: 'Logo', fr: 'Logo', zh: '标志', width: 500, height: 500 },
  { id: 'quote', label: 'Quote', fr: 'Citation', zh: '语录', width: 1080, height: 1080 },
  { id: 'announcement', label: 'Announcement', fr: 'Annonce', zh: '公告', width: 1080, height: 1350 },
  { id: 'planner', label: 'Planner & Schedule', fr: 'Planning', zh: '计划表', width: 816, height: 1056 },
  { id: 'calendar', label: 'Calendar', fr: 'Calendrier', zh: '日历', width: 1123, height: 794 },
  { id: 'brochure', label: 'Brochure', fr: 'Brochure', zh: '宣传册', width: 1123, height: 794 },
  { id: 'email', label: 'Email', fr: 'E-mail', zh: '电子邮件', width: 600, height: 1100 },
  { id: 'video', label: 'Landscape Video', fr: 'Vidéo paysage', zh: '横版视频', width: 1920, height: 1080 },
  { id: 'mobile-video', label: 'Mobile Video', fr: 'Vidéo mobile', zh: '竖版视频', width: 1080, height: 1920 },
  { id: 'photo-collage', label: 'Photo Collage', fr: 'Pêle-mêle photo', zh: '照片拼贴', width: 1080, height: 1080 },
  { id: 'doc', label: 'Doc', fr: 'Document', zh: '文档', width: 816, height: 1056 },
  { id: 'whiteboard', label: 'Whiteboard', fr: 'Tableau blanc', zh: '白板', width: 1920, height: 1080 },
  { id: 'website', label: 'Website', fr: 'Site web', zh: '网页', width: 1440, height: 1024 },
  { id: 'worksheet', label: 'Worksheet & Sheet', fr: 'Fiche de travail', zh: '工作表', width: 816, height: 1056 },
  { id: 'mobile-app', label: 'Mobile App', fr: 'Appli mobile', zh: '手机应用', width: 390, height: 844 },
] as const

export type TemplateCategoryId = (typeof TEMPLATE_CATEGORIES)[number]['id']

/** Localized category label */
export function categoryLabel(id: string, locale: string): string {
  const cat = TEMPLATE_CATEGORIES.find((c) => c.id === id)
  if (!cat) return id
  if (locale === 'fr') return cat.fr
  if (locale === 'zh') return cat.zh
  return cat.label
}
