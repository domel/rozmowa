import { assessmentInputLimit, modelJsonSchema, promptData, scoreAssessment, SYSTEM_PROMPT, validateAssessment, type Evaluation, type Question } from './domain'
import { profiles, type ModelKind, type Profile } from './profiles'
import type { AppConfig, WebWorkerMLCEngine } from '@mlc-ai/web-llm'
import { clearLlmCache, inspectLlmCache } from './llm-cache'

export const messages = {
  UNSUPPORTED: 'Brak wymaganych funkcji przeglądarki. Użyj trybu tekstowego lub samooceny.',
  MODEL_NOT_CACHED: 'Nie udało się uruchomić modelu z cache. Otwórz ustawienia i przygotuj model ponownie.',
  DOWNLOAD_FAILED: 'Nie udało się przygotować modelu. Sprawdź połączenie, wolne miejsce i zgodność urządzenia.',
  QUOTA_EXCEEDED: 'Brakuje miejsca. Zwolnij miejsce lub zapisz kopię danych.',
  GPU_OUT_OF_MEMORY: 'Brakuje pamięci GPU. Zwolnij zasoby lub wybierz profil lekki.',
  DEVICE_LOST: 'Utracono dostęp do GPU. Możesz ponowić próbę lub zapisać samoocenę.',
  EMPTY_TRANSCRIPT: 'Brak tekstu transkrypcji. Wpisz odpowiedź lub ponów nagranie.',
  CONTEXT_LIMIT: 'Odpowiedź i kryteria przekraczają pojemność modelu. Skróć tekst przed oceną.',
  INVALID_MODEL_OUTPUT: 'Model zwrócił niepoprawne uzasadnienie. Możesz zapisać samoocenę.',
  CANCELLED: 'Operacja anulowana.',
  INFERENCE_FAILED: 'Przetwarzanie lokalne nie powiodło się. Spróbuj ponownie lub przejdź do samooceny.',
  TIMEOUT: 'Przekroczono czas przetwarzania. Możesz spróbować ponownie.',
  STORAGE_FAILED: 'Nie udało się zapisać danych lokalnie. Sprawdź miejsce i ponów próbę.',
  PERMISSION_DENIED: 'Brak zgody na mikrofon. Użyj trybu tekstowego lub zmień uprawnienia.',
  RECORDING_OVERRUN: 'Nagrywanie przekroczyło limit czasu. Rozpocznij nową próbę.',
  AUDIO_DECODE_FAILED: 'Nie udało się odczytać nagrania. Możesz je odsłuchać i wpisać odpowiedź.',
}
type Code = keyof typeof messages
export class AppError extends Error {
  constructor(readonly code: Code) { super(messages[code]) }
}

export function modelError(error: unknown, fallback: Code) {
  if (error instanceof AppError) return error
  const reason = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (/out of memory|GPUOutOfMemory/i.test(reason)) return new AppError('GPU_OUT_OF_MEMORY')
  if (/device.{0,12}lost/i.test(reason)) return new AppError('DEVICE_LOST')
  if (/context window|maximum context/i.test(reason)) return new AppError('CONTEXT_LIMIT')
  if (/MODEL_NOT_CACHED/.test(reason)) return new AppError('MODEL_NOT_CACHED')
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return new AppError('QUOTA_EXCEEDED')
  return new AppError(fallback)
}

type GpuNavigator = Navigator & { gpu?: { requestAdapter(): Promise<{ features: { has(name: string): boolean } } | null> } }
export async function gpuReady() {
  if (!isSecureContext || !('Worker' in globalThis)) return false
  try { return (await (navigator as GpuNavigator).gpu?.requestAdapter())?.features.has('shader-f16') ?? false }
  catch { return false }
}
async function llmConfig(profile: Profile) {
  const webllm = await import('@mlc-ai/web-llm')
  const p = profiles[profile]
  const record = webllm.prebuiltAppConfig.model_list.find(item => item.model_id === p.llm)
  if (!record) throw new AppError('UNSUPPORTED')
  const artifact = {
    ...record, model: `https://huggingface.co/mlc-ai/${p.llm}/resolve/${p.llmRevision}/`,
    model_lib: record.model_lib.replace('/main/', '/af907d8829718ce89cfdf6127aceb4d1f1a84f7a/'),
  }
  const config: AppConfig = { cacheBackend: 'cache', model_list: [artifact] }
  return { webllm, config, p, artifact }
}

interface WorkerResult { id: number; type: string; value: unknown }
let sequence = 0

