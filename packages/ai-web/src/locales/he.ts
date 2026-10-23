// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'ספק AI והגדרות מפתח מקומי',
  byokTitle: 'שימוש במפתח משלך',
  byokNote:
    'ל-GladOffice אין שרת AI, חשבון או קרדיטים. רק לחיצה על “שליחה” פונה לספק שבחרת, ועשויה לחייב אותך בעלויות ה-API שלו.',
  provider: 'ספק',
  customProvider: 'מותאם אישית תואם OpenAI',
  customBaseUrl: 'כתובת URL בסיסית של API מותאם אישית',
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
  savedRemembered: 'נשמר בדפדפן הזה. לא נשלחה שום בקשת רשת.',
  savedSession: 'מוכן להפעלה הזו. לא נשלחה שום בקשת רשת.',
  sessionNotStored:
    'מוכן להפעלה הזו. המפתח החדש לא נשמר, אבל מפתח שנשמר קודם עשוי להישאר באחסון הדפדפן ולחזור אחרי טעינה מחדש. כדי להסיר אותו, יש לנקות את נתוני האתר בהגדרות הדפדפן.',
  saveFailed: 'לא ניתן לשמור את ההגדרות.',
  forgotten: 'המפתח נמחק.',
  forgetPartial:
    'המפתח הושבת עבור הדף הזה, אבל מפתח שנשמר קודם עשוי להישאר באחסון הדפדפן. כדי להסיר אותו, יש לנקות את נתוני האתר בהגדרות הדפדפן.',
  forgetFailed: 'לא ניתן לנקות את אחסון הדפדפן. יש לנקות את נתוני האתר בהגדרות הדפדפן.',
  help_anthropic:
    'בקשות ישירות כוללות את הכותרת direct-browser-access ש-Anthropic דורשת. המפתח שלך והטקסט שנבחר נשלחים רק אל api.anthropic.com.',
  help_openai:
    'בקשות ישירות נשלחות אל api.openai.com. ‏OpenAI ממליצה לשמור מפתחות בצד השרת; שימוש במפתח אישי בדפדפן חושף אותו לסקריפטים ולתוספים. תמיכת CORS עשויה להשתנות לפי נקודת הקצה או החשבון.',
  help_gemini:
    'בקשות ישירות נשלחות אל generativelanguage.googleapis.com, עם המפתח בכותרת ולעולם לא בכתובת ה-URL. ‏Google ממליצה לשמור מפתחות ייצור בצד השרת.',
  help_custom:
    'יש להשתמש בנקודת קצה מהימנה. היא חייבת לתמוך ב-POST /chat/completions ובבקשות מקדימות OPTIONS שמתירות את המקור שלך, Content-Type ו-Authorization. ‏GladOffice לא יכול לעקוף CORS. ‏HTTP מותר רק עבור localhost או 127.0.0.1, בכפוף להרשאות הרשת המקומית של הדפדפן.',
  error_provider: 'יש לבחור ספק AI נתמך.',
  error_key: 'יש להזין מפתח API משלך.',
  error_model: 'יש להזין מזהה מודל מהספק שלך.',
  error_modelSpaces: 'מזהה מודל לא יכול להכיל רווחים.',
  error_baseUrl: 'יש להזין את כתובת ה-URL הבסיסית המלאה של ה-API המותאם אישית.',
  error_ipv6:
    'לנקודות קצה HTTP מקומיות יש להשתמש ב-http://localhost או ב-http://127.0.0.1. מדיניות האבטחה של הדפדפן חוסמת HTTP ב-IPv6.',
  error_https: 'נקודות קצה מותאמות אישית חייבות להשתמש ב-HTTPS (או HTTP ב-localhost).',
  error_endpointParts: 'נקודת הקצה לא יכולה להכיל פרטי התחברות, פרמטרים של שאילתה או מקטע.',
  decisionsTitle: 'החלטות',
  decisionsNote:
    'חלק מהשלבים דורשים בחירה במקום כתיבה, למשל איזו פריסה מתאימה. מודל הצ׳אט שלך מטפל בהם אלא אם בחרת ב-Jev, מודל לקבלת החלטות, דרך OpenRouter.',
  decisionsChatModel: 'שימוש במודל הצ׳אט',
  decisionsJev: 'Jev דרך OpenRouter',
  openRouterKey: 'מפתח API של OpenRouter',
  help_jev:
    'בקשות לקבלת החלטות יישלחו אז אל openrouter.ai עם המפתח הזה, רק כששלב דורש החלטה. המפתח נשמר בהתאם להגדרת זכירת המפתח שלמעלה.',
  error_decisionsKey: 'יש להזין את מפתח ה-API שלך ב-OpenRouter לשימוש ב-Jev.',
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
  error_decisionsKeyRejected:
    'OpenRouter דחה את המפתח לקבלת החלטות עם Jev. יש לבדוק את המפתח בהגדרות ה-AI.',
  rememberDesktop: 'לזכור את המפתחות שלי במחזיק המפתחות של המערכת',
  rememberNoteDesktop:
    'לא מסומן: בזיכרון בלבד, נמחק כש-GladOffice נסגר או כשהחלון הזה נטען מחדש. מסומן: נשמר במחזיק המפתחות של המערכת (Keychain ב-macOS, Credential Manager ב-Windows, Secret Service ב-Linux) עד שתשכח אותו. לעולם אין להשתמש במפתח משותף.',
  storageUnavailableDesktop:
    'מחזיק המפתחות של המערכת אינו זמין. עדיין אפשר להשתמש במפתחות בזיכרון.',
  savedRememberedDesktop: 'נשמר במחזיק המפתחות של המערכת. לא נשלחה שום בקשת רשת.',
  sessionNotStoredDesktop:
    'מוכן להפעלה הזו. המפתח החדש לא נשמר, אבל מפתח שנשמר קודם עשוי להישאר במחזיק המפתחות של המערכת ולחזור אחרי הפעלה מחדש. כדי להסיר אותו, יש למחוק את הרשומה של GladOffice באפליקציית מחזיק המפתחות.',
  forgetPartialDesktop:
    'המפתח הושבת בחלון הזה, אבל מפתח שנשמר קודם עשוי להישאר במחזיק המפתחות של המערכת. כדי להסיר אותו, יש למחוק את הרשומה של GladOffice באפליקציית מחזיק המפתחות.',
  forgetFailedDesktop:
    'לא ניתן לנקות את מחזיק המפתחות של המערכת. יש למחוק את הרשומה של GladOffice באפליקציית מחזיק המפתחות.',
  help_customDesktop:
    'יש להשתמש בנקודת קצה מהימנה. היא חייבת לתמוך ב-POST /chat/completions. אפליקציית שולחן העבודה שולחת את הבקשות בעצמה, ולכן CORS אינו חל. ‏HTTP מותר רק עבור localhost או 127.0.0.1.',
  decisionsNoteDesktop:
    'חלק מהשלבים דורשים בחירה במקום כתיבה, למשל איזו פריסה מתאימה. מודל הצ׳אט שלך מטפל בהם אלא אם בחרת ב-Jev, מודל לקבלת החלטות, דרך OpenRouter או TypeSafe.',
  decisionsJevTypeSafe: 'Jev דרך TypeSafe',
  typeSafeKey: 'מפתח API של TypeSafe',
  help_jevTypeSafe:
    'בקשות לקבלת החלטות יישלחו אז אל api.typesafe.ai עם המפתח הזה, רק כששלב דורש החלטה. המפתח נשמר בהתאם להגדרת זכירת המפתח שלמעלה.',
  error_decisionsKeyTypeSafe: 'יש להזין את מפתח ה-API שלך ב-TypeSafe לשימוש ב-Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe דחה את המפתח לקבלת החלטות עם Jev. יש לבדוק את המפתח בהגדרות ה-AI.',
  instructionsNoteApp:
    'הוראות קבועות שה-AI ממלא בעורך אחד, כמו תבניות מספרים או כללי מותג. הן נשמרות ב-GladOffice במכשיר הזה ונשלחות עם כל בקשה מהעורך הזה.',
  instructionsSavedApp: 'נשמר במכשיר הזה.',
  rememberMobile: 'לזכור את המפתחות שלי במכשיר הזה',
  rememberNoteMobile:
    'לא מסומן: בזיכרון בלבד, נמחק כש-GladOffice נסגר. מסומן: נשמר באחסון המאובטח של המכשיר הזה (Android Keystore או iOS Keychain) עד שתשכח אותו. לעולם אין להשתמש במפתח משותף.',
  storageUnavailableMobile:
    'האחסון המאובטח במכשיר הזה אינו זמין. עדיין אפשר להשתמש במפתחות בזיכרון.',
  savedRememberedMobile: 'נשמר באחסון המאובטח של המכשיר הזה. לא נשלחה שום בקשת רשת.',
  sessionNotStoredMobile:
    'מוכן להפעלה הזו. המפתח החדש לא נשמר, אבל מפתח שנשמר קודם עשוי להישאר במכשיר הזה ולחזור אחרי הפעלה מחדש. כדי להסיר אותו, יש לנקות את האחסון של GladOffice בהגדרות המכשיר.',
  forgetPartialMobile:
    'המפתח מושבת לעת עתה, אבל מפתח שנשמר קודם עשוי להישאר במכשיר הזה. כדי להסיר אותו, יש לנקות את האחסון של GladOffice בהגדרות המכשיר.',
  forgetFailedMobile:
    'לא ניתן לנקות את האחסון המאובטח במכשיר הזה. יש לנקות את האחסון של GladOffice בהגדרות המכשיר.',
  help_customMobile:
    'יש להשתמש בנקודת קצה מהימנה. היא חייבת לתמוך ב-POST /chat/completions. האפליקציה שולחת את הבקשות בעצמה, ולכן CORS אינו חל. ‏HTTP מותר רק עבור localhost או 127.0.0.1.',
} satisfies AiPanelStrings
