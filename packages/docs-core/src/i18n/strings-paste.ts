// SPDX-License-Identifier: Apache-2.0
import { defineStrings } from '@gladoffice/i18n'
import { zh } from './paste/zh'
import { zhTW } from './paste/zh-TW'

/** What a paste says of its pictures, loaded with the reading of pastes or the notice itself. */
export const pasteStrings = defineStrings({
  zh,
  'zh-TW': zhTW,
  en: {
    linked: 'Images from other sites were pasted as links.',
    missing:
      'Some images are missing: the clipboard did not hold them for this page. Paste with the keyboard, copy each image on its own, or open the original file.',
  },
  ja: {
    linked: '他のサイトの画像をリンクとして貼り付けました。',
    missing:
      '一部の画像がありません。クリップボードからこのページに渡されませんでした。キーボードで貼り付けるか、画像を1つずつコピーするか、元のファイルを開いてください。',
  },
  ko: {
    linked: '다른 사이트의 이미지를 링크로 붙여 넣었습니다.',
    missing:
      '일부 이미지가 빠졌습니다. 클립보드가 이 페이지에 해당 이미지를 넘겨주지 않았습니다. 키보드로 붙여 넣거나, 이미지를 하나씩 복사하거나, 원본 파일을 여세요.',
  },
  fr: {
    linked: 'Les images d’autres sites ont été collées sous forme de liens.',
    missing:
      'Certaines images manquent : le presse-papiers ne les a pas fournies à cette page. Collez avec le clavier, copiez chaque image séparément ou ouvrez le fichier d’origine.',
  },
  de: {
    linked: 'Bilder von anderen Websites wurden als Links eingefügt.',
    missing:
      'Einige Bilder fehlen: Die Zwischenablage hat sie dieser Seite nicht bereitgestellt. Fügen Sie mit der Tastatur ein, kopieren Sie jedes Bild einzeln oder öffnen Sie die Originaldatei.',
  },
  es: {
    linked: 'Las imágenes de otros sitios se pegaron como vínculos.',
    missing:
      'Faltan algunas imágenes: el portapapeles no se las entregó a esta página. Pega con el teclado, copia cada imagen por separado o abre el archivo original.',
  },
  th: {
    linked: 'วางรูปภาพจากเว็บไซต์อื่นเป็นลิงก์แล้ว',
    missing:
      'รูปภาพบางรูปขาดหายไป: คลิปบอร์ดไม่ได้ส่งรูปเหล่านั้นให้หน้านี้ โปรดวางด้วยแป้นพิมพ์ คัดลอกทีละรูป หรือเปิดไฟล์ต้นฉบับ',
  },
  id: {
    linked: 'Gambar dari situs lain telah ditempel sebagai tautan.',
    missing:
      'Sebagian gambar tidak ada: papan klip tidak memberikannya kepada halaman ini. Tempel dengan keyboard, salin setiap gambar satu per satu, atau buka file aslinya.',
  },
  ru: {
    linked: 'Изображения с других сайтов вставлены как ссылки.',
    missing:
      'Некоторых изображений не хватает: буфер обмена не передал их этой странице. Вставьте с помощью клавиатуры, скопируйте каждое изображение по отдельности или откройте исходный файл.',
  },
  ar: {
    linked: 'تم لصق الصور من مواقع أخرى كارتباطات.',
    missing:
      'بعض الصور مفقودة: لم تقدّمها الحافظة إلى هذه الصفحة. الصق باستخدام لوحة المفاتيح، أو انسخ كل صورة على حدة، أو افتح الملف الأصلي.',
  },
  pt: {
    linked: 'As imagens de outros sites foram coladas como links.',
    missing:
      'Algumas imagens estão faltando: a área de transferência não as entregou a esta página. Cole pelo teclado, copie uma imagem de cada vez ou abra o arquivo original.',
  },
  it: {
    linked: 'Le immagini di altri siti sono state incollate come collegamenti.',
    missing:
      'Mancano alcune immagini: gli appunti non le hanno fornite a questa pagina. Incolla con la tastiera, copia le immagini una alla volta o apri il file originale.',
  },
  pl: {
    linked: 'Obrazy z innych witryn wklejono jako łącza.',
    missing:
      'Brakuje niektórych obrazów: schowek nie przekazał ich tej stronie. Wklej za pomocą klawiatury, skopiuj każdy obraz osobno lub otwórz oryginalny plik.',
  },
  cs: {
    linked: 'Obrázky z jiných webů byly vloženy jako odkazy.',
    missing:
      'Některé obrázky chybí: schránka je této stránce nepředala. Vložte pomocí klávesnice, zkopírujte každý obrázek zvlášť, nebo otevřete původní soubor.',
  },
  nl: {
    linked: 'Afbeeldingen van andere websites zijn als koppelingen geplakt.',
    missing:
      'Sommige afbeeldingen ontbreken: het klembord heeft ze niet aan deze pagina doorgegeven. Plak met het toetsenbord, kopieer elke afbeelding apart of open het originele bestand.',
  },
  ms: {
    linked: 'Imej dari laman web lain telah ditampal sebagai pautan.',
    missing:
      'Sesetengah imej tiada: papan keratan tidak memberikannya kepada halaman ini. Tampal dengan papan kekunci, salin setiap imej satu demi satu, atau buka fail asal.',
  },
  he: {
    linked: 'תמונות מאתרים אחרים הודבקו כקישורים.',
    missing:
      'חלק מהתמונות חסרות: הלוח לא מסר אותן לדף הזה. אפשר להדביק באמצעות המקלדת, להעתיק כל תמונה בנפרד או לפתוח את הקובץ המקורי.',
  },
  hi: {
    linked: 'दूसरी वेबसाइटों की इमेज लिंक के रूप में चिपकाई गईं।',
    missing:
      'कुछ इमेज छूट गई हैं: क्लिपबोर्ड ने वे इस पेज को नहीं दीं। कीबोर्ड से पेस्ट करें, हर इमेज को अलग से कॉपी करें, या मूल फ़ाइल खोलें।',
  },
  vi: {
    linked: 'Hình ảnh từ các trang web khác đã được dán dưới dạng liên kết.',
    missing:
      'Thiếu một số hình ảnh: bảng tạm không cung cấp chúng cho trang này. Hãy dán bằng bàn phím, sao chép từng hình ảnh một, hoặc mở tệp gốc.',
  },
})
