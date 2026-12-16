# Macierz modeli

| Profil | WebLLM 0.2.83 | Transformers.js 3.8.1 |
|---|---|---|
| Zrównoważony | `Qwen3-4B-q4f16_1-MLC`, `a5c9fab855e3ccbdfed2e7e69683d75f30332161` | `onnx-community/whisper-small`, `36050c46d777d46dc4b5f43f6d90574fc38f8732` |
| Lekki | `Qwen3-1.7B-q4f16_1-MLC`, `80b3abcec6c3b3f5355dc0cc99cc4fb578f192bc` | `onnx-community/whisper-base`, `27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c` |

Identyfikatory Qwen3 pochodzą z `prebuiltAppConfig.model_list`. Ścieżki WASM z rejestru używają katalogu `v0_2_83/base`. Oba pliki zweryfikowano żądaniami HEAD pod przypiętym commitem `af907d8829718ce89cfdf6127aceb4d1f1a84f7a` repozytorium binary-mlc-llm-libs. Rejestr sugeruje ~3432 MB i ~2037 MB VRAM. To szacunki biblioteki. WebLLM konfiguruje 4096 tokenów kontekstu i 1200 tokenów wyjścia, JSON Schema i wyłączone thinking. Używa `CreateWebWorkerMLCEngine`, `WebWorkerMLCEngineHandler`, `hasModelInCache` i `deleteModelAllInfoInCache`. Wyniki podlegają walidacji Zod po stronie aplikacji, łącznie z identyfikatorami, cytatami i ostrożnym odrzucaniem jawnej negacji. Semantyczna trafność kontekstu nadal zależy od modelu.

Whisper używa wielojęzycznych plików ONNX q8. Oba repozytoria zawierają warianty enkodera oraz `decoder_model_merged_quantized.onnx`. Parametry to `language: polish`, `task: transcribe`, 30 s i overlap 5 s. Wybrano jednowątkowy WASM jako jedyny aktualnie podłączony backend Whisper po to, aby działał na Pages bez COOP/COEP i zostawiał GPU dla LLM. Ścieżka WebGPU dla Whisper pozostaje do sprawdzenia i implementacji. ORT używa statycznego modułu .mjs z przypiętego pakietu i osobno cache'owanego pliku WASM 21,6 MB. Wagi są pobierane wyłącznie po akcji użytkownika. Transformers.js utrzymuje CacheStorage `transformers-cache`, a aplikacja zarządza osobnym cache binarium ORT.

WebLLM 0.2.83 używa Cache API z obszarami `webllm/model`, `webllm/config` i `webllm/wasm`. Przycisk sprawdzania plików odczytuje z cache konfigurację i spis wag oraz sprawdza tokenizer, pliki wag i WASM. Dopiero inicjalizacja z cache potwierdza, czy pliki działają na urządzeniu. Usuwanie obejmuje pliki bieżącego profilu w tych obszarach. W workerach pobrania przez `fetch()`, `Cache.add()` i `Cache.addAll()` wymagają jawnego uruchomienia pobierania.

Źródła i warunki modeli: [Qwen3 4B](https://huggingface.co/mlc-ai/Qwen3-4B-q4f16_1-MLC), [Qwen3 1.7B](https://huggingface.co/mlc-ai/Qwen3-1.7B-q4f16_1-MLC), [Whisper Small](https://huggingface.co/onnx-community/whisper-small), [Whisper Base](https://huggingface.co/onnx-community/whisper-base). Build nie redystrybuuje wag.

Wyniki sprzętowe są w [raporcie](manual-test-report.md). Brak danych o VRAM urządzenia, wydajności Androida i działaniu Qwen3.