export interface Completion { content: string | null; finish: string | null }
export type Complete = (system: string, data: string) => Promise<Completion>

export async function assess(complete: Complete, q: Question, transcript: string, profile: Profile): Promise<Evaluation> {
  if (!transcript.trim()) throw new AppError('EMPTY_TRANSCRIPT')
  const data = promptData(q, transcript)
  if (data.length > assessmentInputLimit) throw new AppError('CONTEXT_LIMIT')
  let correction = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await complete(SYSTEM_PROMPT + correction, data)
    try {
      if (result.finish !== 'stop' || !result.content) throw new Error('Zwróć kompletny obiekt bez dodatkowego tekstu.')
      const assessment = validateAssessment(JSON.parse(result.content), q, transcript)
      return { ...scoreAssessment(assessment), assessment, criticalEvidenceConfirmed: false, modelId: profiles[profile].llm, modelRevision: profiles[profile].llmRevision,
        promptVersion: 'prompt-v2', rubricVersion: 'rubric-v2', evaluatedAt: new Date().toISOString() }
    } catch {
      correction = ' Poprzedni wynik był niepełny lub naruszał schemat, identyfikatory albo wymagania dla dosłownych cytatów. Sprawdź wszystkie pola i dowody.'
    }
  }
  throw new AppError('INVALID_MODEL_OUTPUT')
}

class ModelManager {
  private worker?: Worker
  private llm?: WebWorkerMLCEngine
  private loaded?: { kind: ModelKind; profile: Profile }
  private busy = false

  dispose() {
    this.worker?.terminate()
    this.worker = undefined
    this.llm = undefined
    this.loaded = undefined
  }

