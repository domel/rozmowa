# Raport weryfikacji sprzętowej

Środowisko: Linux x86_64, Node 24.13.0, Chromium z Playwright 160.0.8195.19, Google Chrome Stable 159.0.8154.107. Testy korzystały z oddzielnych, tymczasowych profili.

| Przypadek | Wynik |
|---|---|
| Chromium i Chrome Stable w zwykłym oknie, domyślne ustawienia | Nie wykryto dostępnego adaptera WebGPU. |
| Chromium i Chrome Stable w zwykłym oknie, diagnostycznie z flagami Vulkan i WebGPU | Adapter Intel Gen12LP zgłosił `shader-f16`. |
| Whisper Base z produkcyjnego buildu | Pobranie i uruchomienie ok. 9 s w pierwszej próbie. Po zamknięciu Chromium, rozłączeniu sieci i ponownym otwarciu tego samego profilu wykonano prawdziwą transkrypcję z pliku syntetycznego przez wirtualny mikrofon Chromium. Przepływ zakończył się edytowalną transkrypcją. Rozpoznanie terminów było słabe w tej próbce. |
| Whisper Small z produkcyjnego buildu | Pobranie i inicjalizacja ok. 56 s przy równoległym teście LLM. Transkrypcja i zimny restart tego profilu pozostają do sprawdzenia. |
| Qwen3 1.7B, Chromium Intel z flagami | Pobranie i uruchomienie ok. 137 s. Po zimnym starcie offline wczytano silnik z cache, lecz ocena przekroczyła 180 s limitu inferencji, około 214 s łącznie z inicjalizacją. Nie zapisano oceny AI. Tryb samooceny zweryfikowano automatycznie. |
| Qwen3 4B | Nie wykonano. |
| Mikrofon fizyczny i polski głos lokalny | Nie wykonano. Chromium w testowym profilu nie zgłosił polskiego głosu. |
| Android, Safari i Firefox | Nie wykonano. |
| Instalacja PWA na telefonie, aktualizacja między wydaniami, uśpienie, brak miejsca | Nie wykonano na urządzeniu. |
| Prywatny CSV w Chromium | Poprawny podgląd i import wszystkich 100 rekordów. Plik trzymany lokalnie, poza artefaktem build. |

Testy automatyczne Playwright obejmują produkcyjny service worker i powłokę offline, kontrolowany brak WebGPU i odmowę zgody na mikrofon. Te scenariusze nie zastępują czasu inferencji i pomiarów jakości.
