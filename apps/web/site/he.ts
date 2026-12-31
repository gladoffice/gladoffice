// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'פתיחת {brand}',
  navAbout: 'אודות',
  navPrivacy: 'פרטיות',
  navLicenses: 'רישיונות',
  navStyles: 'סגנונות',
  navHelp: 'עזרה',
  navDocs: 'תיעוד למפתחים',
  opensInNewTab: 'נפתח בכרטיסייה חדשה',

  // Not found (404.html)
  notFoundTitle: 'הדף לא נמצא',
  notFoundText: 'אין דבר בכתובת הזו. ייתכן שהקישור אינו עדכני או שהוקלד באופן שגוי.',

  // About
  aboutTitle: 'אודות {brand}',
  aboutDescription:
    'יישום משרדי בקוד פתוח עם דגש על פרטיות, לדפדפן ולמחשב: מסמכים, גיליונות אלקטרוניים, מצגות, PDF, עיצוב, וידאו, תמונות, מוזיקה ועוד. ללא הרשמה וללא מעקב',
  aboutIntro: '{brand} היא חבילת יישומים משרדיים חינמית בקוד פתוח לדפדפן ולשולחן העבודה.',
  aboutApps:
    'החבילה כוללת כלים למסמכים, גיליונות אלקטרוניים, מצגות, PDF, עיצוב, הדמיות של אתרים ואפליקציות, וידאו, תמונות, ציור וקטורי, מוזיקה, שמע, קוד וטקסט.',
  aboutNoAccount: 'אין צורך בחשבון ואין מעקב.',
  aboutOffline: 'פועלת ללא חיבור לאינטרנט.',
  aboutLocal: 'הקבצים שלך נשארים במכשיר שלך.',
  aboutFormats: 'פותחת ושומרת קובצי Word, Excel, PowerPoint וכן PDF.',
  aboutAi:
    'אפשר להשתמש ב-AI עם ספק לבחירתך. זיהוי טקסט, הסרת רקע, הסרת עצמים והמרת טקסט לדיבור פועלים במכשיר שלך.',
  versionHeading: 'גרסה',
  version: 'גרסה {version}',
  licensesPointer: 'קוד מקור, רישיונות והרשאות: {licenses}.',
  footerLicence: 'טקסט {text} · תמונות {pictures} · קוד {code}',
  connectorPointer:
    'כלי AI במחשב שלך, כגון Claude Code או Codex, יכולים לעבוד בתוך GladOffice באמצעות {connector}.',
  licenseLink: 'רישיון',
  thirdPartyNotices: 'הודעות צד שלישי',
  noticeLink: 'הודעה',
  converterText:
    'הממיר האופציונלי פותח ושומר קבצים ישנים יותר של Office ושל OpenDocument (doc, xls, ppt, odt, ods, odp וכן rtf) באמצעות LibreOffice, שנבנתה עבור WebAssembly ומורשית לפי Mozilla Public License 2.0. קוד המקור שלה: {libreoffice}. השינויים שלנו בה והתסריטים שבונים אותה: {buildScripts}.',
  contactHeading: 'יצירת קשר',
  contactText: 'נשמח לקבל שאלות והצעות בכתובת {email}.',
  privacyPointer: 'כיצד GladOffice מטפלת בנתונים שלך: {privacy}.',

  // Licences & credits
  licensesTitle: 'רישיונות וקרדיטים',
  licensesDescription:
    'רישיונות, הרשאות וקרדיטים עבור GladOffice, הספריות שלה והיצירות שאתה יוצר באמצעותה.',
  openSourceHeading: 'קוד פתוח',
  openSourceText:
    'GladOffice היא תוכנה בקוד פתוח ברישיון Apache License 2.0 ({license}). קוד המקור זמין בכתובת {github}. רכיבי צד שלישי כפופים לרישיונות שלהם.',
  ownershipHeading: 'הקבצים שלך שייכים לך',
  ownershipText: 'המסמכים והיצירות האחרות שאתה יוצר שייכים לך. איננו טוענים לזכויות כלשהן בהם.',
  permissionHeading: 'הרשאה נוספת ליצירות שלך',
  permissionText:
    'בנוסף, אפשר להשתמש במסמכים, בשקופיות, באתרים, בסרטונים, במוזיקה וביצירות אחרות שיצרת באמצעות התבניות, התמונות, הסמלים, המוזיקה והצלילים של GladOffice לכל מטרה, לרבות שימוש מסחרי, ללא ייחוס וללא צירוף הודעת רישיון כלשהי.',
  permissionScope: 'הרשאה זו נוגעת ליצירות שלך. גופנים ורכיבי צד שלישי כפופים לרישיונות שלהם.',
  templatesHeading: 'תבניות',
  templatesText: 'התבניות של GladOffice נוצרות בידי התורמים לפרויקט בעזרת AI.',
  websiteTextHeading: 'טקסטים באתרים והנחיות',
  websiteText:
    'הטקסטים שמופיעים רק באתרי GladOffice, כלומר תיאורי הסגנונות באתר הסגנונות והמאמרים באתר העזרה, מופצים ברישיון {ccBySa}. טקסטים שנכללים גם ביישום או בכלי שורת הפקודה, כמו המדריכים לבינה מלאכותית והעזרה בתוך היישום, מופצים עם הקוד ברישיון Apache 2.0.',
  promptsText: 'ההנחיות הזמינות להעתקה באתר הסגנונות וביישום מוקדשות לנחלת הכלל לפי {cc0}.',
  promptsCheck:
    'לפני השימוש במה שה־AI מפיק מהנחיה, יש לבדוק את התוצאה ולוודא שאינה מפרה זכויות של אחרים.',
  picturesHeading: 'תמונות',
  picturesText:
    'התמונות של GladOffice נוצרות בידי התורמים לפרויקט בעזרת AI ומוקדשות לנחלת הכלל לפי CC0 1.0 Universal.',
  illustrationsText:
    'חלק מהדמויות בספריית משאבי SVG הן איורים מתוך ארבע ערכות שהוקדשו לנחלת הכלל לפי CC0 1.0. את Humaaans ואת Open Peeps יצר Pablo Stanley, ואת Toon Characters 1 ואת Shape Characters יצר Kenney. תודה ליוצרי הערכות. לשימוש ב־GladOffice, האיורים חולקו מחדש לחלקים נפרדים ולכל איור הותאם שלד להנפשה. הדמויות מ־Open Peeps נצבעו באמצעות פלטת הצבעים הרשמית של הערכה. המקור של כל איור מצוין במסמך “{assets}”.',
  iconsHeading: 'סמלים',
  iconLibrariesText:
    'הסמלים מגיעים מספריות סמלים של צד שלישי: Phosphor Icons, Octicons וכן Fluent UI System Icons ברישיון MIT, וכן Lucide ברישיון ISC. הרישיונות המלאים שלהן נמצאים במסמך “{notices}”.',
  fontsHeading: 'גופנים',
  fontsText:
    'כל משפחות הגופנים הכלולות בחבילה GladOffice מורשות לפי SIL Open Font License (OFL) או Apache 2.0. מותר להטמיע אותן במסמכים. שמות גופנים שמורים וכל שינוי מקומי בשמות מתועדים במסמך “{notice}” וברישיונות הגופנים שבמסמך “{notices}”. אסור למכור קובצי גופנים ברישיון OFL בפני עצמם.',
  musicHeading: 'מוזיקה וצלילים',
  musicIntro:
    'המוזיקה והצלילים בחבילה GladOffice נשמרים כתווים או כפרמטרים לסינתזה בקוד, ולא כהקלטות.',
  musicScores:
    'קובץ .gladmusic מכיל נתוני תווים: תווים, מקצב ובחירת כלי נגינה. קובצי התווים של היצירות המקוריות ושל היצירות הקלאסיות כאחד כפופים לתנאי CC0 1.0 Universal; ראה {scoreLicense}.',
  musicSources:
    'התווים הקלאסיים מגיעים ממהדורות מודפסות בנחלת הכלל ומקידודים בתנאי CC0 או בנחלת הכלל. תודה למקורות OpenScore, PDMX, Mutopia ולמקורות האחרים המפורטים במסמך “{notice}”.',
  musicSynth:
    'הצליל נוצר בדפדפן שלך באמצעות הסינתיסייזר של GladOffice (קוד ברישיון Apache-2.0). צלילי כלי הנגינה מוגדרים בקובצי פרמטרים של הסינתיסייזר, שהם חלק מהתוכנה ברישיון Apache-2.0. הפרמטרים הותאמו להקלטות בתנאי CC0 או בנחלת הכלל, וההקלטות אינן מופצות עם התוכנה. המקורות נמצאים במסמכים “{notice}” וכן “{assets}”.',
  musicEffects:
    'הסינתיסייזר יוצר אפקטים קוליים מפרמטרים לסינתזה המוגדרים בקוד (Apache-2.0). חלק מהפרמטרים נגזרו מניתוח הקלטות ייחוס שאינן מופצות עם התוכנה. אפשר לעיין בסעיף “Sound effects analysed from recordings” במסמך “{assets}”.',
  musicExports:
    'מוזיקה וצלילים שאתה מייצא או משלב במצגות שלך הם יצירות שלך לפי ההרשאה הנוספת שלעיל. זה כולל MP3, WAV, FLAC, M4A, תווים בפורמטים PDF/PNG/SVG וסרטונים.',
  builtOnHeading: 'רכיבים שעליהם מבוססת התוכנה וקוד מקור',
  builtOnIntro: 'GladOffice משתמשת בעיקר במנועים ובספריות הבאים של צד שלישי (בין היתר):',
  builtOnSvelte: 'Svelte (כמעט כל הממשק, למעט Sheets);',
  builtOnText:
    'GenOffice מאת Mainfunc, Inc. (Genspark), Apache-2.0 (עורך המסמכים והמנועים שקוראים, כותבים וממירים קובצי .docx, .xlsx וכן .pptx);',
  builtOnDocs: 'Tiptap וכן ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc וכן Calamine (Sheets);',
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract ו-QuickJS (לטיפול ב-PDF; ‏Tesseract מזהה גם טקסט בתמונות);',
  builtOnCode: 'CodeMirror, marked, KaTeX וכן Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow וכן tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz וכן Mediabunny (פריסה, גופנים ווידאו).',
  builtOn3d: 'three.js (מודלים וסצנות 3D).',
  builtOnPictures:
    'ONNX Runtime, U²-Net (הסרת רקע מתמונות) ו-MI-GAN (הסרת עצמים ופגמים; המודל אומן על מערך הנתונים Places2, שיוצריו מעמידים לשימוש במחקר אקדמי ולמטרות חינוך);',
  builtOnUpscale:
    'Real-ESRGAN (להגדלת תמונות; המפתחים אימנו את המודל על מאגרי התמונות DF2K ו-OST. המאגר DIV2K, הכלול ב-DF2K, ״זמין למטרות מחקר אקדמי בלבד״);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba וכן pypinyin (המרת טקסט לדיבור במצב לא מקוון; נתוני האימון של הקולות הסיניים של Kokoro נרכשו ברישיון מאת LongMaoData).',
  builtOnSpeechToText: 'Whisper, Silero VAD ו-OpenCC (המרת דיבור לטקסט במצב לא מקוון);',
  enginesText:
    'הרישיונות והקרדיטים שלהם נמצאים במסמך “{notices}”; דברי תודה נוספים נמצאים במסמך “{notice}”.',
  mtxText:
    'המפענח של MicroType Express (MTX) כפוף לרישיון MPL-2.0. קוד המקור שלו נמצא במאגר בנתיב {mtx}.',
  trademarksHeading: 'הצהרה',
  trademarksText:
    'GladOffice היא פרויקט עצמאי. אין לה זיקה לחברות Microsoft, Adobe, Genspark או לכל חברה או ארגון אחר. Word, Excel, PowerPoint, PDF ושמות אחרים המוזכרים הם סימני מסחר של בעליהם בהתאמה, ומשמשים רק לתיאור תאימות לפורמטים של קבצים.',
  sourceStatementText:
    'בפרויקט זה לא בוצעו פירוק לקוד אסמבלי או הנדסה לאחור של תוכנה קניינית כלשהי בעלת קוד סגור. כל הקוד והספריות החיצוניים שבהם הוא משתמש הם חופשיים ובקוד פתוח, ברישיונות מתירניים (כגון MIT, Apache 2.0 וכן BSD) או ברישיונות קופילפט חלש (MPL 2.0); הוא אינו משתמש בקוד כלשהו ברישיונות קופילפט חזק כגון GPL, AGPL או LGPL.',
  copyrightHeading: 'חששות בנוגע לזכויות יוצרים',
  copyrightText:
    'אם יש לך חשש בנוגע לזכויות יוצרים, נא לפנות לכתובת {email} ולציין את הפריט ואת הפרטים כדי שנוכל לבדוק את העניין.',
  scoreLicenseLink: 'רישיון תווים (CC0 1.0)',
  assetModificationsLink: 'שינויים בנכסים',

  // Connector (connector.html)
  connectorTitle: 'המחבר של GladOffice',
  connectorDescription:
    'יש להתקין את המחבר של GladOffice, התוכנית הקטנה שמאפשרת לכלי AI במחשב שלך לעבוד עם GladOffice.',
  connectorIntro:
    'כלי AI במחשב שלך, כגון Claude Code, Codex או Cursor, עובדים עם GladOffice באמצעות תוכנית קטנה באותו מחשב: המחבר של GladOffice. דף אינטרנט או הרחבת דפדפן אינם יכולים לשמש כתוכנית הזו, ולכן מתקינים אותה פעם אחת, מחוץ לדפדפן.',
  connectorInstallHeading: 'התקנה',
  connectorNode:
    'המחבר זקוק לתוכנה Node.js בגרסה 22.12 או חדשה יותר. יש להריץ במסוף את הפקודה המתאימה למערכת שלך: היא מחברת את הדפדפנים ואת כלי AI שלך בצעד אחד.',
  connectorMacLinux: 'התקנה במערכות macOS וכן Linux',
  connectorWindows: 'התקנה במערכת Windows (באמצעות PowerShell)',
  connectorDevelopers: 'למפתחים (npm)',
  connectorAfter:
    'לאחר מכן יש להפעיל מחדש את כלי AI שכבר פעלו, כדי שימצאו את המחבר, ולבחור באפשרות “נסה שוב” בהרחבת הדפדפן של GladOffice.',
  connectorRemoveHeading: 'הסרה',
  connectorRemove: 'כדי לנתק שוב את הדפדפנים ואת כלי AI שלך, יש להריץ:',
  connectorReleases:
    'תסריטי ההתקנה הם חלק מכל מהדורה של GladOffice ({releases}). הם בודקים אם Node.js מותקנת, ולאחר מכן מריצים את פקודת ההתקנה שלעיל.',
  copy: 'העתקה',
  copied: 'הועתק',

  // Privacy
  privacyTitle: 'פרטיות',
  privacyDescription: 'GladOffice אינה אוספת דבר עליך. המסמכים שלך לעולם אינם יוצאים מהמכשיר שלך.',
  privacyIntro:
    'GladOffice פועלת בדפדפן שלך. איננו אוספים דבר עליך, והמסמכים שלך לעולם אינם יוצאים מהמכשיר שלך.',
  noneHeading: 'מה אין אצלנו',
  noneAnalytics: 'אין ניתוח נתוני שימוש או סטטיסטיקות מכל סוג שהוא.',
  noneTracking: 'אין פרסום, ואין מעקב באמצעות תוספים של רשתות חברתיות.',
  noneAccounts: 'אין חשבונות.',
  noneCookies:
    'היישום אינו שולח לשרת עוגיות או נתונים דומים. המידע ש-GladOffice שומרת בדפדפן (הגדרות כגון שפה, ערכת נושא והשם להצגה בהערות; רשימת הקבצים האחרונים; עותקי שחזור) נועד רק להפעלת היישום. הוא נשאר בדפדפן, לעולם אינו מסונכרן בין מכשירים ונמחק כשמנקים את נתוני האתר הזה בדפדפן. בהגדרות אפשר לייצא את ההגדרות לקובץ ולייבא אותן בחזרה. אם רוצים, אפשר לכלול בקובץ גם מסמכים המאוחסנים בדפדפן. הקובץ נשאר במקום שבו נשמר, ומפתחות לספקי AI אינם מיוצאים לעולם. האתר עצמו סטטי; היישום פועל מקומית בדפדפן.',
  noneFonts:
    'אין גופנים חיצוניים. כל הגופנים מאוחסנים בדומיין שלנו; איננו משתמשים בשירות Google Fonts או בכל שירות גופנים אחר.',
  noneResources:
    'אין משאבים חיצוניים. תבניות וקבצים אחרים מאוחסנים בדומיין שלנו; איננו טוענים תוכן ישירות מאתרים אחרים באמצעות קישור או מטמיעים תוכן מהם.',
  documentsHeading: 'המסמכים שלך',
  documentsText:
    'מסמכים שפותחים, יוצרים ועורכים לעולם אינם יוצאים מהמכשיר. מלבד מה שנשלח לספק AI (בהמשך), יש שני חריגים, ושניהם ביוזמתך. כשאתר אחר שולח קובץ אל GladOffice ומאשרים לפתוח אותו, השמירה שולחת את הקובץ הערוך בחזרה לאותו אתר. ״שליטה מהטלפון״ ביישום שולחן העבודה שולחת את השקופיות ואת הערות הדובר אל הטלפון ברשת המקומית, ללא הצפנה. רשימת הקבצים האחרונים ועותקי השחזור המגינים על עבודה שטרם נשמרה נשמרים באחסון הדפדפן (IndexedDB). המטמון לשימוש לא מקוון מכיל רק את היישום ואת הקבצים שהוא מוריד מהאתרים שלנו (תבניות, תמונות, מוזיקה וגופנים, וכן את הממיר, נתוני זיהוי הטקסט, מודלי ה-AI והקולות לאחר השימוש בהם), ולעולם לא את המסמכים שלך.',
  aiHeading: 'AI',
  aiText:
    'ה-AI כבוי כברירת מחדל. לאחר הגדרת ספק AI משלך, תוכן מועבר אליו ישירות מהדפדפן רק בלחיצה על ״שליחה״ או בהפעלת פקודת AI, כמו ״תרגם מסמך״, ״בדיקת איות״ או ״צור תמונה״. ״בדיקת חיבור״ ו״שימוש בהגדרות האלה״ שולחות בדיקה קצרה. התוכן אינו עובר דרך שרת שלנו, והמפתחות נשארים במכשיר שלך. זיהוי טקסט, זיהוי דיבור, הסרת רקע, הסרת עצמים באמצעות AI, ״הגדלה ושיפור חכמים״, ״הפחתת רעש חכמה״ והמרת טקסט לדיבור אינם זקוקים לספק: הם פועלים במכשיר בעזרת מודלים ונתונים שמורידים מהאתר שלנו בשימוש הראשון, וכל מה שהם מעבדים נשאר במכשיר.',
  externalHeading: 'תוכן חיצוני במסמכים',
  externalText:
    'תמונות שמסמך מקשר אליהן באתרים אחרים אינן נטענות. GladOffice מציגה במקומן מציין מיקום או קישור, ולכן פתיחת מסמך אינה יוצרת קשר עם אתר אחר. תוכן מוטמע שהוספת בעצמך ב-Design, ב-Website & App או ב-Slides, כגון סרטון או מפה, נטען מאתר המקור רק לאחר לחיצה על תצוגה מקדימה. אתר שייצאת יטען אותו כרגיל. בחתימה על מסמך עם חותמת זמן נשלחת רק טביעת האצבע של החתימה לשרת חותמות הזמן שבחרת.',
  publishHeading: 'Publishing a website',
  publishText:
    'When you press Publish, GladOffice sends the website’s files and your access token straight from your device to the service you chose, Cloudflare or GitHub, and to no one else. Nothing is sent before that. Anyone can open the published site, and everyone can see the files of a public repository.',
  publishToken:
    'The token is never part of a document or a settings backup. In the desktop app it is kept in your system’s keychain or, when there is none, only until you close the app. In the web app, which publishes only to GitHub, it is kept in memory until you close or reload the page or, if you choose to remember it, unencrypted in this browser until you clear the site’s data. Forget token removes it at any time.',
  publishKept:
    'The document remembers where the website is: for Cloudflare the account, name and address, for GitHub the repository, branch and folder. The repository also holds the document’s internal id and a list of the website’s files.',
  logsHeading: 'יומני שרת',
  logsText:
    'האתר מורכב מדפים סטטיים המאוחסנים אצל Cloudflare; איננו מפעילים שרת משלנו ואיננו שומרים יומני גישה. כדי לספק דפים ולחסום מתקפות, Cloudflare מעבדת פרטים טכניים של כל ביקור (כגון כתובת IP ופרטי הדפדפן, ועוגיית אבטחה בעת הצורך) בכפוף ל{cloudflarePolicy}, ולא בשליטתנו. כיבינו כל תכונת סטטיסטיקה אופציונלית של Cloudflare (כגון Web Analytics ותובנות על ביצועי הדפדפן), ובדפים שלנו אין תסריט לניתוח נתוני שימוש מכל סוג שהוא; לוח הבקרה מציג רק את הסיכומים המובנים של הפלטפורמה, ולעולם לא מבקרים בודדים.',
  cloudflarePolicy: 'מדיניות הפרטיות שלה עצמה',
  logsOtherSites:
    'שאר האתרים שלנו תחת gladoffice.com (אתרי התבניות, tmpl…; אתרי הגופנים, font…; אתרי התמונות, img…; התמונות באתר הסגנונות, thumb… ו-preview…; מאגר החבילות של היישום לשולחן העבודה, apt…) וקובצי ממיר המסמכים מתארחים באותו אופן.',
  extensionHeading: 'הרחבת הדפדפן וכלי AI במחשב שלך',
  extensionText:
    'הרחבת הדפדפן של GladOffice היא אופציונלית. היא פועלת רק באתר gladoffice.com, מבקשת שתי הרשאות (לתקשר עם תוכנית במחשב שלך ולשמור את ההגדרות שלה), אינה אוספת דבר ואינה שולחת דבר לאינטרנט. היא רק מעבירה הודעות בין הדף של GladOffice לבין כלי שורת הפקודה של GladOffice במחשב שלך. באמצעות כלי שורת הפקודה, כלי AI שהפעלת בעצמך יכול לקרוא ולערוך את המסמכים הפתוחים בדף. לא נוצר חיבור בלי אישור בדף. כל עוד כלי מחובר, הדף מציין זאת, ואפשר להתנתק בכל עת. אפליקציית שולחן העבודה מקבלת את אותם חיבורים, אבל רק מהמחשב שלך. מה שכלי כזה מעביר לספק AI שלו תלוי בכלי ובספק.',
  extensionSees:
    'לאחר שאישרת כלי כזה, הוא קורא בלי לשאול אותך שוב. זה כולל שתי רשימות. הכרטיסיות הפתוחות ב-GladOffice: השם והסוג של כל אחת, האם יש בה שינויים שלא נשמרו, הפורמטים שאפשר לשמור אותה בהם ומה היא מנגנת. הקבצים האחרונים: השם, הסוג, הגודל ותאריך השינוי האחרון של כל קובץ, האם סימנת אותו בכוכב והאם הוא פתוח. הרשימות אינן כוללות דבר ממה שיש בתוך הקבצים.',
  extensionOpenCheck:
    'תוכנה במחשב שלך שמציינת קובץ לפי הנתיב המלא שלו יכולה לדעת, בלי לשאול אותך, אם הקובץ פתוח ב-GladOffice ויש בו שינויים שלא נשמרו. כך היא לא תדרוס את העבודה שלך.',
  extensionLimitedUse:
    'השימוש של GladOffice Bridge במידע עומד במדיניות נתוני המשתמש של Chrome Web Store, כולל דרישות השימוש המוגבל (Limited Use).',
  desktopHeading: 'אפליקציות לשולחן העבודה ולנייד, שורת פקודה',
  desktopText:
    'היישומים לשולחן העבודה ולנייד וכלי שורת הפקודה אינם אוספים דבר. ה-AI ביישומים פועל כמתואר לעיל, אך הבקשות יוצאות מהיישום ולא מהדפדפן, ומפתחות שבחרת לשמור נשמרים באחסון המאובטח של המערכת. בערך פעם ביום היישום לשולחן העבודה בודק ב-GitHub, שם מתפרסמות הגרסאות שלו, אם קיימת גרסה חדשה. מלבד מספר הגרסה לא נשלח שום מזהה. בחלון עדכונים ואחסון אפשר לבחור לקבל הודעה לפני הבדיקה או לא לבצע בדיקות כלל. כלי שורת הפקודה מוריד רק תמונות שנתת לו את כתובתן, וכן תבניות, מוזיקה, תמונות וקובצי זיהוי טקסט מהאתרים שלנו כשפקודה זקוקה להם; הפקודה verify-site שלו קוראת גם את האתר שציינת ואת רשימת הגרסאות ב-GitHub.',
  changesHeading: 'שינויים',
  changesText: 'כאשר הדף הזה משתנה, אנו מעדכנים את התאריך בסופו.',
  questionsHeading: 'הצעות ושאלות',
  questionsText:
    'נשמח לקבל הצעות ושאלות כפניות וכדיונים באתר GitHub ({github}) או בדואר אלקטרוני לכתובת {email}.',
  updated: 'עדכון אחרון: {date}',
} satisfies SiteStrings
