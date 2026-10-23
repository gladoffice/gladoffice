// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Dostawca AI i lokalne ustawienia klucza',
  byokTitle: 'Użyj własnego klucza',
  byokNote:
    'GladOffice nie ma serwera AI, konta ani kredytów. Tylko kliknięcie Wyślij łączy się z wybranym dostawcą i może wiązać się z opłatami za jego API.',
  provider: 'Dostawca',
  customProvider: 'Własny zgodny z OpenAI',
  customBaseUrl: 'Bazowy adres URL własnego API',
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
  savedRemembered: 'Zapisano w tej przeglądarce. Nie wysłano żadnego żądania sieciowego.',
  savedSession: 'Gotowe na tę sesję. Nie wysłano żadnego żądania sieciowego.',
  sessionNotStored:
    'Gotowe na tę sesję. Nowy klucz nie został zapisany, ale wcześniej zapisany klucz może pozostać w pamięci przeglądarki i wrócić po przeładowaniu. Aby go usunąć, wyczyść dane tej witryny w ustawieniach przeglądarki.',
  saveFailed: 'Nie udało się zapisać ustawień.',
  forgotten: 'Klucz został usunięty.',
  forgetPartial:
    'Klucz jest wyłączony dla tej strony, ale wcześniej zapisany klucz może pozostać w pamięci przeglądarki. Aby go usunąć, wyczyść dane tej witryny w ustawieniach przeglądarki.',
  forgetFailed:
    'Nie udało się wyczyścić pamięci przeglądarki. Wyczyść dane tej witryny w ustawieniach przeglądarki.',
  help_anthropic:
    'Bezpośrednie żądania zawierają wymagany przez Anthropic nagłówek direct-browser-access. Twój klucz i wybrany tekst trafiają tylko do api.anthropic.com.',
  help_openai:
    'Bezpośrednie żądania trafiają do api.openai.com. OpenAI zaleca przechowywanie kluczy po stronie serwera; własny klucz w przeglądarce jest widoczny dla skryptów i rozszerzeń. Obsługa CORS może się różnić w zależności od punktu końcowego lub konta.',
  help_gemini:
    'Bezpośrednie żądania trafiają do generativelanguage.googleapis.com, z kluczem w nagłówku, nigdy w adresie URL. Google zaleca przechowywanie kluczy produkcyjnych po stronie serwera.',
  help_custom:
    'Używaj zaufanego punktu końcowego. Musi obsługiwać POST /chat/completions oraz żądania wstępne OPTIONS zezwalające na Twoje źródło, Content-Type i Authorization. GladOffice nie może obejść CORS. HTTP jest dozwolone tylko dla localhost lub 127.0.0.1, zgodnie z uprawnieniami przeglądarki do sieci lokalnej.',
  error_provider: 'Wybierz obsługiwanego dostawcę AI.',
  error_key: 'Wpisz własny klucz API.',
  error_model: 'Wpisz identyfikator modelu od dostawcy.',
  error_modelSpaces: 'Identyfikator modelu nie może zawierać spacji.',
  error_baseUrl: 'Wpisz pełny bazowy adres URL własnego API.',
  error_ipv6:
    'Dla lokalnych punktów końcowych HTTP użyj http://localhost lub http://127.0.0.1. HTTP przez IPv6 jest blokowane przez zasady bezpieczeństwa przeglądarki.',
  error_https: 'Własne punkty końcowe muszą używać HTTPS (lub HTTP na localhost).',
  error_endpointParts:
    'Punkt końcowy nie może zawierać danych logowania, parametrów zapytania ani fragmentu.',
  decisionsTitle: 'Decyzje',
  decisionsNote:
    'Niektóre kroki wymagają wyboru zamiast pisania, na przykład dobrania odpowiedniego układu. Zajmuje się nimi Twój model czatu, chyba że wybierzesz Jev, model decyzyjny, przez OpenRouter.',
  decisionsChatModel: 'Użyj modelu czatu',
  decisionsJev: 'Jev przez OpenRouter',
  openRouterKey: 'Klucz API OpenRouter',
  help_jev:
    'Prośby o podjęcie decyzji trafiają wtedy do openrouter.ai z tym kluczem, tylko gdy dany krok wymaga decyzji. Do tego klucza stosuje się powyższe ustawienie zapamiętywania.',
  error_decisionsKey: 'Wpisz swój klucz API OpenRouter dla Jev.',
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
  error_decisionsKeyRejected:
    'OpenRouter odrzucił klucz używany do podejmowania decyzji przez Jev. Sprawdź klucz w ustawieniach AI.',
  rememberDesktop: 'Zapamiętaj moje klucze w systemowym pęku kluczy',
  rememberNoteDesktop:
    'Niezaznaczone: tylko w pamięci, usuwany po zamknięciu GladOffice lub przeładowaniu tego okna. Zaznaczone: przechowywany w systemowym pęku kluczy (Keychain w macOS, Menedżer poświadczeń w Windows, Secret Service w systemie Linux), dopóki go nie zapomnisz. Nigdy nie używaj wspólnego klucza.',
  storageUnavailableDesktop:
    'Systemowy pęk kluczy jest niedostępny. Klucze nadal mogą być używane w pamięci.',
  savedRememberedDesktop:
    'Zapisano w systemowym pęku kluczy. Nie wysłano żadnego żądania sieciowego.',
  sessionNotStoredDesktop:
    'Gotowe na tę sesję. Nowy klucz nie został zapisany, ale wcześniej zapisany klucz może pozostać w systemowym pęku kluczy i wrócić po ponownym uruchomieniu. Aby go usunąć, usuń wpis GladOffice w aplikacji pęku kluczy.',
  forgetPartialDesktop:
    'Klucz jest wyłączony w tym oknie, ale wcześniej zapisany klucz może pozostać w systemowym pęku kluczy. Aby go usunąć, usuń wpis GladOffice w aplikacji pęku kluczy.',
  forgetFailedDesktop:
    'Nie udało się wyczyścić systemowego pęku kluczy. Usuń wpis GladOffice w aplikacji pęku kluczy.',
  help_customDesktop:
    'Używaj zaufanego punktu końcowego. Musi obsługiwać POST /chat/completions. Aplikacja desktopowa sama wysyła żądania, więc CORS nie ma zastosowania. HTTP jest dozwolone tylko dla localhost lub 127.0.0.1.',
  decisionsNoteDesktop:
    'Niektóre kroki wymagają wyboru zamiast pisania, na przykład dobrania odpowiedniego układu. Zajmuje się nimi Twój model czatu, chyba że wybierzesz Jev, model decyzyjny, przez OpenRouter lub TypeSafe.',
  decisionsJevTypeSafe: 'Jev przez TypeSafe',
  typeSafeKey: 'Klucz API TypeSafe',
  help_jevTypeSafe:
    'Prośby o podjęcie decyzji trafiają wtedy do api.typesafe.ai z tym kluczem, tylko gdy dany krok wymaga decyzji. Do tego klucza stosuje się powyższe ustawienie zapamiętywania.',
  error_decisionsKeyTypeSafe: 'Wpisz swój klucz API TypeSafe dla Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe odrzucił klucz używany do podejmowania decyzji przez Jev. Sprawdź klucz w ustawieniach AI.',
  instructionsNoteApp:
    'Stałe instrukcje, których AI przestrzega w jednym edytorze, na przykład formaty liczb lub zasady marki. Są zapisywane w GladOffice na tym urządzeniu i wysyłane z każdym żądaniem z tego edytora.',
  instructionsSavedApp: 'Zapisano na tym urządzeniu.',
  rememberMobile: 'Zapamiętaj moje klucze na tym urządzeniu',
  rememberNoteMobile:
    'Niezaznaczone: tylko w pamięci, usuwany po zamknięciu GladOffice. Zaznaczone: przechowywany w bezpiecznym magazynie tego urządzenia (Android Keystore lub iOS Keychain), dopóki go nie zapomnisz. Nigdy nie używaj wspólnego klucza.',
  storageUnavailableMobile:
    'Bezpieczny magazyn na tym urządzeniu jest niedostępny. Klucze nadal mogą być używane w pamięci.',
  savedRememberedMobile:
    'Zapisano w bezpiecznym magazynie tego urządzenia. Nie wysłano żadnego żądania sieciowego.',
  sessionNotStoredMobile:
    'Gotowe na tę sesję. Nowy klucz nie został zapisany, ale wcześniej zapisany klucz może pozostać na tym urządzeniu i wrócić po ponownym uruchomieniu. Aby go usunąć, wyczyść dane aplikacji GladOffice w ustawieniach urządzenia.',
  forgetPartialMobile:
    'Klucz jest na razie wyłączony, ale wcześniej zapisany klucz może pozostać na tym urządzeniu. Aby go usunąć, wyczyść dane aplikacji GladOffice w ustawieniach urządzenia.',
  forgetFailedMobile:
    'Nie udało się wyczyścić bezpiecznego magazynu na tym urządzeniu. Wyczyść dane aplikacji GladOffice w ustawieniach urządzenia.',
  help_customMobile:
    'Używaj zaufanego punktu końcowego. Musi obsługiwać POST /chat/completions. Aplikacja sama wysyła żądania, więc CORS nie ma zastosowania. HTTP jest dozwolone tylko dla localhost lub 127.0.0.1.',
} satisfies AiPanelStrings
