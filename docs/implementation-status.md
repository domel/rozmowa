# Stan wdrożenia
M0: narzędzia, preferencje hostingu i PWA. M1: bank i IndexedDB. M2: trening, rubryka i historia. M3: audio i Whisper. M4: WebLLM i walidacja. M5: kopie, testy produkcyjnej powłoki i raport sprzętowy.
Repozytorium zastano bez kodu i metadanych Git. Instalacja npm oraz inspekcja API poprzedzą adaptery.

M0: skonfigurowano projekt i podkatalog Pages. Spike potwierdził obecność obu Qwen3 w registry oraz wielojęzycznych plików Whisper q8 w przypiętych rewizjach.
M1: dodano walidację, lokalny parser CSV i relacyjne operacje IndexedDB.
M2: dodano rubrykę v1, wersjonowane snapshoty, walidację cytatów i selekcję pytań. Integracja ekranów w toku.

## Zrealizowane etapy

| Etap | Stan i weryfikacja |
|---|---|
| M0 | React, TypeScript, Vite, Workbox, trasy hash, CI i ręczny workflow Pages. Build domyślnego podkatalogu i test produkcyjnego preview. |
| M1 | Bank, podgląd CSV, konflikty, rewizje, IndexedDB. Prywatny plik użytkownika sprawdzony przez parser i przez przeglądarkę: 100 dodanych, 0 błędnych, 0 pominiętych. Wykluczony z Git, builda i serwowania przez Vite. |
| M2 | Kontroler sesji, licznik, bezpieczne wznowienie od granicy próby, historia, samoocena i powtórki. Adapter testowy oceny sprawdzony z repozytorium i kopią JSON. |
| M3 | MediaRecorder, ręczny start i anulowanie, mono 16 kHz, lokalny TTS i Whisper worker. Base wykonuje transkrypcję po zimnym starcie offline w Chromium. Small przeszedł inicjalizację. Oba profile STT używają na razie WASM q8. |
| M4 | Prawdziwy worker WebLLM, wersje, profile, cache, JSON i blokada ruchu pobierania w sesji. Qwen3 1.7B zainicjalizowany na Intel Gen12LP z flagami diagnostycznymi online i po zimnym starcie offline. Ocena nie ukończyła się w limicie 180 s. |
| M5 | Polskie widoki, kopia JSON z atomowym zastąpieniem, eksport CSV, oddzielne czyszczenie, powłoka offline i raporty. Kalibracja i pełna akceptacja sprzętowa nadal otwarte. |

## Pokrycie T01–T13

| ID | Dowód i granice |
|---|---|
| T01 | `tests/domain.test.ts` oraz CSV w Playwright. Sprawdzono BOM, separatory, cytaty, wielowierszowe pola, polskie znaki, błędne wiersze, limity, duplikaty i neutralizację formuł. |
| T02 | Test transakcji z wymuszonym rollbackiem, konflikt/rewizja w przeglądarce. |
| T03 | Test granic, 7,50 → 8, walidacji kryteriów i limitu 4. |
| T04 | Test ścisłego JSON, ID, wymyślonych cytatów, przerwanego wyjścia, retry i braku wyniku po porażce. |
| T05 | Test rozdzielenia instrukcji i danych oraz jawnej negacji. Semantyczna odporność rzeczywistego LLM pozostaje do kalibracji. |
| T06 | Test miksowania i złego PCM, odmowa mikrofonu, realne dekodowanie i resampling przez próbę offline z wirtualnym mikrofonem. Pozostaje automatyczny test anulowania i zwalniania zasobów. |
| T07 | Test przejść, braku odpowiedzi, wznowienia i odrzucenia próby dla starego indeksu. Pozostaje automatyczne odtworzenie spóźnionych komunikatów workera i zmiany widoczności. |
| T08 | Snapshot, rewizja, filtrowanie, osobne źródła ocen, eksport i przywracanie. Potrzebny oddzielny test regresji zachowania z nagraniem. |
| T09 | Brak GPU, brak zgody, błąd adaptera i brak udawanego wyniku. Nie wymuszano OOM ani przepełnienia pamięci przeglądarki. |
| T10 | Produkcyjny Playwright pokrywa import, tekst i samoocenę, reload i eksport. Wstrzyknięta odpowiedź AI jest testowana w integracji domena–IndexedDB–kopia, bez testowego adaptera zaszytego w buildzie. |
| T11 | Playwright na rzeczywistym buildzie pod ścieżką projektu, manifest, aktywny SW, reload bez sieci. Test aktualizacji między wersjami pozostaje otwarty. |
| T12 | Playwright kontroluje URL, metodę i brak body w przepływie tekstowym. Zewnętrzny ruch rzeczywistego backendu oceny po warm-up wymaga osobnego przechwycenia. |
| T13 | Playwright sprawdza widok 320 px, reduced motion oraz odnośnik pomijający nawigację dostępny z klawiatury. Pełny audyt WCAG pozostaje otwarty. |