  private async exclusive<T>(signal: AbortSignal, task: (timer: (seconds: number) => void, job: AbortSignal) => Promise<T>) {
    if (this.busy) throw new AppError('INFERENCE_FAILED')
    if (signal.aborted) throw new AppError('CANCELLED')
    this.busy = true
    const job = new AbortController()
    let cancel = () => {}
    let timer: ReturnType<typeof setTimeout> | undefined
    let rejectOperation: (reason: AppError) => void = () => {}
    const interrupted = new Promise<never>((_, reject) => {
      rejectOperation = reject
      cancel = () => { reject(new AppError('CANCELLED')); job.abort() }
      signal.addEventListener('abort', cancel, { once: true })
    })
    const startTimer = (seconds: number) => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        rejectOperation(new AppError('TIMEOUT'))
        job.abort()
      }, seconds * 1000)
    }
    try { return await Promise.race([task(startTimer, job.signal), interrupted]) }
    catch (error) { this.dispose(); throw error }
    finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); this.busy = false }
  }

  private async stt(worker: Worker, signal: AbortSignal, profile: Profile, action: string, progress: (text: string) => void, pcm?: Float32Array, download = false) {
    const id = ++sequence
    let abort = () => {}
    try {
      return await new Promise<unknown>((resolve, reject) => {
        abort = () => reject(new AppError('CANCELLED'))
        if (signal.aborted) { abort(); return }
        signal.addEventListener('abort', abort, { once: true })
        worker.onerror = worker.onmessageerror = () => reject(new AppError('INFERENCE_FAILED'))
        worker.onmessage = ({ data }: MessageEvent<WorkerResult>) => {
          if (data.id !== id || signal.aborted) return
          if (data.type === 'result') resolve(data.value)
          if (data.type === 'error') reject(new AppError(typeof data.value === 'string' && Object.hasOwn(messages, data.value) ? data.value as Code : 'INFERENCE_FAILED'))
          if (data.type === 'progress') {
            const value = data.value as { name?: string; percent: number }
            progress(`${value.name ?? 'Plik modelu'} · ${Math.round(value.percent)}%`)
          }
        }
        worker.postMessage({ id, profile, action, pcm, download }, pcm?.buffer instanceof ArrayBuffer ? [pcm.buffer] : [])
      })
    } finally {
      signal.removeEventListener('abort', abort)
      worker.onmessage = worker.onerror = worker.onmessageerror = null
    }
  }

  private async load(kind: ModelKind, profile: Profile, download: boolean, signal: AbortSignal, progress: (text: string) => void) {
    if (this.loaded?.kind === kind && this.loaded.profile === profile && !download) return
    this.dispose()
    if (signal.aborted) throw new AppError('CANCELLED')
    if (kind === 'llm') {
      if (!await gpuReady()) throw new AppError('UNSUPPORTED')
      const { webllm, config, p } = await llmConfig(profile)
      if (signal.aborted) throw new AppError('CANCELLED')
      const worker = new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module' })
      this.worker = worker
      worker.postMessage({ kind: 'network-permission', allowed: download })
      const failed = new Promise<never>((_, reject) => {
        worker.addEventListener('error', () => reject(new AppError('INFERENCE_FAILED')), { once: true })
        worker.addEventListener('messageerror', () => reject(new AppError('INFERENCE_FAILED')), { once: true })
      })
      try {
        const engine = await Promise.race([failed, webllm.CreateWebWorkerMLCEngine(worker, p.llm, {
          appConfig: config, logLevel: 'ERROR', initProgressCallback: update => {
            if (this.worker !== worker) return
            const stage = update.text.startsWith('Fetching param cache') ? 'Pobieranie wag'
              : update.text.startsWith('Loading model from cache') ? 'Odczyt wag z cache' : 'Inicjalizacja silnika'
            progress(Number.isFinite(update.progress) ? `${stage} · ${Math.round(update.progress * 100)}%` : `${stage}…`)
          },
        })])
        if (signal.aborted || this.worker !== worker) throw new AppError('CANCELLED')
        this.llm = engine
      } finally { worker.postMessage({ kind: 'network-permission', allowed: false }) }
    } else {
      const worker = new Worker(new URL('./stt.worker.ts', import.meta.url), { type: 'module' })
      this.worker = worker
      await this.stt(worker, signal, profile, 'prepare', progress, undefined, download)
    }
    if (signal.aborted) throw new AppError('CANCELLED')
    this.loaded = { kind, profile }
  }

  prepare(kind: ModelKind, profile: Profile, download: boolean, signal: AbortSignal, progress: (text: string) => void) {
    return this.exclusive(signal, async (timer, job) => {
      timer(download ? 1800 : 240)
      try { await this.load(kind, profile, download, job, progress) }
      catch (error) { throw modelError(error, download ? 'DOWNLOAD_FAILED' : 'MODEL_NOT_CACHED') }
    })
  }

  transcribe(profile: Profile, pcm: Float32Array, signal: AbortSignal, seconds: number, progress: (text: string) => void) {
    return this.exclusive(signal, async (timer, job) => {
      timer(240)
      await this.load('stt', profile, false, job, progress)
      if (job.aborted) throw new AppError('CANCELLED')
      const worker = this.worker
      if (!worker) throw new AppError('CANCELLED')
      timer(seconds)
      const text = await this.stt(worker, job, profile, 'transcribe', progress, pcm)
      if (typeof text !== 'string' || !text.trim()) throw new AppError('EMPTY_TRANSCRIPT')
      this.dispose()
      return { text, modelId: profiles[profile].stt, revision: profiles[profile].sttRevision }
    })
  }

  evaluate(profile: Profile, q: Question, transcript: string, signal: AbortSignal, seconds: number, progress: (text: string) => void) {
    return this.exclusive(signal, async (timer, job) => {
      try {
        timer(240)
        await this.load('llm', profile, false, job, progress)
        if (job.aborted) throw new AppError('CANCELLED')
        const engine = this.llm
        if (!engine) throw new AppError('CANCELLED')
        timer(seconds)
        return await assess(async (system, data) => {
          const response = await engine.chat.completions.create({
            messages: [{ role: 'system', content: system }, { role: 'user', content: data }],
            response_format: { type: 'json_object', schema: modelJsonSchema },
            extra_body: { enable_thinking: false }, temperature: 0.1, max_tokens: 1200, stream: false,
          })
          const choice = response.choices[0]
          return { content: choice?.message.content ?? null, finish: choice?.finish_reason ?? null }
        }, q, transcript, profile)
      } catch (error) { throw modelError(error, this.loaded ? 'INFERENCE_FAILED' : 'MODEL_NOT_CACHED') }
    })
  }

  cacheAction(kind: ModelKind, profile: Profile, clear: boolean, signal: AbortSignal) {
    return this.exclusive(signal, async (timer, job) => {
      timer(60)
      if (clear) this.dispose()
      if (kind === 'llm') {
        const { artifact } = await llmConfig(profile)
        if (job.aborted) throw new AppError('CANCELLED')
        if (clear) return clearLlmCache(artifact.model, artifact.model_lib, job)
        return inspectLlmCache(artifact.model, artifact.model_lib)
      }
      const worker = new Worker(new URL('./stt.worker.ts', import.meta.url), { type: 'module' })
      try { return await this.stt(worker, job, profile, clear ? 'clear' : 'status', () => {}) }
      finally { worker.terminate() }
    })
  }
}

export const models = new ModelManager()
