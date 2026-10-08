// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'

/** The browser edition's note on what the PDF editor can and cannot do. */
export const capabilityNotice: Record<Lang, { summary: string; text: string }> = {
  en: {
    summary: 'Browser PDF tools and limits',
    text: 'View, search, annotate, sign, fill forms, insert searchable Latin text, insert images, and rearrange pages locally. Rewriting existing text/images, permanent redaction, OCR, and conversion to Office formats are unavailable. Unsupported saves fail without changing the file. Encrypted PDFs are read-only.',
  },
  zh: {
    summary: '浏览器版 PDF 工具及限制',
    text: '可在本地查看、搜索、批注、签名、填写表单、插入可搜索的拉丁文字、插入图片和调整页面顺序。不支持改写已有文字/图片、永久涂黑、OCR 以及转换为 Office 格式。不支持的保存会失败，且不会改动文件。加密的 PDF 为只读。',
  },
  'zh-TW': {
    summary: '瀏覽器版 PDF 工具及限制',
    text: '可在本機檢視、搜尋、註解、簽名、填寫表單、插入可搜尋的拉丁文字、插入圖片及調整頁面順序。不支援改寫既有文字/圖片、永久塗黑、OCR 以及轉換為 Office 格式。不支援的儲存會失敗，且不會變更檔案。加密的 PDF 為唯讀。',
  },
  ja: {
    summary: 'ブラウザー版 PDF ツールと制限',
    text: 'ローカルで表示、検索、注釈、署名、フォーム入力、検索可能なラテン文字の挿入、画像の挿入、ページの並べ替えができます。既存のテキストや画像の書き換え、完全な墨消し、OCR、Office 形式への変換には対応していません。対応していない保存はファイルを変更せずに失敗します。暗号化された PDF は読み取り専用です。',
  },
  ko: {
    summary: '브라우저용 PDF 도구와 제한 사항',
    text: '로컬에서 보기, 검색, 주석, 서명, 양식 작성, 검색 가능한 라틴 문자 삽입, 이미지 삽입, 페이지 재배열을 할 수 있습니다. 기존 텍스트/이미지 다시 쓰기, 영구 교정, OCR, Office 형식 변환은 지원하지 않습니다. 지원하지 않는 저장은 파일을 바꾸지 않고 실패합니다. 암호화된 PDF는 읽기 전용입니다.',
  },
  fr: {
    summary: 'Outils PDF du navigateur et limites',
    text: 'Affichez, recherchez, annotez, signez, remplissez des formulaires, insérez du texte latin consultable, insérez des images et réorganisez les pages en local. La réécriture du texte ou des images existants, le caviardage définitif, l’OCR et la conversion vers les formats Office ne sont pas disponibles. Les enregistrements non pris en charge échouent sans modifier le fichier. Les PDF chiffrés sont en lecture seule.',
  },
  de: {
    summary: 'PDF-Werkzeuge im Browser und ihre Grenzen',
    text: 'Lokal ansehen, durchsuchen, kommentieren, signieren, Formulare ausfüllen, durchsuchbaren lateinischen Text einfügen, Bilder einfügen und Seiten neu anordnen. Vorhandenen Text oder Bilder umschreiben, dauerhaftes Schwärzen, OCR und die Umwandlung in Office-Formate sind nicht verfügbar. Nicht unterstütztes Speichern schlägt fehl, ohne die Datei zu ändern. Verschlüsselte PDFs sind schreibgeschützt.',
  },
  es: {
    summary: 'Herramientas PDF del navegador y sus límites',
    text: 'Ve, busca, anota, firma, rellena formularios, inserta texto latino que se puede buscar, inserta imágenes y reordena páginas en local. No se puede reescribir texto o imágenes existentes, censurar de forma permanente, aplicar OCR ni convertir a formatos de Office. Los guardados no admitidos fallan sin cambiar el archivo. Los PDF cifrados son de solo lectura.',
  },
  pt: {
    summary: 'Ferramentas de PDF no navegador e limites',
    text: 'Visualize, pesquise, anote, assine, preencha formulários, insira texto latino pesquisável, insira imagens e reorganize páginas localmente. Não é possível reescrever texto ou imagens existentes, fazer redação permanente, OCR nem converter para formatos do Office. Salvamentos não compatíveis falham sem alterar o arquivo. PDFs criptografados são somente leitura.',
  },
  it: {
    summary: 'Strumenti PDF del browser e limiti',
    text: 'Visualizza, cerca, annota, firma, compila moduli, inserisci testo latino ricercabile, inserisci immagini e riordina le pagine in locale. Non sono disponibili la riscrittura di testo o immagini esistenti, l’oscuramento permanente, l’OCR e la conversione in formati Office. I salvataggi non supportati non riescono senza modificare il file. I PDF crittografati sono di sola lettura.',
  },
  nl: {
    summary: 'PDF-hulpmiddelen in de browser en beperkingen',
    text: 'Lokaal bekijken, zoeken, aantekeningen maken, ondertekenen, formulieren invullen, doorzoekbare Latijnse tekst invoegen, afbeeldingen invoegen en pagina’s herschikken. Bestaande tekst of afbeeldingen herschrijven, permanent zwart maken, OCR en omzetten naar Office-indelingen zijn niet beschikbaar. Niet-ondersteund opslaan mislukt zonder het bestand te wijzigen. Versleutelde pdf’s zijn alleen-lezen.',
  },
  pl: {
    summary: 'Narzędzia PDF w przeglądarce i ograniczenia',
    text: 'Lokalnie możesz przeglądać, wyszukiwać, dodawać adnotacje, podpisywać, wypełniać formularze, wstawiać przeszukiwalny tekst łaciński, wstawiać obrazy i zmieniać kolejność stron. Przepisywanie istniejącego tekstu lub obrazów, trwałe zaczernianie, OCR i konwersja do formatów Office są niedostępne. Nieobsługiwany zapis kończy się błędem bez zmiany pliku. Zaszyfrowane pliki PDF są tylko do odczytu.',
  },
  cs: {
    summary: 'Nástroje PDF v prohlížeči a omezení',
    text: 'Místně můžete zobrazovat, hledat, přidávat poznámky, podepisovat, vyplňovat formuláře, vkládat prohledávatelný latinkový text, vkládat obrázky a měnit pořadí stránek. Přepisování existujícího textu či obrázků, trvalé začernění, OCR a převod do formátů Office nejsou k dispozici. Nepodporované uložení selže bez změny souboru. Šifrované soubory PDF jsou jen pro čtení.',
  },
  ru: {
    summary: 'Инструменты PDF в браузере и ограничения',
    text: 'Локально можно просматривать, искать, добавлять примечания, подписывать, заполнять формы, вставлять доступный для поиска латинский текст, вставлять изображения и менять порядок страниц. Изменение существующего текста и изображений, необратимое скрытие, OCR и преобразование в форматы Office недоступны. Неподдерживаемое сохранение завершится ошибкой без изменения файла. Зашифрованные PDF доступны только для чтения.',
  },
  ar: {
    summary: 'أدوات PDF في المتصفح وحدودها',
    text: 'يمكنك محليًا العرض والبحث والتعليق والتوقيع وتعبئة النماذج وإدراج نص لاتيني قابل للبحث وإدراج الصور وإعادة ترتيب الصفحات. لا تتوفر إعادة كتابة النصوص أو الصور الموجودة، ولا الحجب الدائم، ولا التعرف الضوئي على الحروف، ولا التحويل إلى صيغ Office. يفشل الحفظ غير المدعوم دون تغيير الملف. ملفات PDF المشفرة للقراءة فقط.',
  },
  he: {
    summary: 'כלי PDF בדפדפן ומגבלותיהם',
    text: 'ניתן לצפות, לחפש, להוסיף הערות, לחתום, למלא טפסים, להוסיף טקסט לטיני שניתן לחפש בו, להוסיף תמונות ולסדר מחדש עמודים באופן מקומי. שכתוב טקסט או תמונות קיימים, השחרה קבועה, OCR והמרה לתבניות Office אינם זמינים. שמירה שאינה נתמכת נכשלת בלי לשנות את הקובץ. קובצי PDF מוצפנים הם לקריאה בלבד.',
  },
  hi: {
    summary: 'ब्राउज़र PDF टूल और सीमाएँ',
    text: 'स्थानीय रूप से देखें, खोजें, टिप्पणी करें, हस्ताक्षर करें, फ़ॉर्म भरें, खोजने योग्य लैटिन टेक्स्ट डालें, चित्र डालें और पेज का क्रम बदलें। मौजूदा टेक्स्ट/चित्र दोबारा लिखना, स्थायी रूप से छिपाना, OCR और Office फ़ॉर्मैट में बदलना उपलब्ध नहीं है। असमर्थित सेव फ़ाइल बदले बिना विफल हो जाते हैं। एन्क्रिप्ट किए गए PDF केवल पढ़ने के लिए हैं।',
  },
  th: {
    summary: 'เครื่องมือ PDF ในเบราว์เซอร์และข้อจำกัด',
    text: 'ดู ค้นหา ใส่คำอธิบายประกอบ ลงนาม กรอกแบบฟอร์ม แทรกข้อความละตินที่ค้นหาได้ แทรกรูปภาพ และจัดเรียงหน้าใหม่ได้ภายในเครื่อง ไม่รองรับการเขียนข้อความหรือรูปภาพที่มีอยู่ใหม่ การปิดทับถาวร OCR และการแปลงเป็นรูปแบบ Office การบันทึกที่ไม่รองรับจะล้มเหลวโดยไม่เปลี่ยนแปลงไฟล์ PDF ที่เข้ารหัสเป็นแบบอ่านอย่างเดียว',
  },
  vi: {
    summary: 'Công cụ PDF trên trình duyệt và giới hạn',
    text: 'Xem, tìm kiếm, chú thích, ký, điền biểu mẫu, chèn văn bản Latinh có thể tìm kiếm, chèn hình ảnh và sắp xếp lại trang ngay trên máy. Không hỗ trợ viết lại văn bản/hình ảnh có sẵn, bôi đen vĩnh viễn, OCR và chuyển đổi sang định dạng Office. Thao tác lưu không được hỗ trợ sẽ thất bại mà không thay đổi tệp. PDF được mã hóa chỉ có thể đọc.',
  },
  id: {
    summary: 'Alat PDF di browser dan batasannya',
    text: 'Lihat, cari, beri anotasi, tanda tangani, isi formulir, sisipkan teks Latin yang dapat dicari, sisipkan gambar, dan susun ulang halaman secara lokal. Menulis ulang teks/gambar yang ada, redaksi permanen, OCR, dan konversi ke format Office tidak tersedia. Penyimpanan yang tidak didukung akan gagal tanpa mengubah file. PDF terenkripsi hanya dapat dibaca.',
  },
  ms: {
    summary: 'Alat PDF pelayar dan hadnya',
    text: 'Lihat, cari, anotasi, tandatangan, isi borang, sisipkan teks Latin yang boleh dicari, sisipkan imej dan susun semula halaman secara setempat. Menulis semula teks/imej sedia ada, redaksi kekal, OCR dan penukaran ke format Office tidak tersedia. Simpanan yang tidak disokong akan gagal tanpa mengubah fail. PDF yang disulitkan adalah baca sahaja.',
  },
}