`npm ci`, lint, TypeScript i testy Vitest wykonane lokalnie z Node 24.13.0. Raport `npm audit` wskazał 10 zgłoszeń w zależnościach narzędziowych i natywnych modułach Node (m.in. sharp i tar). Aplikacja używa bundle przeglądarkowego Transformers.js, a skrypty instalacyjne są wyłączone. Zgłoszenia nadal wymagają osobnego sprawdzenia i aktualizacji zależności.

Automatyczna wersja PWA czeka na aktualizację poza ekranem treningu. Build nie zawiera wag ani użytkownikowego CSV. Bundle UI to ok. 159 kB gzip. Pracownicy i klient WebLLM są znacznie większymi, osobnymi zasobami w precache, więc pierwszy start ma dodatkowy koszt transferu powłoki.

Wyniki końcowego zestawu automatycznego: lint i typecheck przeszły, Vitest 10/10, produkcyjny build poprawny, Playwright 4/4. Jednorazowy test lokalnego CSV przeszedł dodatkowo poza zestawem CI.

## Naprawy po audycie

Plan: M1 kolejność i konflikty banku, M2 szkice i odświeżanie konfliktów sesji, M3 odrzucanie przekroczonego nagrania, M4 potwierdzenie limitu krytycznego i obsługa błędu workera, M5 cache i stabilizacja testów Playwright.

Wdrożono kolejność banku z migracją IndexedDB v2, kontrolę rewizji przy edycji, obsługę konfliktu sesji z eksportem próby, szkic w pamięci karty, odrzucenie spóźnionego nagrania, rubrykę v2 z potwierdzeniem dowodów, obsługę awarii startu i limit inicjalizacji workera oraz ochronę wspólnego runtime Whisper. Testy E2E czekają na stan po zakończeniu zapisu.

Wyniki ponownej weryfikacji: lint, typecheck oraz produkcyjny build przeszły, Vitest 10/10, Playwright 8/8. Dodatkowe próby Chromium potwierdziły odrzucenie nagrania przekraczającego limit po zablokowaniu głównego wątku przy wirtualnym mikrofonie, zachowanie wspólnego runtime przy usuwaniu sąsiedniego profilu, wykrycie niepełnego cache i odzyskanie sesji po równoległym zapisie w drugiej karcie. Modele GPU i Android nie były ponownie uruchamiane.

## Naprawy po drugim audycie

Plan M1/M2 obejmuje identyfikację instancji pytań, transakcyjne zakończenie sesji i dostęp do przerwanych treningów. M3/M4 obejmuje zachowanie pełnej transkrypcji i jawny wybór samooceny. M5 obejmuje zgodę na zachowywanie nagrań po przywróceniu kopii i wspólne limity kopii.

