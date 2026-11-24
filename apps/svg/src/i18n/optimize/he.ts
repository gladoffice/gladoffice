// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'קובץ SVG רגיל וקטן יותר לשימוש באינטרנט. בפתיחה מחדש יאבדו ציר הזמן, העצמות ושמות השכבות.',
  'export.optimize.precision': 'דיוק',
  'export.optimize.precisionHint':
    'קובע כמה ספרות עשרוניות יישמרו בקואורדינטות ובמידות. פחות ספרות מקטינות את הקובץ ודיוק נמוך מדי מזיז נקודות באופן מורגש.',
  'export.optimize.transformPrecision': 'דיוק טרנספורמים',
  'export.optimize.transformPrecisionHint':
    'מספר הספרות שנשמרות אחרי הנקודה העשרונית בטרנספורמים ובמטריצות של נתיבים.',
  'export.optimize.multipass': 'מעברים חוזרים',
  'export.optimize.multipassHint': 'מריץ את המיטוב שוב ושוב עד שגודל הקובץ מפסיק לרדת.',
  'export.optimize.pretty': 'עיצוב קוד קריא',
  'export.optimize.prettyHint':
    'מוסיף הזחה לקוד הסימון כדי שיהיה קל לקרוא אותו. הקובץ יהיה גדול יותר.',
  'export.optimize.indent': 'הזחה',
  'export.optimize.advanced': 'מתקדם',
  'export.optimize.reset': 'אפס לברירת המחדל',
  'export.optimize.info': 'מידע על {option}',
  'export.optimize.group.document': 'מסמך',
  'export.optimize.group.ids': 'מזהים',
  'export.optimize.group.numbers': 'מספרים ונתיבים',
  'export.optimize.group.colours': 'צבעים',
  'export.optimize.group.styles': 'סגנונות',
  'export.optimize.group.structure': 'מבנה',
  'export.optimize.group.attributes': 'תכונות',
  'export.optimize.plugin.removeDoctype': 'הסרת הצהרת סוג המסמך',
  'export.optimize.plugin.removeDoctypeHint':
    'מסיר את השורה \u2066<!DOCTYPE>\u2069. אין בה צורך בקובץ SVG.',
  'export.optimize.plugin.removeXMLProcInst': 'הסרת הצהרת XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'מסיר את השורה \u2066<?xml …?>\u2069 בראש הקובץ.',
  'export.optimize.plugin.removeComments': 'הסרת הערות',
  'export.optimize.plugin.removeCommentsHint': 'מסיר הערות כגון \u2066<!-- comments -->\u2069.',
  'export.optimize.plugin.removeMetadata': 'הסרת מטא-נתונים',
  'export.optimize.plugin.removeMetadataHint':
    'מסיר רכיבי \u2066<metadata>\u2069 שמכילים פרטי יצירה ורישיון.',
  'export.optimize.plugin.removeEditorsNSData': 'הסרת נתוני עורכים',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'מסיר תכונות ורכיבים שעורכים כמו Inkscape ו-Illustrator מוסיפים לשימושם.',
  'export.optimize.plugin.removeTitle': 'הסרת כותרת',
  'export.optimize.plugin.removeTitleHint':
    'מסיר את הרכיב \u2066<title>\u2069. לשמירה על נגישות הציור כדאי להשאיר את הכותרת, שמשמשת קוראי מסך וחלוניות הסבר.',
  'export.optimize.plugin.removeDesc': 'הסרת תיאורים ריקים',
  'export.optimize.plugin.removeDescHint':
    'מסיר רכיבי \u2066<desc>\u2069 ריקים או כאלה שמציינים רק באיזו אפליקציה נוצר הקובץ.',
  'export.optimize.plugin.removeDimensions': 'הסרת רוחב וגובה',
  'export.optimize.plugin.removeDimensionsHint':
    'מסיר את הרוחב והגובה כדי שהתמונה תתאים את גודלה למכל שלה. שומר על viewBox.',
  'export.optimize.plugin.removeViewBox': 'הסרת viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'מסיר את viewBox אם הוא תואם לרוחב ולגובה. גודל התמונה כבר לא יותאם למכל.',
  'export.optimize.plugin.cleanupIds': 'קיצור מזהים',
  'export.optimize.plugin.cleanupIdsHint':
    'מקצר מזהים ומסיר את אלה שאינם בשימוש. מזהים שגיליון סגנונות או סקריפט עשויים להשתמש בהם נשארים כפי שהם.',
  'export.optimize.plugin.cleanupNumericValues': 'עיגול מספרים',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'מעגל מספרים לפי הדיוק שנבחר ומסיר יחידות ברירת מחדל כמו px.',
  'export.optimize.plugin.cleanupListOfValues': 'עיגול רשימות מספרים',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'מעגל גם מספרים ברשימות (נקודות, viewBox ואורכי קווקו).',
  'export.optimize.plugin.convertPathData': 'קיצור נתוני נתיבים',
  'export.optimize.plugin.convertPathDataHint':
    'כותב נתוני נתיב בפקודות יחסיות וקצרות יותר ומעגל מספרים לפי הדיוק שנבחר.',
  'export.optimize.plugin.convertTransform': 'קיצור טרנספורמים',
  'export.optimize.plugin.convertTransformHint': 'מאחד ומקצר רשימות של טרנספורמים.',
  'export.optimize.plugin.convertShapeToPath': 'המרת צורות לנתיבים',
  'export.optimize.plugin.convertShapeToPathHint':
    'ממיר מלבנים, קווים ומצולעים לנתיבים. כבוי כברירת מחדל כי צורה מונפשת תפסיק לנוע.',
  'export.optimize.plugin.convertEllipseToCircle': 'המרת אליפסות למעגלים',
  'export.optimize.plugin.convertEllipseToCircleHint': 'כותב אליפסה עם רדיוסים שווים כמעגל.',
  'export.optimize.plugin.mergePaths': 'מיזוג נתיבים',
  'export.optimize.plugin.mergePathsHint': 'מאחד נתיבים סמוכים בעלי אותו מראה לנתיב אחד.',
  'export.optimize.plugin.convertColors': 'קיצור ייצוגי צבע',
  'export.optimize.plugin.convertColorsHint':
    'כותב צבעים בצורה הקצרה ביותר, למשל \u2066#f00\u2069.',
  'export.optimize.plugin.convertOneStopGradients': 'מעבר עם עצירה אחת לצבע אחיד',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'מחליף מעבר צבעים עם עצירה אחת בצבע של אותה עצירה.',
  'export.optimize.plugin.mergeStyles': 'מיזוג רכיבי סגנון',
  'export.optimize.plugin.mergeStylesHint': 'מאחד כמה רכיבי \u2066<style>\u2069 לרכיב אחד.',
  'export.optimize.plugin.inlineStyles': 'העברת סגנונות לתוך רכיבים',
  'export.optimize.plugin.inlineStylesHint':
    'מעביר כללי CSS שחלים על רכיב אחד לתכונה style של אותו רכיב. כבוי כברירת מחדל כי הוא עלול לשנות את מראה הציור.',
  'export.optimize.plugin.minifyStyles': 'מזעור סגנונות',
  'export.optimize.plugin.minifyStylesHint':
    'מקצר את קוד ה-CSS ברכיבי \u2066<style>\u2069 ובתכונות style. האנימציות נשמרות.',
  'export.optimize.plugin.convertStyleToAttrs': 'המרת סגנונות לתכונות',
  'export.optimize.plugin.convertStyleToAttrsHint': 'כותב מאפייני סגנון כתכונות כשזה מקצר את הקוד.',
  'export.optimize.plugin.collapseGroups': 'צמצום קבוצות',
  'export.optimize.plugin.collapseGroupsHint':
    'מסיר קבוצות שאינן מוסיפות דבר. כבוי כברירת מחדל כי הוא פוגע בהנפשת דמויות עם עצמות.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'העברת תכונות משותפות לקבוצות',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'מעביר תכונות שמשותפות לכל רכיבי הבת אל הקבוצה שלהם.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'העברת טרנספורמים מקבוצה לרכיבי הבת',
  'export.optimize.plugin.moveGroupAttrsToElemsHint': 'מעביר טרנספורם של קבוצה אל הנתיבים שלה.',
  'export.optimize.plugin.removeHiddenElems': 'הסרת רכיבים מוסתרים',
  'export.optimize.plugin.removeHiddenElemsHint':
    'מסיר רכיבים בלתי נראים. כבוי כברירת מחדל כי גם צורות שמתחילות מוסתרות ומופיעות בהדרגה יוסרו.',
  'export.optimize.plugin.removeEmptyContainers': 'הסרת קבוצות ריקות',
  'export.optimize.plugin.removeEmptyContainersHint': 'מסיר קבוצות ומכלים אחרים שאין בהם תוכן.',
  'export.optimize.plugin.removeUselessDefs': 'הסרת הגדרות שאינן בשימוש',
  'export.optimize.plugin.removeUselessDefsHint':
    'מסיר מעברי צבעים, דפוסי מילוי והגדרות אחרות שאינן בשימוש.',
  'export.optimize.plugin.removeEmptyText': 'הסרת טקסט ריק',
  'export.optimize.plugin.removeEmptyTextHint': 'מסיר רכיבי טקסט שאין בהם טקסט.',
  'export.optimize.plugin.sortDefsChildren': 'מיון הגדרות',
  'export.optimize.plugin.sortDefsChildrenHint': 'מסדר את ההגדרות כדי לשפר את דחיסת הקובץ.',
  'export.optimize.plugin.cleanupAttrs': 'ניקוי רווחים בתכונות',
  'export.optimize.plugin.cleanupAttrsHint': 'מסיר מעברי שורה ורווחים מיותרים בערכי תכונות.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'הסרת תכונות שיצאו משימוש',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'מסיר תכונות שאינן מוגדרות עוד ב-SVG, כשהן אינן משפיעות על הציור.',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'הסרת תכונות לא מוכרות וערכי ברירת מחדל',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'מסיר תכונות שאינן מוכרות ל-SVG ותכונות שהוגדר להן ערך ברירת המחדל.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'הסרת תכונות קבוצה מיותרות',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'מסיר מקבוצות תכונות שרכיבי הבת אינם יכולים לרשת.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'הסרת קווי מתאר ומילויים מיותרים',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'מסיר הגדרות קו מתאר ומילוי שאינן מציירות דבר.',
  'export.optimize.plugin.cleanupEnableBackground': 'הסרת enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'מסיר את התכונה הישנה enable-background כשאין מסנן שזקוק לה.',
  'export.optimize.plugin.removeEmptyAttrs': 'הסרת תכונות ריקות',
  'export.optimize.plugin.removeEmptyAttrsHint': 'מסיר תכונות שערכן ריק.',
  'export.optimize.plugin.removeUnusedNS': 'הסרת מרחבי שמות שאינם בשימוש',
  'export.optimize.plugin.removeUnusedNSHint': 'מסיר הצהרות על מרחבי שמות שאינם בשימוש.',
  'export.optimize.plugin.sortAttrs': 'מיון תכונות',
  'export.optimize.plugin.sortAttrsHint': 'כותב את התכונות בסדר קבוע כדי לשפר את דחיסת הקובץ.',
  'export.optimize.plugin.removeXlink': 'שימוש ב-href במקום xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'כותב קישורים עם href, שנתמך בדפדפנים של היום. תוכנות תצוגה ישנות מאוד צריכות xlink:href.',
} satisfies Record<OptimizeKey, string>
