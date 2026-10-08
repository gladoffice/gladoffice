// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'

export interface FileMenuLabels {
  file: string
  open: string
  save: string
  saveAs: string
}

// Taken from the Docs ribbon dictionaries so every editor's File menu reads
// the same in all 21 languages.
export const FILE_MENU_LABELS: Record<Lang, FileMenuLabels> = {
  zh: { file: '文件', open: '打开…', save: '保存', saveAs: '另存为…' },
  en: { file: 'File', open: 'Open…', save: 'Save', saveAs: 'Save As…' },
  ja: { file: 'ファイル', open: '開く…', save: '保存', saveAs: '名前を付けて保存…' },
  ko: { file: '파일', open: '열기…', save: '저장', saveAs: '다른 이름으로 저장…' },
  fr: { file: 'Fichier', open: 'Ouvrir…', save: 'Enregistrer', saveAs: 'Enregistrer sous…' },
  de: { file: 'Datei', open: 'Öffnen…', save: 'Speichern', saveAs: 'Speichern unter…' },
  es: { file: 'Archivo', open: 'Abrir…', save: 'Guardar', saveAs: 'Guardar como…' },
  th: { file: 'ไฟล์', open: 'เปิด…', save: 'บันทึก', saveAs: 'บันทึกเป็น…' },
  id: { file: 'File', open: 'Buka…', save: 'Simpan', saveAs: 'Simpan Sebagai…' },
  ru: { file: 'Файл', open: 'Открыть…', save: 'Сохранить', saveAs: 'Сохранить как…' },
  ar: { file: 'ملف', open: 'فتح…', save: 'حفظ', saveAs: 'حفظ باسم…' },
  pt: { file: 'Arquivo', open: 'Abrir…', save: 'Salvar', saveAs: 'Salvar Como…' },
  it: { file: 'File', open: 'Apri…', save: 'Salva', saveAs: 'Salva con nome…' },
  pl: { file: 'Plik', open: 'Otwórz…', save: 'Zapisz', saveAs: 'Zapisz jako…' },
  cs: { file: 'Soubor', open: 'Otevřít…', save: 'Uložit', saveAs: 'Uložit jako…' },
  nl: { file: 'Bestand', open: 'Openen…', save: 'Opslaan', saveAs: 'Opslaan als…' },
  ms: { file: 'Fail', open: 'Buka…', save: 'Simpan', saveAs: 'Simpan Sebagai…' },
  he: { file: 'קובץ', open: 'פתח…', save: 'שמור', saveAs: 'שמירה בשם…' },
  hi: { file: 'फ़ाइल', open: 'खोलें…', save: 'सहेजें', saveAs: 'इस रूप में सहेजें…' },
  'zh-TW': { file: '檔案', open: '開啟…', save: '儲存', saveAs: '另存新檔…' },
  vi: { file: 'Tệp', open: 'Mở…', save: 'Lưu', saveAs: 'Lưu dưới dạng…' },
}
