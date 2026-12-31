// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Informacje: {topic}',
  notReady:
    'Zapisano ustawienia, ale asystent AI pozostanie wyłączony, dopóki test połączenia nie zakończy się pomyślnie.',
  byokNote:
    'GladOffice nie oferuje własnego serwera AI, konta ani kredytów. Z wybranym dostawcą łączą się tylko przyciski „Użyj tych ustawień”, „Przetestuj połączenie” i „Wyślij” oraz uruchomione przez ciebie polecenia AI. Dostawca może pobierać opłaty za korzystanie z usługi.',
  provider: 'Dostawca',
  customProvider: 'Własny zgodny z OpenAI',
  customBaseUrl: 'Bazowy adres URL własnego API',
  hostsLabel: 'Inne hosty, z którymi aplikacja może się łączyć (po jednym w wierszu)',
  hostsNote: 'Dodane hosty zaczną działać po ponownym wczytaniu strony.',
  hostNotAllowed:
    'Ta strona nie może łączyć się z {host}. Dodaj go w polu “Inne hosty, z którymi aplikacja może się łączyć”, a następnie wczytaj stronę ponownie.',
  modelId: 'Identyfikator modelu',
  modelPlaceholder: 'Użyj identyfikatora modelu od dostawcy',
  apiKey: 'Klucz API',
  remember: 'Zapamiętaj mój klucz w tej przeglądarce',
  rememberNote:
    'Niezaznaczone: tylko w pamięci, usuwany po zamknięciu lub przeładowaniu strony. Zaznaczone: przechowywany bez szyfrowania w tym profilu przeglądarki, dopóki go nie zapomnisz lub nie wyczyścisz danych witryny. Skrypty z tego źródła i rozszerzenia przeglądarki mogą mieć do niego dostęp. Nigdy nie używaj wspólnego klucza.',
  useSettings: 'Użyj tych ustawień',
  forgetKey: 'Zapomnij klucz',
  askTitle: 'Zapytaj AI',
  storageUnavailable:
    'Pamięć przeglądarki jest niedostępna. Klucze nadal mogą być używane w pamięci, jeśli jest to dozwolone.',
  savedRemembered:
    'Zapisano w tej przeglądarce. Nic nie jest wysyłane, dopóki nie naciśniesz Wyślij lub Przetestuj połączenie albo nie uruchomisz polecenia AI.',
  savedSession:
    'Gotowe. Klucz jest przechowywany do zamknięcia lub przeładowania tej strony. Nic nie jest wysyłane, dopóki nie naciśniesz Wyślij lub Przetestuj połączenie albo nie uruchomisz polecenia AI.',
  sessionNotStored:
    'Gotowe na tę sesję. Nowy klucz nie został zapisany, ale wcześniej zapisany klucz może pozostać w pamięci przeglądarki i wrócić po przeładowaniu. Aby go usunąć, wyczyść dane tej witryny w ustawieniach przeglądarki.',
  saveFailed: 'Nie udało się zapisać ustawień.',
  forgotten: 'Klucz został usunięty.',
  forgetPartial:
    'Klucz jest wyłączony dla tej strony, ale wcześniej zapisany klucz może pozostać w pamięci przeglądarki. Aby go usunąć, wyczyść dane tej witryny w ustawieniach przeglądarki.',
  forgetFailed:
    'Nie udało się wyczyścić pamięci przeglądarki. Wyczyść dane tej witryny w ustawieniach przeglądarki.',
  help_anthropic:
    'Żądania trafiają prosto do api.anthropic.com. Twój klucz i wysyłany tekst trafiają tylko tam.',
  help_openai:
    'Żądania trafiają prosto do api.openai.com. Klucz zostaje w tej przeglądarce, gdzie mogą go odczytać inne skrypty i rozszerzenia na tej stronie, więc użyj klucza, który możesz unieważnić.',
  help_gemini:
    'Żądania trafiają prosto do generativelanguage.googleapis.com. Klucz jest przesyłany w nagłówku, nigdy w adresie.',
  help_custom:
    'Dla każdej usługi, która działa jak API czatu OpenAI. Wpisz jej bazowy adres URL, który zwykle kończy się na /v1. Usługa musi przyjmować żądania ze stron internetowych; Przetestuj połączenie powie ci, jeśli tego nie robi. Zwykłe http:// działa tylko dla localhost.',
  error_provider: 'Wybierz obsługiwanego dostawcę AI.',
  error_key: 'Wpisz własny klucz API.',
  error_model: 'Wpisz identyfikator modelu od dostawcy.',
  error_modelSpaces: 'Identyfikator modelu nie może zawierać spacji.',
  error_baseUrl: 'Wpisz pełny bazowy adres URL usługi, na przykład https://api.example.com/v1.',
  error_ipv6:
    'Dla lokalnych punktów końcowych HTTP użyj http://localhost lub http://127.0.0.1. HTTP przez IPv6 jest blokowane przez zasady bezpieczeństwa przeglądarki.',
  error_https: 'Własne punkty końcowe muszą używać HTTPS (lub HTTP na localhost).',
  error_endpointParts:
    'Punkt końcowy nie może zawierać danych logowania, parametrów zapytania ani fragmentu.',
  instructionsTitle: 'Instrukcje',
  instructionsNote:
    'Stałe instrukcje, których AI przestrzega w jednym edytorze, na przykład formaty liczb lub zasady marki. Są zapisywane w tej przeglądarce i wysyłane z każdym żądaniem z tego edytora.',
  instructionsEditor: 'Edytor',
  instructionsText: 'Instrukcje dla tego edytora',
  instructionsPlaceholder: 'Na przykład: używaj dat ISO i dwóch miejsc po przecinku.',
  saveInstructions: 'Zapisz instrukcje',
  instructionsSaved: 'Zapisano w tej przeglądarce.',
  instructionsFailed: 'Nie udało się zapisać instrukcji.',
  editor_docs: 'Dokumenty',
  editor_sheets: 'Arkusze kalkulacyjne',
  editor_slides: 'Prezentacje',
  editor_pdf: 'PDF',
  editor_design: 'Projekty, strony internetowe i aplikacje',
  editor_code: 'Kod i tekst',
  editor_music: 'Muzyka',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Zapamiętaj moje klucze w systemowym pęku kluczy',
  rememberNoteDesktop:
    'Niezaznaczone: tylko w pamięci, usuwany po zamknięciu GladOffice lub przeładowaniu tego okna. Zaznaczone: przechowywany w systemowym pęku kluczy (Keychain w macOS, Menedżer poświadczeń w Windows, Secret Service w systemie Linux), dopóki go nie zapomnisz. Nigdy nie używaj wspólnego klucza.',
  storageUnavailableDesktop:
    'Systemowy pęk kluczy jest niedostępny. Klucze nadal mogą być używane w pamięci.',
  savedRememberedDesktop:
    'Zapisano w systemowym pęku kluczy. Nic nie jest wysyłane, dopóki nie naciśniesz Wyślij lub Przetestuj połączenie albo nie uruchomisz polecenia AI.',
  sessionNotStoredDesktop:
    'Gotowe na tę sesję. Nowy klucz nie został zapisany, ale wcześniej zapisany klucz może pozostać w systemowym pęku kluczy i wrócić po ponownym uruchomieniu. Aby go usunąć, usuń wpis GladOffice w aplikacji pęku kluczy.',
  forgetPartialDesktop:
    'Klucz jest wyłączony w tym oknie, ale wcześniej zapisany klucz może pozostać w systemowym pęku kluczy. Aby go usunąć, usuń wpis GladOffice w aplikacji pęku kluczy.',
  forgetFailedDesktop:
    'Nie udało się wyczyścić systemowego pęku kluczy. Usuń wpis GladOffice w aplikacji pęku kluczy.',
  help_customDesktop:
    'Dla każdej usługi, która działa jak API czatu OpenAI. Wpisz jej bazowy adres URL, który zwykle kończy się na /v1. Zwykłe http:// działa tylko dla localhost.',
  instructionsNoteApp:
    'Stałe instrukcje, których AI przestrzega w jednym edytorze, na przykład formaty liczb lub zasady marki. Są zapisywane w GladOffice na tym urządzeniu i wysyłane z każdym żądaniem z tego edytora.',
  instructionsSavedApp: 'Zapisano na tym urządzeniu.',
  rememberMobile: 'Zapamiętaj moje klucze na tym urządzeniu',
  rememberNoteMobile:
    'Niezaznaczone: tylko w pamięci, usuwany po zamknięciu GladOffice. Zaznaczone: przechowywany w bezpiecznym magazynie tego urządzenia (Android Keystore lub iOS Keychain), dopóki go nie zapomnisz. Nigdy nie używaj wspólnego klucza.',
  storageUnavailableMobile:
    'Bezpieczny magazyn na tym urządzeniu jest niedostępny. Klucze nadal mogą być używane w pamięci.',
  savedRememberedMobile:
    'Zapisano w bezpiecznym magazynie tego urządzenia. Nic nie jest wysyłane, dopóki nie naciśniesz Wyślij lub Przetestuj połączenie albo nie uruchomisz polecenia AI.',
  sessionNotStoredMobile:
    'Gotowe na tę sesję. Nowy klucz nie został zapisany, ale wcześniej zapisany klucz może pozostać na tym urządzeniu i wrócić po ponownym uruchomieniu. Aby go usunąć, wyczyść dane aplikacji GladOffice w ustawieniach urządzenia.',
  forgetPartialMobile:
    'Klucz jest na razie wyłączony, ale wcześniej zapisany klucz może pozostać na tym urządzeniu. Aby go usunąć, wyczyść dane aplikacji GladOffice w ustawieniach urządzenia.',
  forgetFailedMobile:
    'Nie udało się wyczyścić bezpiecznego magazynu na tym urządzeniu. Wyczyść dane aplikacji GladOffice w ustawieniach urządzenia.',
  help_customMobile:
    'Dla każdej usługi, która działa jak API czatu OpenAI. Wpisz jej bazowy adres URL, który zwykle kończy się na /v1. Zwykłe http:// działa tylko dla localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Żądania trafiają prosto do api.deepseek.com. Klucz utworzysz na platform.deepseek.com. deepseek-flash potrafi czytać obrazy, więc może patrzeć na wyrenderowane strony; deepseek-v4-pro czyta tylko tekst.',
  help_openrouter:
    'Żądania trafiają prosto do openrouter.ai, skąd są przekazywane do wybranego modelu. Klucz utworzysz na openrouter.ai; Przetestuj połączenie pokazuje listę jego identyfikatorów modeli.',
  thinkingMode: 'Myślenie',
  thinkingAuto: 'Automatycznie (zależnie od edytora)',
  thinkingOn: 'Zawsze włączone',
  thinkingOff: 'Zawsze wyłączone',
  thinkingModeNote:
    'Myślenie jest wolniejsze, ale model popełnia mniej błędów. W trybie automatycznym model myśli w dokumentach, arkuszach kalkulacyjnych, plikach PDF i kodzie, gdzie liczy się dokładność, a w projektach, stronach internetowych, aplikacjach, prezentacjach i muzyce odpowiada szybciej.',
  pictures: 'Ten model potrafi czytać obrazy',
  picturesNote:
    'Zaznacz, jeśli model przyjmuje obrazy (wyrenderowane strony, załączone obrazy, adnotacje). Przetestuj połączenie zaznacza to, gdy dostawca to potwierdza.',
  modelReadsPictures: 'czyta obrazy',
  modelTextOnly: 'tylko tekst',
  testConnection: 'Przetestuj połączenie',
  testing: 'Testowanie połączenia…',
  testOk: 'Połączono. Klucz działa, a model “{model}” jest dostępny.',
  testPictures: 'Potrafi czytać obrazy, więc może patrzeć na wyrenderowane strony.',
  testNoPictures: 'Nie potrafi czytać obrazów, więc nie może patrzeć na wyrenderowane strony.',
  testModelMissing:
    'Połączono i klucz działa, ale ten dostawca nie ma na liście modelu “{model}”. Wybierz jeden z jego identyfikatorów modeli.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Dostawca odrzucił klucz API. Sprawdź, czy klucz został skopiowany w całości i czy nadal jest aktywny.',
  problem_rateLimit:
    'Osiągnięto limit żądań lub przydział dostawcy. Poczekaj chwilę albo sprawdź u dostawcy swój plan i saldo.',
  problem_notFound:
    'Pod tym adresem niczego nie znaleziono. Sprawdź bazowy adres URL: zwykle kończy się na /v1, bez /chat/completions.',
  problem_model:
    'Dostawca nie zna tego identyfikatora modelu. Sprawdź identyfikator modelu w ustawieniach AI.',
  problem_tooLarge:
    'Żądanie było za duże dla modelu. Zacznij nową rozmowę albo dołącz mniej plików lub mniejsze pliki.',
  problem_badRequest:
    'Dostawca odrzucił żądanie. Sprawdź identyfikator modelu w ustawieniach AI; niektóre modele nie przyjmują obrazów ani narzędzi.',
  problem_server: 'Po stronie dostawcy wystąpił problem. Spróbuj ponownie za chwilę.',
  problem_unreachable:
    'Nie udało się połączyć z dostawcą. Sprawdź połączenie i adres. Niektóre usługi nie przyjmują żądań ze stron internetowych.',
  problem_unreachableDesktop:
    'Nie udało się połączyć z dostawcą. Sprawdź połączenie i adres w ustawieniach AI.',
  problem_connectionLost:
    'Połączenie z dostawcą zostało przerwane przed końcem odpowiedzi. Spróbuj ponownie.',
  problem_invalidResponse:
    'Dostawca wysłał odpowiedź, której GladOffice nie potrafił odczytać. Spróbuj ponownie; jeśli to się powtarza, wypróbuj inny model.',
  localAgent: 'Lokalny agent (ACP)',
  help_acp:
    'Zainstaluj na tym komputerze agenta AI do programowania i zaloguj się w nim. Korzystanie z agenta jest rozliczane w ramach twojej subskrypcji u jego dostawcy. GladOffice uruchamia go dopiero po naciśnięciu przycisku „Wyślij”.',
  acpAgent: 'Agent',
  acpCustomAgent: 'Własny agent',
  acpCommand: 'Polecenie',
  acpTermsNote: 'Korzystanie tutaj z agenta podlega warunkom jego dostawcy.',
  acpChecking: 'Wyszukiwanie agenta…',
  acpFound: 'Znaleziono: {path}',
  acpNotFound: 'Nie znaleziono agenta na tym komputerze. Zainstaluj go:',
  acpLogin: 'Następnie się zaloguj:',
  acpNeedsExtension: 'Wymaga rozszerzenia przeglądarki GladOffice i konektora.',
  acpConnectorLink: 'Pobierz rozszerzenie i konektor',
  acpSetup: 'Następnie skonfiguruj konektor:',
  acpNeedsConnector: 'Wymagany jest konektor GladOffice. Skonfiguruj go:',
  copyCommand: 'Kopiuj',
  commandCopied: 'Skopiowano',
  error_agent: 'Wybierz lokalnego agenta.',
  acpProblem_noHost:
    'Do korzystania z lokalnych agentów potrzebujesz aplikacji na komputer albo rozszerzenia przeglądarki GladOffice i konektora. Sprawdź ustawienia AI.',
  acpProblem_notFound:
    'Nie znaleziono polecenia uruchamiającego agenta na tym komputerze. Sprawdź ustawienia AI.',
  acpProblem_noConnector:
    'Agent nie może połączyć się z GladOffice, bo konektor nie jest skonfigurowany. Sprawdź ustawienia AI.',
  acpProblem_start: 'Agent nie uruchomił się lub nie odpowiedział.',
  acpProblem_login: 'Agent wymaga zalogowania. Zaloguj się w terminalu i spróbuj ponownie:',
  acpProblem_exited: 'Agent nieoczekiwanie zakończył działanie. Spróbuj ponownie.',
  acpProblem_refused: 'Agent odrzucił żądanie.',
  acpProblem_protocol: 'Agent wysłał odpowiedź, której GladOffice nie potrafił odczytać.',
  acpProblem_off:
    'Lokalni agenci są wyłączeni lub ten agent nie jest zaznaczony. Włącz go w ustawieniach rozszerzenia GladOffice.',
  acpProblem_offDesktop:
    'Lokalni agenci są wyłączeni lub ten agent nie jest zaznaczony. Włącz go w ustawieniach AI, w sekcji „Lokalni agenci na tym komputerze”.',
  acpOff: 'Włącz tę funkcję w ustawieniach rozszerzenia GladOffice.',
  acpOffDesktop: 'Włącz tę funkcję poniżej, w sekcji „Lokalni agenci na tym komputerze”.',
  acpNoneTicked: 'Zaznacz agenta w ustawieniach rozszerzenia GladOffice.',
  acpNoneTickedDesktop: 'Zaznacz agenta poniżej.',
  acpOpenSettings: 'Otwórz ustawienia rozszerzenia',
  acpLocalTitle: 'Lokalni agenci na tym komputerze',
  acpSwitch: 'Zezwól GladOffice na korzystanie z lokalnych agentów AI',
  acpNoticeLead:
    'Po włączeniu tej funkcji strony GladOffice będą mogły uruchamiać na tym komputerze agentów AI, których zaznaczysz poniżej. Agenci ci będą korzystać z twojego konta i subskrypcji, aby edytować twoje dokumenty.',
  acpNoticeTrust:
    'Musisz ufać witrynie gladoffice.com. Kod działający na tej stronie może uruchamiać zaznaczonych przez ciebie agentów i odpowiadać w twoim imieniu na ich prośby o uprawnienia.',
  acpNoticeTerms:
    'Przed użyciem agenta sprawdź, czy warunki jego dostawcy pozwalają aplikacji innej firmy korzystać z twojej subskrypcji w ten sposób. Niektórzy dostawcy tego zabraniają. Na przykład nie można tu korzystać z subskrypcji Claude oferowanych przez Anthropic.',
  acpNoticeResponsible:
    'Odpowiadasz za skutki naruszenia warunków dostawcy. Dostawca może na przykład ograniczyć działanie twojego konta lub je zamknąć.',
  acpNoticeTurnOff: 'Wyłącz tę funkcję, gdy jej nie potrzebujesz.',
  acpUnderstand: 'Rozumiem',
  acpAllowed: 'Agenci, których GladOffice może uruchamiać',
  acpSaveFailed: 'Nie udało się zapisać ustawienia.',
  acpSaved: 'Zapisano.',
  acpSaveCancelled: 'Anulowano zapisywanie. Nie wprowadzono zmian.',
  copyPromptProvider: 'Kopiuj polecenie do mojego narzędzia AI (przez MCP)',
  help_prompt:
    'Stąd nic nie jest wysyłane. Każda akcja AI kopiuje polecenie. Wklej je do swojego narzędzia AI połączonego z serwerem MCP GladOffice. Narzędzie edytuje wtedy otwarty dokument. Skonfiguruj połączenie poleceniem „npx gladoffice setup”.',
  problem_offline:
    'W ustawieniach włączono opcję „Pracuj całkowicie offline”, więc nic nie wysłano. Wyłącz ją, aby skorzystać z tego dostawcy.',
  acpProblem_offline:
    'W ustawieniach włączono opcję „Pracuj całkowicie offline”, więc lokalni agenci się nie uruchamiają. Wyłącz ją, aby skorzystać z agenta.',
  encryptKey: 'Zabezpiecz klucz API hasłem szyfrującym',
  encryptKeyNote:
    'Klucz jest przechowywany w postaci zaszyfrowanej. Aplikacja prosi o hasło szyfrujące raz na stronę, przed pierwszym żądaniem. Zapomnianego hasła nie można odzyskać. Wybierz „Zapomnij klucz” i wpisz klucz ponownie.',
  passphrase: 'Hasło szyfrujące',
  passphraseConfirm: 'Potwierdź hasło szyfrujące',
  passphraseKeep: 'Pozostaw puste, aby zachować obecne hasło szyfrujące',
  error_passphrase: 'Wpisz to samo hasło szyfrujące w obu polach.',
  error_locked:
    'Klucz jest nadal zablokowany. Aby zmienić te ustawienia, wpisz jego hasło szyfrujące.',
  unlockTitle: 'Odblokuj klucz API',
  unlockText: 'Wpisz hasło szyfrujące użyte do zabezpieczenia klucza API w tej przeglądarce.',
  unlockWrong: 'Nieprawidłowe hasło szyfrujące.',
  unlockButton: 'Odblokuj',
  unlockCancel: 'Anuluj',
  problem_quota:
    'Na koncie u tego dostawcy nie ma już środków ani limitu. Sprawdź swój plan i saldo u dostawcy.',
} satisfies AiPanelStrings
