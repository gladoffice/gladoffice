// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'

interface FileMenuLabels {
  file: string
  open: string
  save: string
  saveAs: string
  /** File › Rename… (docs/spec/shell.md, Header › Tabs › Names) */
  rename: string
}

// Taken from the Docs ribbon dictionaries so every editor's File menu reads
// the same in all 21 languages.
export const FILE_MENU_LABELS: Record<Lang, FileMenuLabels> = {
  zh: { file: '文件', open: '打开…', save: '保存', saveAs: '另存为…', rename: '重命名…' },
  en: { file: 'File', open: 'Open…', save: 'Save', saveAs: 'Save As…', rename: 'Rename…' },
  ja: {
    file: 'ファイル',
    open: '開く…',
    save: '保存',
    saveAs: '名前を付けて保存…',
    rename: '名前の変更…',
  },
  ko: {
    file: '파일',
    open: '열기…',
    save: '저장',
    saveAs: '다른 이름으로 저장…',
    rename: '이름 바꾸기…',
  },
  fr: {
    file: 'Fichier',
    open: 'Ouvrir…',
    save: 'Enregistrer',
    saveAs: 'Enregistrer sous…',
    rename: 'Renommer…',
  },
  de: {
    file: 'Datei',
    open: 'Öffnen…',
    save: 'Speichern',
    saveAs: 'Speichern unter…',
    rename: 'Umbenennen…',
  },
  es: {
    file: 'Archivo',
    open: 'Abrir…',
    save: 'Guardar',
    saveAs: 'Guardar como…',
    rename: 'Cambiar nombre…',
  },
  th: {
    file: 'ไฟล์',
    open: 'เปิด…',
    save: 'บันทึก',
    saveAs: 'บันทึกเป็น…',
    rename: 'เปลี่ยนชื่อ…',
  },
  id: {
    file: 'File',
    open: 'Buka…',
    save: 'Simpan',
    saveAs: 'Simpan Sebagai…',
    rename: 'Ubah Nama…',
  },
  ru: {
    file: 'Файл',
    open: 'Открыть…',
    save: 'Сохранить',
    saveAs: 'Сохранить как…',
    rename: 'Переименовать…',
  },
  ar: { file: 'ملف', open: 'فتح…', save: 'حفظ', saveAs: 'حفظ باسم…', rename: 'إعادة تسمية…' },
  pt: {
    file: 'Arquivo',
    open: 'Abrir…',
    save: 'Salvar',
    saveAs: 'Salvar Como…',
    rename: 'Renomear…',
  },
  it: {
    file: 'File',
    open: 'Apri…',
    save: 'Salva',
    saveAs: 'Salva con nome…',
    rename: 'Rinomina…',
  },
  pl: {
    file: 'Plik',
    open: 'Otwórz…',
    save: 'Zapisz',
    saveAs: 'Zapisz jako…',
    rename: 'Zmień nazwę…',
  },
  cs: {
    file: 'Soubor',
    open: 'Otevřít…',
    save: 'Uložit',
    saveAs: 'Uložit jako…',
    rename: 'Přejmenovat…',
  },
  nl: {
    file: 'Bestand',
    open: 'Openen…',
    save: 'Opslaan',
    saveAs: 'Opslaan als…',
    rename: 'Naam wijzigen…',
  },
  ms: {
    file: 'Fail',
    open: 'Buka…',
    save: 'Simpan',
    saveAs: 'Simpan Sebagai…',
    rename: 'Namakan Semula…',
  },
  he: { file: 'קובץ', open: 'פתח…', save: 'שמור', saveAs: 'שמירה בשם…', rename: 'שינוי שם…' },
  hi: {
    file: 'फ़ाइल',
    open: 'खोलें…',
    save: 'सहेजें',
    saveAs: 'इस रूप में सहेजें…',
    rename: 'नाम बदलें…',
  },
  'zh-TW': { file: '檔案', open: '開啟…', save: '儲存', saveAs: '另存新檔…', rename: '重新命名…' },
  vi: { file: 'Tệp', open: 'Mở…', save: 'Lưu', saveAs: 'Lưu dưới dạng…', rename: 'Đổi tên…' },
}
