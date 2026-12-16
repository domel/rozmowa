import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
import runtimeUrl from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url'
import runtimeModule from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url'
import { profiles, type Profile } from './profiles'
import { gateNetwork } from './worker-network'

const allow = gateNetwork()
env.allowLocalModels = false
env.useBrowserCache = true
let engine: AutomaticSpeechRecognitionPipeline | undefined
const runtimeCache = 'interview-ort-transformers-3.8.1'

self.onmessage = async ({ data }: MessageEvent<{ id: number; action: 'prepare'|'transcribe'|'clear'|'status'; profile: Profile; download?: boolean; pcm?: Float32Array }>) => {
  const { id, action, profile, download, pcm } = data
  const p = profiles[profile]
  const send = (type: string, value: unknown) => self.postMessage({ id, type, value })
  try {
    if (action === 'clear') {
      const cache = await caches.open('transformers-cache')
      for (const key of await cache.keys()) {
        if (key.url.startsWith(`https://huggingface.co/${p.stt}/resolve/`)) await cache.delete(key)
      }
      const remaining = await cache.keys()
      if (!remaining.some(key => Object.values(profiles).some(profile => key.url.startsWith(`https://huggingface.co/${profile.stt}/resolve/`)))) {
        await caches.delete(runtimeCache)
      }
      send('result', null)
      return
    }
    if (action === 'status') {
      const cache = await caches.open('transformers-cache')
      const prefix = `https://huggingface.co/${p.stt}/resolve/${p.sttRevision}/`
      const required = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json',
        'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']
      const files = new Set((await cache.keys()).map(key => key.url))
      const runtime = await (await caches.open(runtimeCache)).match(new URL(runtimeUrl, location.href))
      send('result', !!runtime && required.every(file => files.has(prefix + file)))
      return
    }
    if (action === 'prepare') {
      allow(!!download)
      const cache = await caches.open(runtimeCache)
      const wasm = new URL(runtimeUrl, location.href)
      const module = new URL(runtimeModule, location.href)
      // ORT imports the static module directly. Workbox precaches this small module.
      let binary = await cache.match(wasm)
      if (!binary && download) {
        const response = await fetch(wasm)
        if (!response.ok) throw new Error('DOWNLOAD_FAILED')
        await cache.put(wasm, response.clone())
        binary = response
      }
      if (!binary) throw new Error('MODEL_NOT_CACHED')
      if (!env.backends.onnx.wasm) throw new Error('UNSUPPORTED')
      env.backends.onnx.wasm.numThreads = 1
      env.backends.onnx.wasm.proxy = false
      env.backends.onnx.wasm.wasmBinary = await binary.arrayBuffer()
      env.backends.onnx.wasm.wasmPaths = { mjs: module.href }
      engine = await pipeline<'automatic-speech-recognition'>('automatic-speech-recognition', p.stt, {
        revision: p.sttRevision, dtype: 'q8', device: 'wasm',
        progress_callback: event => {
          if (event.status === 'progress') send('progress', { name: event.file.split('/').pop(), percent: event.progress })
        },
      })
      send('result', null)
    } else {
      if (!engine || !pcm?.length) throw new Error('EMPTY_TRANSCRIPT')
      const output = await engine(pcm, { language: 'polish', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 })
      const text = (Array.isArray(output) ? output.map(item => item.text).join(' ') : output.text).trim()
      if (!text) throw new Error('EMPTY_TRANSCRIPT')
      send('result', text)
    }
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    send('error', /MODEL_NOT_CACHED|DOWNLOAD_FAILED|UNSUPPORTED|EMPTY_TRANSCRIPT/.test(code)
      ? code.match(/MODEL_NOT_CACHED|DOWNLOAD_FAILED|UNSUPPORTED|EMPTY_TRANSCRIPT/)?.[0]
      : download ? 'DOWNLOAD_FAILED' : action === 'prepare' ? 'MODEL_NOT_CACHED' : 'INFERENCE_FAILED')
  } finally { allow(false) }
}
