# Kalibracja jakości

Zestaw [calibration.pl.tsv](../tests/fixtures/calibration.pl.tsv) obejmuje 40 ręcznie opisanych syntetycznych wypowiedzi dla 10 pytań z [przykładowego banku](../public/examples/questions.pl.csv). ID łączy wypowiedź ze wzorcem i wymaganiami. Zestaw obejmuje wypowiedzi pełne, częściowe i błędne, parafrazy, negacje, treść poza tematem, instrukcję w odpowiedzi i wpis przypominający omyłkę STT. Oceny referencyjne pochodzą od jednego oceniającego i są orientacyjne. Rubryka to rubric-v1 z §8.

## Wyniki

| Próba | Status |
|---|---|
| Qwen3 4B i 1.7B, po trzy przebiegi | Nie wykonano serii kalibracyjnej. Pojedyncza próba Qwen3 1.7B w Chromium z flagami Vulkan/WebGPU na Intel Gen12LP przekroczyła limit 180 s. Qwen3 4B nie uruchamiano. |
| MAE, trafność ±1/±2, poprawność JSON, błędy limitu krytycznego, rozrzut i czas | Brak pomiarów. Oba profile oceny są eksperymentalne. |
| WER dla wielu mówców i terminologii | Nie wykonano. |
| Pojedyncza syntetyczna próba Whisper Base | Przepływ i transkrypcja po zimnym starcie offline wykonane. Wynik wymagał istotnej korekty słów i terminologii. |

Do raportu jakości należy uruchomić oba profile na identycznych odpowiedziach po trzy razy na wybranym podzbiorze. Raportować metryki także dla błędów inicjalizacji i odrzuconych wyników oddzielnie od błędu oceny. Dla STT potrzebny jest zestaw nagrań kilku polskich mówców, za zgodą, z ręcznym odniesieniem i podziałem na terminy oraz negacje.

Nowe oceny używają `rubric-v2` i `prompt-v2`. Wagi oraz punkty kryteriów pozostały zgodne z §8. Limit 4 wymaga pełnego zdania z transkrypcji i jawnego potwierdzenia wszystkich wskazanych dowodów. Historyczne wyniki zachowują wersję v1 oraz zasady naliczenia obowiązujące przy ich zapisie. Profil v2 nadal oczekuje na kalibrację sprzętową.
