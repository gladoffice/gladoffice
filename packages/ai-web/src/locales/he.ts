// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'מידע על {topic}',
  notReady: 'ההגדרות נשמרו, אך עוזר ה-AI יישאר כבוי עד שבדיקת החיבור תצליח.',
  byokNote:
    'ל-GladOffice אין שרת AI, חשבון או נקודות זכות משלה. רק לחיצה על ״שימוש בהגדרות האלה״, ״בדיקת חיבור״ או ״שליחה״ יוצרת קשר עם הספק שנבחר, והוא עשוי לגבות תשלום על השימוש.',
  provider: 'ספק',
  customProvider: 'מותאם אישית תואם OpenAI',
  customBaseUrl: 'כתובת URL בסיסית של API מותאם אישית',
  hostsLabel: 'מארחים נוספים שהאפליקציה רשאית להתחבר אליהם (אחד בכל שורה)',
  hostsNote: 'מארחים שנוספו יחולו לאחר טעינה מחדש של הדף.',
  hostNotAllowed:
    'דף זה אינו רשאי להתחבר אל {host}. הוסיפו אותו תחת “מארחים נוספים שהאפליקציה רשאית להתחבר אליהם” ולאחר מכן טענו מחדש את הדף.',
  modelId: 'מזהה מודל',
  modelPlaceholder: 'מזהה מודל מהספק שלך',
  apiKey: 'מפתח API',
  remember: 'לזכור את המפתח שלי בדפדפן הזה',
  rememberNote:
    'לא מסומן: בזיכרון בלבד, נמחק כשהדף נסגר או נטען מחדש. מסומן: נשמר ללא הצפנה בפרופיל הדפדפן הזה עד שתשכח אותו או תנקה את נתוני האתר. סקריפטים מהמקור הזה ותוספי דפדפן עשויים לגשת אליו. לעולם אין להשתמש במפתח משותף.',
  useSettings: 'שימוש בהגדרות האלה',
  forgetKey: 'מחיקת המפתח',
  askTitle: 'לשאול את ה-AI',
  storageUnavailable: 'אחסון הדפדפן אינו זמין. עדיין אפשר להשתמש במפתחות בזיכרון היכן שהדבר מותר.',
  savedRemembered: 'נשמר בדפדפן הזה. שום דבר לא נשלח עד שתלחץ על “שליחה” או על “בדיקת חיבור”.',
  savedSession:
    'מוכן. המפתח נשמר עד שהדף הזה ייסגר או ייטען מחדש. שום דבר לא נשלח עד שתלחץ על “שליחה” או על “בדיקת חיבור”.',
  sessionNotStored:
    'מוכן להפעלה הזו. המפתח החדש לא נשמר, אבל מפתח שנשמר קודם עשוי להישאר באחסון הדפדפן ולחזור אחרי טעינה מחדש. כדי להסיר אותו, יש לנקות את נתוני האתר בהגדרות הדפדפן.',
  saveFailed: 'לא ניתן לשמור את ההגדרות.',
  forgotten: 'המפתח נמחק.',
  forgetPartial:
    'המפתח הושבת עבור הדף הזה, אבל מפתח שנשמר קודם עשוי להישאר באחסון הדפדפן. כדי להסיר אותו, יש לנקות את נתוני האתר בהגדרות הדפדפן.',
  forgetFailed: 'לא ניתן לנקות את אחסון הדפדפן. יש לנקות את נתוני האתר בהגדרות הדפדפן.',
  help_anthropic:
    'הבקשות נשלחות ישירות אל api.anthropic.com. המפתח שלך והטקסט שאתה שולח הולכים רק לשם.',
  help_openai:
    'הבקשות נשלחות ישירות אל api.openai.com. המפתח נשאר בדפדפן הזה, שבו סקריפטים ותוספים אחרים באתר הזה עשויים לקרוא אותו, ולכן כדאי להשתמש במפתח שאפשר לבטל.',
  help_gemini:
    'הבקשות נשלחות ישירות אל generativelanguage.googleapis.com. המפתח עובר בכותרת, ולעולם לא בכתובת.',
  help_custom:
    'לכל שירות שפועל כמו ה-API של OpenAI לשיחות. יש להזין את כתובת ה-URL הבסיסית שלו, שבדרך כלל מסתיימת ב-/v1. השירות חייב לקבל בקשות מדפי אינטרנט; “בדיקת חיבור” תגיד לך אם הוא לא מקבל. ‏http:// רגיל עובד רק עבור localhost.',
  error_provider: 'יש לבחור ספק AI נתמך.',
  error_key: 'יש להזין מפתח API משלך.',
  error_model: 'יש להזין מזהה מודל מהספק שלך.',
  error_modelSpaces: 'מזהה מודל לא יכול להכיל רווחים.',
  error_baseUrl:
    'יש להזין את כתובת ה-URL הבסיסית המלאה של השירות, למשל https://api.example.com/v1.',
  error_ipv6:
    'לנקודות קצה HTTP מקומיות יש להשתמש ב-http://localhost או ב-http://127.0.0.1. מדיניות האבטחה של הדפדפן חוסמת HTTP ב-IPv6.',
  error_https: 'נקודות קצה מותאמות אישית חייבות להשתמש ב-HTTPS (או HTTP ב-localhost).',
  error_endpointParts: 'נקודת הקצה לא יכולה להכיל פרטי התחברות, פרמטרים של שאילתה או מקטע.',
  instructionsTitle: 'הוראות',
  instructionsNote:
    'הוראות קבועות שה-AI ממלא בעורך אחד, כמו תבניות מספרים או כללי מותג. הן נשמרות בדפדפן הזה ונשלחות עם כל בקשה מהעורך הזה.',
  instructionsEditor: 'עורך',
  instructionsText: 'הוראות לעורך הזה',
  instructionsPlaceholder: 'לדוגמה: להשתמש בתאריכי ISO ובשתי ספרות אחרי הנקודה העשרונית.',
  saveInstructions: 'שמירת ההוראות',
  instructionsSaved: 'נשמר בדפדפן הזה.',
  instructionsFailed: 'לא ניתן היה לשמור את ההוראות.',
  editor_docs: 'מסמכים',
  editor_sheets: 'גיליונות אלקטרוניים',
  editor_slides: 'מצגות',
  editor_pdf: 'PDF',
  editor_design: 'עיצובים, אתרים ואפליקציות',
  editor_code: 'קוד וטקסט',
  editor_music: 'מוזיקה',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'לזכור את המפתחות שלי במחזיק המפתחות של המערכת',
  rememberNoteDesktop:
    'לא מסומן: בזיכרון בלבד, נמחק כש-GladOffice נסגר או כשהחלון הזה נטען מחדש. מסומן: נשמר במחזיק המפתחות של המערכת (Keychain ב-macOS, Credential Manager ב-Windows, Secret Service ב-Linux) עד שתשכח אותו. לעולם אין להשתמש במפתח משותף.',
  storageUnavailableDesktop:
    'מחזיק המפתחות של המערכת אינו זמין. עדיין אפשר להשתמש במפתחות בזיכרון.',
  savedRememberedDesktop:
    'נשמר במחזיק המפתחות של המערכת. שום דבר לא נשלח עד שתלחץ על “שליחה” או על “בדיקת חיבור”.',
  sessionNotStoredDesktop:
    'מוכן להפעלה הזו. המפתח החדש לא נשמר, אבל מפתח שנשמר קודם עשוי להישאר במחזיק המפתחות של המערכת ולחזור אחרי הפעלה מחדש. כדי להסיר אותו, יש למחוק את הרשומה של GladOffice באפליקציית מחזיק המפתחות.',
  forgetPartialDesktop:
    'המפתח הושבת בחלון הזה, אבל מפתח שנשמר קודם עשוי להישאר במחזיק המפתחות של המערכת. כדי להסיר אותו, יש למחוק את הרשומה של GladOffice באפליקציית מחזיק המפתחות.',
  forgetFailedDesktop:
    'לא ניתן לנקות את מחזיק המפתחות של המערכת. יש למחוק את הרשומה של GladOffice באפליקציית מחזיק המפתחות.',
  help_customDesktop:
    'לכל שירות שפועל כמו ה-API של OpenAI לשיחות. יש להזין את כתובת ה-URL הבסיסית שלו, שבדרך כלל מסתיימת ב-/v1. ‏http:// רגיל עובד רק עבור localhost.',
  instructionsNoteApp:
    'הוראות קבועות שה-AI ממלא בעורך אחד, כמו תבניות מספרים או כללי מותג. הן נשמרות ב-GladOffice במכשיר הזה ונשלחות עם כל בקשה מהעורך הזה.',
  instructionsSavedApp: 'נשמר במכשיר הזה.',
  rememberMobile: 'לזכור את המפתחות שלי במכשיר הזה',
  rememberNoteMobile:
    'לא מסומן: בזיכרון בלבד, נמחק כש-GladOffice נסגר. מסומן: נשמר באחסון המאובטח של המכשיר הזה (Android Keystore או iOS Keychain) עד שתשכח אותו. לעולם אין להשתמש במפתח משותף.',
  storageUnavailableMobile:
    'האחסון המאובטח במכשיר הזה אינו זמין. עדיין אפשר להשתמש במפתחות בזיכרון.',
  savedRememberedMobile:
    'נשמר באחסון המאובטח של המכשיר הזה. שום דבר לא נשלח עד שתלחץ על “שליחה” או על “בדיקת חיבור”.',
  sessionNotStoredMobile:
    'מוכן להפעלה הזו. המפתח החדש לא נשמר, אבל מפתח שנשמר קודם עשוי להישאר במכשיר הזה ולחזור אחרי הפעלה מחדש. כדי להסיר אותו, יש לנקות את האחסון של GladOffice בהגדרות המכשיר.',
  forgetPartialMobile:
    'המפתח מושבת לעת עתה, אבל מפתח שנשמר קודם עשוי להישאר במכשיר הזה. כדי להסיר אותו, יש לנקות את האחסון של GladOffice בהגדרות המכשיר.',
  forgetFailedMobile:
    'לא ניתן לנקות את האחסון המאובטח במכשיר הזה. יש לנקות את האחסון של GladOffice בהגדרות המכשיר.',
  help_customMobile:
    'לכל שירות שפועל כמו ה-API של OpenAI לשיחות. יש להזין את כתובת ה-URL הבסיסית שלו, שבדרך כלל מסתיימת ב-/v1. ‏http:// רגיל עובד רק עבור localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'הבקשות נשלחות ישירות אל api.deepseek.com. אפשר ליצור מפתח ב-platform.deepseek.com. deepseek-flash יכול לקרוא תמונות, ולכן הוא יכול להסתכל בדפים המוצגים; deepseek-v4-pro קורא טקסט בלבד.',
  help_openrouter:
    'הבקשות נשלחות ישירות אל openrouter.ai, שמעביר אותן למודל שתבחר. אפשר ליצור מפתח ב-openrouter.ai; “בדיקת חיבור” מציגה את מזהי המודלים שלו.',
  thinkingMode: 'חשיבה',
  thinkingAuto: 'אוטומטי (לפי העורך)',
  thinkingOn: 'תמיד מופעלת',
  thinkingOff: 'תמיד כבויה',
  thinkingModeNote:
    'חשיבה איטית יותר אך מפחיתה טעויות. במצב אוטומטי המודל חושב במסמכים, בגיליונות אלקטרוניים, ב-PDF ובקוד, שבהם הדיוק חשוב, ועונה מהר יותר בעיצובים, באתרים, באפליקציות, במצגות ובמוזיקה.',
  pictures: 'המודל הזה יכול לקרוא תמונות',
  picturesNote:
    'יש לסמן אם המודל מקבל תמונות (דפים מוצגים, תמונות מצורפות, הערות וסימונים). “בדיקת חיבור” מסמנת זאת כשהספק מצהיר על כך.',
  modelReadsPictures: 'קורא תמונות',
  modelTextOnly: 'טקסט בלבד',
  testConnection: 'בדיקת חיבור',
  testing: 'בודק את החיבור…',
  testOk: 'מחובר. המפתח עובד והמודל “{model}” זמין.',
  testPictures: 'הוא יכול לקרוא תמונות, ולכן הוא יכול להסתכל בדפים המוצגים.',
  testNoPictures: 'הוא לא יכול לקרוא תמונות, ולכן הוא לא יכול להסתכל בדפים המוצגים.',
  testModelMissing:
    'מחובר והמפתח עובד, אבל הספק הזה לא מציג את המודל “{model}” ברשימה שלו. יש לבחור אחד ממזהי המודלים שלו.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key: 'הספק דחה את מפתח ה-API. יש לוודא שהעתקת את המפתח כולו ושהוא עדיין פעיל.',
  problem_rateLimit:
    'מגבלת הקצב או המכסה של הספק הושגה. אפשר להמתין רגע, או לבדוק מול הספק את החבילה והיתרה שלך.',
  problem_notFound:
    'לא נמצא דבר בכתובת הזו. יש לבדוק את כתובת ה-URL הבסיסית: בדרך כלל היא מסתיימת ב-/v1, בלי /chat/completions.',
  problem_model: 'הספק לא מכיר את מזהה המודל הזה. יש לבדוק את מזהה המודל בהגדרות AI.',
  problem_tooLarge:
    'הבקשה הייתה גדולה מדי עבור המודל. אפשר להתחיל שיחה חדשה, או לצרף פחות קבצים או קבצים קטנים יותר.',
  problem_badRequest:
    'הספק סירב לבקשה. יש לבדוק את מזהה המודל בהגדרות AI; יש מודלים שלא מקבלים תמונות או כלים.',
  problem_server: 'לספק הייתה בעיה בצד שלו. אפשר לנסות שוב בעוד רגע.',
  problem_unreachable:
    'לא ניתן היה להגיע אל הספק. יש לבדוק את החיבור ואת הכתובת. יש שירותים שלא מקבלים בקשות מדפי אינטרנט.',
  problem_unreachableDesktop:
    'לא ניתן היה להגיע אל הספק. יש לבדוק את החיבור ואת הכתובת בהגדרות AI.',
  problem_connectionLost: 'החיבור אל הספק אבד לפני שהתשובה הסתיימה. אפשר לנסות שוב.',
  problem_invalidResponse:
    'הספק שלח תשובה ש-GladOffice לא הצליח לקרוא. אפשר לנסות שוב; אם זה ממשיך לקרות, כדאי לנסות מודל אחר.',
  localAgent: 'סוכן מקומי (ACP)',
  help_acp:
    'כדי להשתמש באפשרות הזו, יש להתקין סוכן AI לתכנות במחשב הזה ולהיכנס לחשבון אצל ספק הסוכן. השימוש מחויב במסגרת המינוי אצל אותו ספק. GladOffice מפעיל את הסוכן רק בלחיצה על “שליחה”.',
  acpAgent: 'סוכן',
  acpCustomAgent: 'סוכן מותאם אישית',
  acpCommand: 'פקודה',
  acpTermsNote: 'השימוש בסוכן כאן כפוף לתנאים של ספק הסוכן.',
  acpChecking: 'מחפש את הסוכן…',
  acpFound: 'נמצא: {path}',
  acpNotFound: 'הסוכן לא נמצא במחשב הזה. יש להתקין אותו:',
  acpLogin: 'לאחר מכן יש להיכנס לחשבון:',
  acpNeedsExtension: 'נדרשים הרחבת הדפדפן והמחבר של GladOffice.',
  acpConnectorLink: 'להורדת ההרחבה והמחבר',
  acpSetup: 'לאחר מכן יש להגדיר את המחבר:',
  acpNeedsConnector: 'נדרש המחבר של GladOffice. יש להגדיר אותו:',
  copyCommand: 'העתקה',
  commandCopied: 'הועתק',
  error_agent: 'יש לבחור סוכן מקומי.',
  acpProblem_noHost:
    'כדי להפעיל סוכן מקומי, יש להשתמש באפליקציה למחשב או להתקין את הרחבת הדפדפן ואת המחבר של GladOffice. יש לעיין בהגדרות AI.',
  acpProblem_notFound: 'פקודת ההפעלה של הסוכן לא נמצאה במחשב הזה. יש לעיין בהגדרות AI.',
  acpProblem_noConnector:
    'הסוכן לא יכול להתחבר ל-GladOffice כי המחבר טרם הוגדר. יש לעיין בהגדרות AI.',
  acpProblem_start: 'הסוכן לא הופעל או לא הגיב.',
  acpProblem_login: 'כדי להשתמש בסוכן, יש להיכנס לחשבון דרך המסוף ואז לנסות שוב:',
  acpProblem_exited: 'הסוכן הפסיק לפעול במפתיע. יש לנסות שוב.',
  acpProblem_refused: 'הסוכן דחה את הבקשה.',
  acpProblem_protocol: 'הסוכן שלח תשובה ש-GladOffice לא הצליח לקרוא.',
  acpProblem_off:
    'הסוכנים המקומיים כבויים או שהסוכן הזה לא סומן. יש להפעיל אותו בהגדרות ההרחבה של GladOffice.',
  acpProblem_offDesktop:
    'הסוכנים המקומיים כבויים או שהסוכן הזה לא סומן. יש להפעיל אותו בהגדרות AI, תחת “סוכנים מקומיים במחשב הזה”.',
  acpOff: 'יש להפעיל את האפשרות בהגדרות ההרחבה של GladOffice.',
  acpOffDesktop: 'יש להפעיל את האפשרות בהמשך, תחת “סוכנים מקומיים במחשב הזה”.',
  acpNoneTicked: 'יש לסמן סוכן בהגדרות ההרחבה של GladOffice.',
  acpNoneTickedDesktop: 'יש לסמן סוכן בהמשך.',
  acpOpenSettings: 'פתיחת הגדרות ההרחבה',
  acpLocalTitle: 'סוכנים מקומיים במחשב הזה',
  acpSwitch: 'לאפשר ל-GladOffice להשתמש בסוכני AI מקומיים',
  acpNoticeLead:
    'כשהאפשרות מופעלת, דפי GladOffice יכולים להפעיל במחשב הזה את סוכני ה-AI שיסומנו בהמשך. הסוכנים האלה משתמשים בחשבון ובמינוי שלך כדי לערוך את המסמכים שלך.',
  acpNoticeTrust:
    'יש לתת אמון באתר gladoffice.com. קוד שרץ באתר הזה יכול להפעיל את הסוכנים שסימנת ולהשיב בשמך לבקשות ההרשאה שלהם.',
  acpNoticeTerms:
    'לפני השימוש בסוכן, יש לוודא שתנאי הספק שלו מתירים לאפליקציה של צד שלישי להשתמש במינוי שלך בדרך הזו. ספקים מסוימים אוסרים זאת. לדוגמה, אי אפשר להשתמש כאן במינויי Claude של Anthropic.',
  acpNoticeResponsible:
    'האחריות להשלכות של הפרת תנאי הספק מוטלת עליך. למשל, החשבון שלך עלול להיות מוגבל או להיסגר.',
  acpNoticeTurnOff: 'יש לכבות את האפשרות כשאין בה צורך.',
  acpUnderstand: 'הבנתי',
  acpAllowed: 'סוכנים ש-GladOffice רשאי להפעיל',
  acpSaveFailed: 'לא ניתן היה לשמור את ההגדרה.',
  acpSaved: 'נשמר.',
  acpSaveCancelled: 'השמירה בוטלה. לא בוצעו שינויים.',
  copyPromptProvider: 'העתקת ההנחיה לכלי ה-AI שלי (דרך MCP)',
  help_prompt:
    'מכאן לא נשלח דבר. כל פעולת AI מעתיקה הנחיה. יש להדביק אותה בכלי ה-AI שלך שמחובר לשרת ה-MCP של GladOffice. הכלי יערוך את המסמך הפתוח. להגדרת החיבור יש להריץ את הפקודה “npx gladoffice setup”.',
  problem_offline:
    'האפשרות ״עבודה לא מקוונת לחלוטין״ מופעלת בהגדרות, ולכן לא נשלח דבר. כדי להשתמש בספק הזה, יש לכבות אותה.',
  acpProblem_offline:
    'האפשרות ״עבודה לא מקוונת לחלוטין״ מופעלת בהגדרות, ולכן הסוכנים המקומיים לא מופעלים. כדי להשתמש בסוכן מקומי, יש לכבות אותה.',
  encryptKey: 'Encrypt the API key with a passphrase',
  encryptKeyNote:
    'The key is stored encrypted, and the app asks for the passphrase once per page, before the first request. A forgotten passphrase cannot be recovered: forget the key and enter it again.',
  passphrase: 'Passphrase',
  passphraseConfirm: 'Confirm passphrase',
  passphraseKeep: 'Leave empty to keep the current passphrase',
  error_passphrase: 'Enter the same passphrase in both fields.',
  error_locked: 'The key is still locked. Enter its passphrase to change these settings.',
  unlockTitle: 'Unlock the API key',
  unlockText: 'Enter the passphrase that encrypts your API key in this browser.',
  unlockWrong: 'The passphrase is wrong.',
  unlockButton: 'Unlock',
  unlockCancel: 'Cancel',
} satisfies AiPanelStrings
