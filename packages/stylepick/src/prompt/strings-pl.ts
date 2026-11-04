// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Polish (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_PL: Record<PageKind, string> = {
  deck: 'prezentacji',
  poster: 'plakatu',
  site: 'strony internetowej',
  doc: 'dokumentu',
  social: 'posta w mediach społecznościowych',
  card: 'kartki',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} i ${xs.at(-1)}`

export const PROMPT_PL: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Charakter wizualny',
  palette: 'Paleta',
  type: 'Typografia',
  detail: 'Linie, kształty i obrazy',
  composition: 'Kompozycja',
  pictures: 'Obrazy',
  avoid: 'Unikaj',
  accentOnly: 'Jako subtelny akcent',
  picture: {
    lead: 'Styl {name}',
    palette: 'Paleta',
    roles: {
      ground: 'tło',
      text: 'elementy pierwszego planu',
      primary: 'kolor główny',
      accent: 'akcent',
      accent2: 'najdrobniejsze akcenty kolorystyczne',
    },
    aspect: 'Proporcje obrazu: 3:2 (zmień w razie potrzeby)',
    avoid: 'Unikaj',
    exclusions: {
      text: 'tekstu i liter',
      logos: 'logo',
      watermarks: 'znaków wodnych',
      brands: 'rzeczywistych marek',
      people: 'prawdziwych osób',
    },
  },
  forKind: (name, kind) => `Przygotuj szablon ${KIND_PL[kind]} w stylu ${name}.`,
  forUser: (name) => `Przygotuj projekt w stylu ${name}.`,
  forAi: (name) => `Styl: ${name}. Przygotuj projekt w tym stylu.`,
  reference:
    'Traktuj te wskazówki jako punkt odniesienia, a nie zbiór sztywnych reguł: zachowaj charakter stylu, a szczegóły dostosuj do treści.',
  roles: {
    ground: 'tło strony',
    surface: 'panele i karty',
    text: 'tekst',
    muted: 'tekst drugorzędny',
    primary: 'kolor główny: nagłówki, kluczowe kształty, przyciski',
    accent: 'drugi kolor, na mniejszych powierzchniach',
    accent2: 'trzeci kolor, najdrobniejsze akcenty',
    line: 'linie podziału i obramowania',
  },
  lightSet: 'Jasne strony',
  darkSet: 'Ciemne strony',
  voiceLabel: 'Ton tekstów',
  cjk: 'Dla tekstu po chińsku, japońsku i koreańsku',
  heading: 'Nagłówki',
  body: 'Tekst główny',
  accentFace: 'Cytaty i wyróżnienia',
  lines: 'Linie',
  shapes: 'Kształty i ramki obrazów',
  photos: 'Sposób opracowania zdjęć',
  icons: 'Ikony',
  density: 'Zagęszczenie elementów',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'podwójne',
          thickThin: 'gruba i cienka',
          thinThick: 'cienka i gruba',
          tri: 'potrójne',
        }[l.compound],
      l.dash &&
        { dashed: 'kreskowane', dotted: 'kropkowane', 'dash-dot': 'kreskowo-kropkowe' }[l.dash],
      `linie podziału o grubości ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'obrazy przycięte do tego kształtu'
        : s.corners === 0
          ? 'narożniki proste'
          : `narożniki zaokrąglone promieniem ${Math.round(s.corners * 100)} % krótszego boku`,
      s.shadow && 'miękki cień',
      s.glow && 'poświata',
      s.outlined && 'karty z obramowaniem',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Układy do stosowania naprzemiennie:',
  plan: {
    deck: (l) =>
      `Zaplanuj slajdy: okładka w układzie „${l[0]}”, slajdy działowe w układzie „${l[1] ?? l[0]}”, a slajdy z treścią z naprzemiennym wykorzystaniem układów: ${list(l)}. Nigdy nie stosuj tego samego układu na dwóch kolejnych slajdach; na każdym wyznacz jeden wyraźny punkt skupiający uwagę.`,
    poster: (l) =>
      `Wybierz jeden układ, „${l[0]}”${l[1] ? ` lub „${l[1]}”` : ''}, i konsekwentnie go stosuj: jeden element dominujący, wszystkie pozostałe wyraźnie mniejsze.`,
    site: (l) =>
      `Główna sekcja otwierająca w układzie „${l[0]}”; w kolejnych sekcjach stosuj naprzemiennie układy: ${list(l.slice(1).length ? l.slice(1) : l)}, na jednej spójnej siatce.`,
    doc: (l) =>
      `Okładka w układzie „${l[0]}”; strony wewnętrzne w układzie „${l[1] ?? l[0]}”, a strony z wyróżnioną treścią w układzie „${l[2] ?? l[0]}”.`,
    social: (l) =>
      `Jeden układ na post: „${l[0]}”; w obrębie serii stosuj naprzemiennie układy: ${list(l)}.`,
    card: (l) => `Przód w układzie „${l[0]}”; tył spokojniejszy, w układzie „${l[1] ?? l[0]}”.`,
  },
  examples: {
    title: 'Przykłady do przeanalizowania',
    intro:
      'Jeśli możesz otwierać linki internetowe, najpierw przeanalizuj te przykłady: pokazują ten styl w praktyce. Odtwórz charakter wizualny (kolory, typografię, linie, fakturę, kompozycję); nigdy nie kopiuj treści, tekstów ani obrazów. Bez dostępu do internetu pomiń ten krok.',
    page: 'Działająca strona internetowa w tym stylu',
    picture: 'Obraz w tym stylu',
    preview: 'Projekt w tym stylu',
    colon: ': ',
  },
  fonts: {
    title: 'Kroje pisma',
    roles: {
      heading: 'Nagłówki',
      body: 'Tekst główny',
      accent: 'Cytaty i wyróżnienia',
      'zh-heading': 'Nagłówki po chińsku',
      'zh-body': 'Tekst główny po chińsku',
      'ja-heading': 'Nagłówki po japońsku',
      'ja-body': 'Tekst główny po japońsku',
      'ko-heading': 'Nagłówki po koreańsku',
      'ko-body': 'Tekst główny po koreańsku',
    },
    gladoffice:
      'Wczytaj każdy krój pisma z serwisu z fontami GladOffice: umieść odpowiadający mu wiersz w <head> strony, a następnie ustaw jego font-family w CSS.',
    google:
      'Wczytaj kroje pisma z Google Fonts: umieść ten wiersz w <head> strony, a następnie ustaw font-family każdego kroju w CSS.',
    googleMissing:
      'Tych krojów nie ma w Google Fonts, więc wczytaj je z serwisu z fontami GladOffice, każdy za pomocą osobnego wiersza w <head>:',
    download: 'Udostępnij pliki fontów razem ze stroną. Dla każdego z poniższych krojów:',
    steps: [
      '1. Pobierz wszystkie jego archiwa zip i rozpakuj je do przeznaczonego dla niego folderu obok strony; zachowaj w nim plik licencji (każde archiwum zawiera ten sam plik).',
      '2. Umieść odpowiadające mu wiersze w <head> strony.',
      '3. Ustaw jego font-family w CSS.',
    ],
    zip: 'Archiwum zip',
    folder: 'Folder',
    fallback:
      'Jeśli krój pisma się nie wczyta, użyj najbliższej rodziny ogólnej (serif, sans-serif, monospace lub cursive, zależnie od charakteru pisma), nigdy innego kroju wskazanego z nazwy.',
    colon: ': ',
  },
  forUserKind: (name, kind) => `Przygotuj projekt ${KIND_PL[kind]} w stylu ${name}.`,
  guide: {
    process: 'Sposób pracy',
    processLines: [
      '1. Przed układaniem elementów zapisz, co projektujesz, kto i gdzie będzie z tego korzystać, co musi zrozumieć w trzy sekundy i jaki jeden charakterystyczny zabieg tego stylu zapamięta.',
      '2. Wyobraź sobie wersję, którą zrobiłby każdy, a potem stwórz inną: niech styl kształtuje kompozycję, zamiast jedynie zmieniać kolory gotowego układu.',
      '3. Używaj prawdziwych, konkretnych treści (nazw, miejsc, dat, cen). Bez lorem ipsum, fikcyjnych firm i przykładowych osób, bez zmyślonych opinii, nagród czy statystyk. Pomiń fakt, którego nie podano, zamiast go wymyślać; nie zostawiaj pustych miejsc ani dopisków „do potwierdzenia”.',
      '4. Przed odpowiedzią przejrzyj całość jeden raz. Czy po rozmyciu obrazu główny element nadal jest widoczny jako pierwszy? Czy projekt pasowałby bez zmian do innego tematu? Czy każdy element ma zadanie? Czy charakter stylu nie został osłabiony? Popraw wszystko w jednym przebiegu, a potem zakończ.',
    ],
    craft: 'Warsztat projektowy',
    craftLines: [
      '- Typografia: tylko kroje podane powyżej; każdy poziom co najmniej 1.3 raza większy od następnego; tytuły najwyżej w trzech wierszach; interlinia tekstu głównego od 1.4 do 1.6 (od 1.6 do 1.8 dla chińskiego, japońskiego i koreańskiego), od 45 do 75 znaków w wierszu; wyróżnienia grubością lub wielkością pisma, nigdy zmianą koloru pojedynczego słowa.',
      '- Odstępy: jedna skala (4, 8, 16, 24, 32, 48, 64, 96 px); małe wewnątrz grup, duże między nimi, większe nad nagłówkiem niż pod nim; kilka wspólnych linii wyrównania.',
      '- Kolory: role palety podane powyżej. Kontrast tekstu głównego co najmniej 4.5:1 względem tego, co rzeczywiście znajduje się za nim, a dużego tekstu 3:1; tekst na obrazie tylko w spokojnym obszarze lub na półprzezroczystej warstwie poprawiającej kontrast.',
      '- Teksty: krótkie i konkretne, tytuł pasujący tylko do tego tematu, przyciski opisujące swoje działanie. Bez pustych frazesów (wznieś na wyższy poziom, bezproblemowo, uwolnij potencjał, nowa generacja), bez haseł typu „Nie X. Y.”.',
      '- Obrazy: technika właściwa dla stylu i jeden język wizualny; niewiele obrazów, dużych i z konkretnym zadaniem; pojedyncze obiekty z wyciętym tłem; żaden ważny element nie może zostać ucięty. Bez tekstu, logo, rzeczywistych marek i prawdziwych osób, bez obrazów składanych z podstawowych kształtów. Jeśli nie możesz tworzyć obrazów, napisz dla każdego polecenie według wzorca powyżej i zostaw podpisaną ramkę.',
      '- Zrezygnuj z typowych oznak projektu AI, chyba że wymaga ich styl: etykieta wersalikami nad każdym nagłówkiem, ozdobne „01 —” lub „02 / 06”, paski „A · B · C”, strzałki doklejone do przycisków, trzy identyczne karty z ikoną w rzędzie, karty w kartach, gradienty od fioletu do błękitu, poświaty, ikony emoji.',
      '- Różnorodność: zmieniaj kompozycję między stronami i sekcjami, nigdy ten sam układ dwa razy z rzędu; nie wybieraj automatycznie wyśrodkowanej sekcji otwierającej, siatki kart ani podziału na dwie równe połowy.',
      '- Jeśli możesz dołączać obrazy, dodaj dwa lub trzy przykładowe obrazy tego stylu jako odniesienie dla techniki, koloru i faktury, a nie ich tematyki.',
    ],
    kind: {
      site: {
        title: 'Dla strony internetowej',
        lines: [
          '- Działająca, responsywna strona w HTML i CSS: od 320 px szerokości po duże ekrany, bez przewijania w poziomie, na telefonach jedna kolumna; tekst główny od 16 do 18 px, nic poniżej 14 px; nagłówki sekcji co najmniej 32 px na komputerze.',
          '- Pierwszy ekran wyjaśnia, czego dotyczy strona, i proponuje jedno główne działanie. Nie stosuj odruchowo schematu: sekcja otwierająca, trzy funkcje, opinie, wezwanie do działania; każda sekcja ma własną kompozycję i powód istnienia.',
          '- Każdy element prowadzący do adresu jest linkiem <a href>, nawet jeśli wygląda jak przycisk; linki do innych witryn otwierają się w nowej karcie (rel="noopener noreferrer"). Każdy link i przycisk ma widoczny stan po najechaniu kursorem i po uzyskaniu fokusu, bez przesuwania elementu ani ukrywania tekstu, kursor w kształcie dłoni i obszar kliknięcia 44 px.',
          '- Przy jasnym i ciemnym wariancie palety stosuj prefers-color-scheme i sprawdź kontrast w obu.',
          '- Ruch: krótki (od 150 do 500 ms, transform i opacity), animacje wejścia tylko raz, bez ruchu w nieskończoność; respektuj prefers-reduced-motion; treść widoczna bez JavaScript.',
          '- Linie podziału, kropki, bloki i ramki w CSS, nie w SVG ani jako obrazy; ikony z jednego zestawu, o tej samej grubości kreski; semantyczny HTML, teksty alternatywne, etykiety nad polami.',
          '- Sprawdź przy szerokościach 320, 390, 768 i 1280 px.',
        ],
      },
      deck: {
        title: 'Dla prezentacji',
        lines: [
          '- Slajdy w proporcjach 16:9 (1920 × 1080). Najpierw plan: dla każdego slajdu określ rolę, tytuł, przekaz w jednym zdaniu i główny element wizualny. Jedna myśl na slajd.',
          '- Tytuły wyrażają wniosek („Rezerwacje wzrosły o 28 % od maja”, a nie „Rezerwacje”), w jednym lub dwóch wierszach.',
          '- Przy szerokości 1920 px: tytuły od 56 do 96 px, tekst główny co najmniej 28 px, nic poniżej 20 px, najwyżej około 40 słów na slajdzie. Podziel przeładowany slajd zamiast zmniejszać tekst.',
          '- Jedna siatka i jeden system marginesów na wszystkich slajdach; tytuły i powtarzające się elementy pozostają w tym samym miejscu.',
          '- Co najmniej cztery rodziny układów na osiem slajdów, nigdy ten sam układ dwa razy z rzędu, spokojny slajd po gęsto wypełnionym.',
          '- Trzy lub więcej liczb przedstaw na wykresie z etykietami przy danych i wyróżnioną kluczową wartością; etapy jako schemat przepływu; jedna duża liczba może wypełnić cały slajd.',
          '- Każdy slajd ma notatki prelegenta: od dwóch do czterech zdań o tym, co powiedzieć.',
          '- Zakończ konkretnie: działaniem, kontaktem lub datą.',
        ],
      },
      poster: {
        title: 'Dla plakatu lub ulotki',
        lines: [
          '- Dostarcz obszar roboczy o stałych wymiarach (na przykład A3 w pionie lub 1080 × 1350 px), nie przewijaną stronę.',
          '- Jeden dominujący element, obraz lub tytuł, i trzy wyraźne poziomy: tytuł, kluczowe informacje, drobny druk. Całość czytelna w pół sekundy przy szerokości 300 px i z odległości kilku metrów.',
          '- Tytuł z kilku słów; data, miejsce i sposób udziału zgrupowane tam, gdzie kończy się wędrówka wzroku.',
          '- Pomysł wizualny zamiast dekoracji: obraz i słowa tworzą jedną kompozycję.',
          '- Wszystkie ważne elementy odsunięte od krawędzi o co najmniej 5 %; do druku dodaj 3 mm spadu, a drobny druk zachowaj w wielkości co najmniej 8 pt.',
          '- Bez tekstu na złożonych fragmentach obrazu; kontrast czytelny także w druku i świetle dziennym.',
        ],
      },
      social: {
        title: 'Dla posta w mediach społecznościowych',
        lines: [
          '- Użyj wymiarów platformy: 1080 × 1080, 1080 × 1350 lub 1080 × 1920 dla relacji (bez kluczowego tekstu w górnych 220 i dolnych 300 px).',
          '- Post zatrzymuje przewijanie w pół sekundy: jeden temat, jeden przekaz, tytuł od trzech do ośmiu słów o wielkości co najmniej 80 px, nic poniżej 24 px.',
          '- Karuzela zaczyna się od przyciągnięcia uwagi, przedstawia jedną myśl na slajd i kończy się następnym krokiem; jeden system wizualny, inna kompozycja na każdym slajdzie.',
          '- Wysoki kontrast i niewiele słów; bez drobnego druku, linków i kodów QR, z których nie da się skorzystać podczas przeglądania postów.',
        ],
      },
      doc: {
        title: 'Dla dokumentu',
        lines: [
          '- Strony A4 lub Letter z marginesami od 18 do 25 mm; tekst główny od 10 do 12 pt, interlinia około 1.45, wiersze od 60 do 75 znaków; wyraźnie zróżnicowane poziomy nagłówków, z których można utworzyć spis treści.',
          '- Styl wyeksponuj na okładce, w nagłówkach, liniach podziału i akcentach; strony z tekstem pozostają spokojne i czytelne, także po wydrukowaniu w odcieniach szarości.',
          '- Zacznij od krótkiego wprowadzenia, które przedstawia sedno; wyeksponuj jeden cytat lub kluczową liczbę w dużym rozmiarze jako punkt skupiający uwagę na stronie.',
          '- Tabele z wierszami nagłówków, wyrównanymi liczbami z jednostkami i bez pionowych linii; ilustracje z podpisami.',
          '- Nagłówki pozostają razem z tekstem, bez pojedynczego wiersza zostawionego na górze lub dole strony; numery stron i żywa pagina.',
          '- W HTML dodaj CSS do druku (rozmiar strony i marginesy w @page).',
        ],
      },
      card: {
        title: 'Dla kartki',
        lines: [
          '- Mały, stały format (zaproszenie 5 × 7 in, kartka okolicznościowa, wizytówka 85 × 55 mm), przód i w razie potrzeby spokojniejszy tył.',
          '- Jeden główny przekaz; najważniejsze informacje (nazwy i nazwiska, data, godzina, miejsce, sposób odpowiedzi) zgrupowane i wyraźnie czytelne, nic poniżej 7 pt na wizytówce lub 9 pt w pozostałych formatach.',
          '- Jeden obraz lub ornament charakterystyczny dla stylu; wyśrodkowane kompozycje pasują do zaproszeń i kartek z życzeniami.',
          '- Zachowaj odstęp tekstu 4 mm od linii cięcia i dodaj 3 mm spadu do druku.',
        ],
      },
    },
  },
  subject:
    'Napisz każde polecenie wygenerowania obrazu według tego wzorca, zastępując `{subject}` jednym prostym zdaniem, które wymienia wszystkie elementy mające się pojawić, na przykład: „Temat: martwa natura na blacie stołu: okrągły ceramiczny czajniczek, dwie małe filiżanki i zamknięta książka”. Bez tekstu, logo i twarzy na obrazach.',
}
