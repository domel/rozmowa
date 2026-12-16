import { AppError } from './models'

export const localVoices = () => window.speechSynthesis?.getVoices().filter(v => v.localService === true && /^pl(?:-|$)/i.test(v.lang)) ?? []

export function speak(text: string, uri: string, signal: AbortSignal) {
  const voice = localVoices().find(v => v.voiceURI === uri) ?? localVoices()[0]
  if (!voice || !window.speechSynthesis) return Promise.reject(new AppError('UNSUPPORTED'))
  return new Promise<void>((resolve, reject) => {
    const speech = new SpeechSynthesisUtterance(text)
    speech.voice = voice
    speech.lang = voice.lang
    const cleanup = () => {
      clearTimeout(timer)
      speech.onend = null
      speech.onerror = null
      signal.removeEventListener('abort', abort)
    }
    const abort = () => { cleanup(); speechSynthesis.cancel(); reject(new AppError('CANCELLED')) }
    const timer = setTimeout(abort, 45000)
    speech.onend = () => { cleanup(); resolve() }
    speech.onerror = () => { cleanup(); reject(new AppError('UNSUPPORTED')) }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else speechSynthesis.speak(speech)
  })
}

export async function record(signal: AbortSignal, seconds: number, started: (deadline: number) => void) {
  if (!isSecureContext || !navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) throw new AppError('UNSUPPORTED')
  let stream: MediaStream
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) }
  catch (error) {
    throw new AppError(error instanceof DOMException && error.name === 'NotAllowedError' ? 'PERMISSION_DENIED' : 'UNSUPPORTED')
  }
  const release = () => stream.getTracks().forEach(track => track.stop())
  if (signal.aborted || document.hidden) { release(); throw new AppError('CANCELLED') }
  try {
    const type = ['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(m => MediaRecorder.isTypeSupported(m))
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    const begin = performance.now()
    const deadline = begin + seconds * 1000
    const chunks: Blob[] = []
    let cancelled = false
    let stoppedAt: number | undefined
    const schedulingToleranceMs = 250
    let stop: () => void = () => {}
    const result = new Promise<{ blob: Blob; durationMs: number }>((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        document.removeEventListener('visibilitychange', hidden)
        stream.getTracks().forEach(track => track.removeEventListener('ended', abort))
        release()
      }
      stop = () => {
        if (recorder.state !== 'inactive') {
          stoppedAt ??= performance.now()
          recorder.stop()
        }
        release()
      }
      const abort = () => { cancelled = true; stop() }
      const hidden = () => { if (document.hidden) abort() }
      const timer = setTimeout(stop, Math.max(0, deadline - performance.now()))
      signal.addEventListener('abort', abort, { once: true })
      document.addEventListener('visibilitychange', hidden)
      stream.getTracks().forEach(track => track.addEventListener('ended', abort))
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = () => { finish(); reject(new AppError('AUDIO_DECODE_FAILED')) }
      recorder.onstop = () => {
        finish()
        const blob = new Blob(chunks, { type: recorder.mimeType })
        if (cancelled) reject(new AppError('CANCELLED'))
        else if ((stoppedAt ?? performance.now()) > deadline + schedulingToleranceMs) reject(new AppError('RECORDING_OVERRUN'))
        else if (!blob.size) reject(new AppError('EMPTY_TRANSCRIPT'))
        else resolve({ blob, durationMs: (stoppedAt ?? performance.now()) - begin })
      }
      try { recorder.start(); started(deadline) }
      catch { finish(); reject(new AppError('AUDIO_DECODE_FAILED')) }
    })
    return { stop, result }
  } catch (error) { release(); throw error }
}

export function mixMono(channels: Float32Array[]) {
  const length = channels[0]?.length ?? 0
  if (!length || channels.some(c => c.length !== length)) throw new AppError('AUDIO_DECODE_FAILED')
  const mono = new Float32Array(length)
  for (const channel of channels) {
    for (let i = 0; i < length; i++) {
      if (!Number.isFinite(channel[i])) throw new AppError('AUDIO_DECODE_FAILED')
      mono[i] += channel[i] / channels.length
    }
  }
  return mono
}

export async function decodeAudio(blob: Blob, signal: AbortSignal) {
  const audio = new AudioContext()
  try {
    const decoded = await audio.decodeAudioData(await blob.arrayBuffer())
    if (signal.aborted) throw new AppError('CANCELLED')
    if (decoded.duration > 185) throw new AppError('AUDIO_DECODE_FAILED')
    const mono = mixMono(Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i)))
    const context = new OfflineAudioContext(1, Math.max(1, Math.round(decoded.duration * 16000)), 16000)
    const buffer = context.createBuffer(1, mono.length, decoded.sampleRate)
    buffer.copyToChannel(mono, 0)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    source.start()
    const pcm = (await context.startRendering()).getChannelData(0)
    if (signal.aborted) throw new AppError('CANCELLED')
    if (!pcm.some(value => Math.abs(value) > 0.0001)) throw new AppError('EMPTY_TRANSCRIPT')
    return pcm
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('AUDIO_DECODE_FAILED')
  } finally { await audio.close() }
}