Wdrożono wszystkie osiem napraw. Bank nadaje nowym pytaniom identyfikator instancji, a zapis starszej edycji sprawdza instancję i wersję rekordu. Powtórki dają dawnym rekordom zgodność przez datę utworzenia. Zakończenie sesji sprawdza jej aktualny indeks w transakcji. Trening wyświetla wszystkie rozpoczęte sesje. Każda próba zaczyna się z pustą samooceną. Pełny tekst transkrypcji jest dostępny do edycji i zapisu, a ocena AI uwzględnia limit długości całego wejścia modelu. Kopia przywraca włączone zachowywanie przyszłych nagrań po osobnej zgodzie. Zapis próby sprawdza aktualne ustawienie w bazie. Eksport i import mają wspólne limity rozmiaru i liczby rekordów.

Weryfikacja lokalna przeszła na Node 24.13.0. ESLint, TypeScript i build produkcyjny używany przez Playwright zakończyły się poprawnie. Vitest 13/13, Playwright 13/13. Próba długiej transkrypcji użyła wirtualnego mikrofonu Chromium i kontrolowanego wyniku workera testowego. Inferencja sprzętowa i Android nie były w tej rundzie weryfikowane.

## Naprawy po trzecim audycie

Plan obejmuje zapis preferencji między kartami, usuwanie pytań i obsługę CSV (M1), pomijanie odpowiedzi (M2), cykl życia cache modeli (M3–M4) oraz walidację kopii i testy regresji (M5).

Preferencje i usuwanie pytań sprawdzają w transakcji stan, na którym oparto formularz. Po konflikcie aplikacja odświeża dane i prosi o ponowienie zmiany na aktualnym stanie. Pytania wielowierszowe zachowują treść po zapisie, a błędy cytowania CSV są przypisywane do rekordów przed pominięciem pustych wierszy.

Migracja IndexedDB v3 usuwa transkrypcje, metadane przetwarzania i ewentualne audio pominiętych prób. Zapis i odczyt dawnych kopii stosują tę samą zasadę. Walidacja kopii odrzuca zduplikowane próby, próby spoza ukończonej części sesji i oceny bez odpowiedzi. Nadal można przywrócić kopię po ręcznym usunięciu części historii.

Inicjalizacja modeli blokuje również próby pobrania przez Cache API poza jawną operacją pobierania. WebLLM sprawdza i usuwa pliki przez lokalny CacheStorage. Usuwanie cache jest zatwierdzane przed rozpoczęciem. Jeśli operacja zostanie przerwana, pliki usunięte przed przerwaniem pozostają usunięte. Wyjście z ustawień kończy pracę workera obsługującego cache Whisper.

Na Node.js 24.13.0 przeszły `npm run lint`, `npm run typecheck`, `npm run test` (18/18) oraz `npm run test:e2e -- --workers=1` (17/17 na produkcyjnym buildzie). Testy cache użyły rzeczywistych skryptów workerów z przechwyceniem pobrań i kontrolowanymi rekordami cache. Test powłoki PWA sprawdził ponowne otwarcie widoku offline pod ścieżką projektu. W tej rundzie nie uruchamiano rzeczywistej inferencji, ponownego startu z wagami offline ani testów Androida i jakości modeli.

## Bank Białystok na GitHub Pages

Po zgodzie właściciela zestaw 100 pytań dołączono w oryginalnym brzmieniu jako `public/examples/bialystok.pl.csv`. Migracja IndexedDB v4 zapisuje stan inicjalizacji jednorazowego importu startowego. Istniejące banki mogą dołączyć zestaw z podglądem konfliktów, a po resecie lub przywróceniu kopii import pozostaje dostępny z Banku pytań. Odpowiedzi wzorcowe pokazują datę stanu i źródło zgodnie z dostarczonym materiałem.

Pierwsze wdrożenie potwierdziło działanie publicznego adresu i ponowne otwarcie historii offline. Pierwsze CI ujawniło wyścig w teście wznawiania szkicu. Selekcja kategorii w teście czeka teraz na widok konfiguracji sesji.

Lokalnie przeszły ESLint, TypeScript, Vitest 19/19 i Playwright 18/18 wraz z buildem produkcyjnym. Test przeglądarkowy potwierdził dostępność 100 pytań na czystym profilu oraz ponowny import po resecie bez połączenia z siecią.
