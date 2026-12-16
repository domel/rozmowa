# Asystent rozmowy kwalifikacyjnej

Polskojęzyczny trening rozmowy w przeglądarce. Obsługuje bank pytań, trening tekstowy i głosowy, lokalną transkrypcję i eksperymentalną ocenę AI, samoocenę, powtórki oraz historię. Dane treningu są przechowywane w IndexedDB na urządzeniu.

## Uruchomienie

Użyj Node.js 24 LTS (sprawdzona wersja w `.nvmrc`). Aplikacja używa npm i przypiętego lockfile. Skrypty instalacyjne zależności są wyłączone w `.npmrc`, ponieważ aplikacja korzysta z wariantów przeglądarkowych.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

Otwórz adres podany przez Vite, domyślnie z końcówką `/asystent-rozmowy-kwalifikacyjnej/`. Do sprawdzenia PWA użyj produkcyjnego buildu i `preview`. W trybie development service worker jest wyłączony. Dla domeny głównej zbuduj poleceniem `APP_BASE=/ npm run build`.

```sh
npm run lint
npm run typecheck
npm run test
npx playwright install chromium
npm run test:e2e
```

GitHub Pages wymaga wybrania GitHub Actions w ustawieniach Pages repozytorium. Workflow „Publikacja GitHub Pages” uruchamia się ręcznie i publikuje `dist` pod ścieżką zwróconą przez Pages. Dla tego repozytorium jest to `/rozmowa/`. CI nie pobiera modeli.

## Bank pytań

Przy pierwszym uruchomieniu pusty bank otrzymuje zestaw **Białystok** z 100 polskimi pytaniami. Zawiera odpowiedzi wzorcowe, kryteria, kategorie oraz daty i źródła z przekazanego CSV. Przy istniejącym banku wybierz **Bank pytań → Wczytaj zestaw Białystok (100 pytań)** i zatwierdź import. Istniejące ID są domyślnie pomijane. Zestaw można też pobrać jako CSV. Import działa offline po zapisaniu powłoki PWA.

Własny CSV wczytasz lokalnie przez **Bank pytań → Plik lokalny**. Dostępny jest także zestaw dziesięciu neutralnych pytań przykładowych.

CSV musi być zapisany w UTF-8 z nagłówkiem. Wymagane kolumny to `question` i `reference_answer`. Opcjonalne kolumny obejmują `id`, `category`, `required_concepts`, `optional_concepts`, `critical_errors`, `difficulty`, `time_seconds`, `source`, `as_of` i `language`. Rozdziel listy znakiem `|`. Trudność przyjmuje `easy`, `medium`, `hard`. Język to `pl`, a data stanu na dzień ma format `YYYY-MM-DD`. Czas odpowiedzi to 15–180 s. Limit importu to 5 MiB i 5000 rekordów. Podgląd pokazuje konflikty ID. Zastąpienie istniejącego pytania zwiększa rewizję i pozostawia historyczną migawkę.

```csv
id;question;reference_answer;category;difficulty;time_seconds
sql-01;Czym jest klucz obcy?;Ograniczenie wskazujące klucz docelowy.;Informatyka;medium;60
```

## Modele, prywatność i offline

Do ćwiczeń tekstowych z samooceną wystarcza przeglądarka z IndexedDB. Do nagrywania wymagany jest bezpieczny kontekst i zgoda na mikrofon. Odczyt pytania wymaga polskiego głosu systemowego zgłaszającego `localService === true`. Ocena AI wymaga WebGPU z `shader-f16`, sprawnego sterownika i wystarczającej pamięci. Świeże Chromium lub Chrome na komputerze są pierwszym środowiskiem do weryfikacji. Wsparcie Androida i innych silników wymaga osobnego testu.

W **Modelach i ustawieniach** wybierz profil i dla potrzebnych modeli kliknij **Pobierz i uruchom**. Profil lekki wybiera mniejsze modele jawnie. Następnie zamknij wszystkie karty aplikacji, odłącz sieć i wróć do PWA. Wybierz **Uruchom bez pobierania** lub przejdź do treningu. W razie problemu włącz sieć i przygotuj właściwy model ponownie. Cache modeli można usunąć oddzielnie od danych treningu. Powłoka PWA i modele używają różnych mechanizmów cache. Przeglądarka może usunąć cache i dane przy braku miejsca.

W sesji żądania pobrania artefaktów modelu są blokowane. Nagrania są domyślnie tymczasowe. Eksport JSON zawiera odpowiedzi i oceny oraz pomija audio. Możesz go przywrócić po podglądzie i potwierdzeniu zastąpienia danych. Plik kopii jest prywatny. Przed usunięciem danych lub zmianą profilu przeglądarki wyeksportuj kopię.

- [Stan implementacji i pokrycie testów](docs/implementation-status.md)
- [Modele i zgodność](docs/model-matrix.md)
- [Weryfikacja sprzętowa](docs/manual-test-report.md)
- [Kalibracja jakości](docs/evaluation.md)

### Szkic i dowody oceny

Przejście do ustawień modeli zachowuje szkic bieżącej próby w pamięci otwartej karty. Po powrocie wybierz **Wznów sesję**. Przeładowanie karty zwalnia niezapisany szkic. Wynik może zostać ograniczony do 4/10 po sprawdzeniu i potwierdzeniu cytatów wskazanych jako dowody błędów krytycznych. Jeśli dowody budzą wątpliwość, można ponowić ocenę lub zapisać samoocenę.

Na ekranie treningu lista rozpoczętych sesji umożliwia wznowienie każdej z nich. Samoocenę wybiera się osobno dla każdej próby. Pełny tekst transkrypcji można zachować przez samoocenę, także gdy odpowiedź przekracza limit lokalnego modelu oceniającego.

Import i eksport kopii JSON mają wspólny limit 50 MiB. Przywracanie ustawienia zapisu przyszłych nagrań wymaga osobnego potwierdzenia. Odmowa pozostawia zapisywanie nagrań wyłączone i pozwala przywrócić pozostałe dane.
