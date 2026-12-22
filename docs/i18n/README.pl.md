<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Pakiet biurowy w przeglądarce, stawiający na pracę lokalną, do dokumentów, arkuszy kalkulacyjnych, prezentacji, PDF, Markdown i HTML. Strona główna otwiera od razu środowisko pracy. Konto, serwer aplikacji, reklamy i narzędzia analityczne nie są wymagane. AI jest opcjonalna i używa klucza, który przekazujesz bezpośrednio wybranemu dostawcy.

Oparty na GenOffice firmy Mainfunc, Inc., na licencji Apache-2.0. Oryginalna historia jest zachowana poprzez zdalne repozytorium `upstream`; dokładną wersję bazową opisuje UPSTREAM.md.

## Konfiguracja środowiska deweloperskiego

Aby szybko sklonować repozytorium, użyj `git clone --filter=blob:none https://github.com/gladoffice/gladoffice`; pliki starszych commitów są pobierane dopiero wtedy, gdy potrzebuje ich jakieś polecenie.

Po sklonowaniu i ponownie po każdym pull uruchom oba polecenia w katalogu głównym repozytorium:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git nie przechowuje obrazów szablonów ani hostowanych czcionek (packs.json przypina je do pakietów w wydaniach `assets-*` repozytorium [gladoffice/assets](https://github.com/gladoffice/assets)), dlatego samo `bun install` ich nie pobiera, a budowanie zatrzymuje się z błędem. Pierwsze pobranie ściąga około 8,5 GB; inne klony i worktree na tym samym komputerze używają ponownie pobranych pakietów. Potem `bun run dev` uruchamia serwer deweloperski.

## Budowanie na Ubuntu

Użyj Node 22.12+ (zalecany 24), Bun 1.4+, stabilnego Rust, celu wasm32 i wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

Statyczna witryna jest generowana w `dist/`. Udostępniaj ją przez serwer HTTP; otwarcie index.html jako pliku nie zapewnia wymaganych API modułów i service workerów. Środowisko produkcyjne wymaga HTTPS. Konfigurację pamięci podręcznej, typów MIME i nagłówków opisuje apps/web/STATIC-HOSTING.md. W ramach tego zadania projektowego nie wdrożono żadnej witryny.

## Pliki i prywatność

Otwórz lokalne pliki lub przeciągnij je do pakietu. Tam, gdzie jest obsługiwane, używane jest API File System Access przeglądarki; Firefox/Safari korzystają z wyboru plików i jawnego pobierania. Ostatnie dokumenty, ustawienia i migawki odzyskiwania są przechowywane lokalnie w przeglądarce w IndexedDB. Dane przeglądarki mogą zostać usunięte lub objęte limitem miejsca, dlatego zachowuj pobrane kopie ważnych dokumentów. Praca offline wymaga wcześniejszego załadowania zasobów i zapisania ich w pamięci podręcznej; pierwsze otwarcie edytora wymaga jego zasobów.

Klucze AI domyślnie pozostają tylko w pamięci i mogą być zapamiętane lokalnie po wyraźnym wyborze. Nigdy nie są wysyłane na serwer GladOffice. Wybrany dostawca otrzymuje przesłaną treść i może naliczać opłaty za używanie API. Zasady CORS przeglądarki lub dostawcy mogą uniemożliwić korzystanie z niektórych niestandardowych punktów końcowych. Nie ujawniaj klucza na niezaufanym hoście.

## Weryfikacja i ograniczenia

To trwające przenoszenie do przeglądarki, bez gwarancji pełnej zgodności funkcjonalnej. Zapoznaj się z docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md i webowym README każdego edytora, aby poznać pomiary oraz jawnie niewspierane funkcje natywne. Końcowy raport przekazania rozróżnia kontrole zakończone powodzeniem, niepowodzeniem i niewykonane. Istniejący natywny kod źródłowy i testy mogą pozostać do porównania poza obowiązującym grafem budowania dla przeglądarki; Electron, natywna CLI, usługi aktualizacji i kod wersji enterprise nie są zależnościami webowymi.

    bun run check:web
    bun run test:e2e:web

Na komputerze testowym muszą być zainstalowane przeglądarki obsługiwane przez Playwright i zależności systemowe Linux. Przed zestawem testów dla trzech przeglądarek uruchom `bunx playwright install --with-deps chromium firefox webkit`. Nie uznawaj braku przeglądarki za zaliczenie testu.

## Licencje

Kod GladOffice, w tym kod źródłowy pochodzący z upstreamu, jest udostępniany na licencji Apache-2.0 (LICENSE), a zmienione pliki upstream są oznaczone. Szablony (`packages/templates`) są na licencji MIT; obrazy i partytury z biblioteki muzycznej są na licencji CC0-1.0; teksty publikowane wyłącznie w witrynach są na licencji CC BY-SA 4.0, a prompty udostępnione do kopiowania są na licencji CC0-1.0. Fonty, biblioteki i dołączone kopie kodu stron trzecich zachowują własne prawa autorskie i licencje. NOTICE.md i wygenerowane informacje o stronach trzecich towarzyszą statycznej dystrybucji. Katalog enterprise `ee/` został usunięty. Atrybucje prawne i dokładne pochodzenie z upstreamu są zachowane, także gdy wymieniają oryginalny projekt.
