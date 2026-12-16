import { z } from 'zod'

const tensorManifest = z.object({ records: z.array(z.object({ dataPath: z.string().min(1) })).min(1) })
const chatConfig = z.object({ tokenizer_files: z.array(z.string()) })

// Cache API scopes used by WebLLM 0.2.83. Match locally without its download-on-miss helpers.
export async function inspectLlmCache(prefix: string, wasmUrl: string) {
  const [model, config, wasm] = await Promise.all(['webllm/model', 'webllm/config', 'webllm/wasm'].map(name => caches.open(name)))
  const [manifest, chat, runtime] = await Promise.all([
    model.match(new URL('tensor-cache.json', prefix)),
    config.match(new URL('mlc-chat-config.json', prefix)),
    wasm.match(wasmUrl),
  ])
  if (!manifest?.ok || !chat?.ok || !runtime?.ok) return false
  const [weights, tokenizer] = await Promise.all([
    manifest.json().then(data => tensorManifest.safeParse(data), () => null),
    chat.json().then(data => chatConfig.safeParse(data), () => null),
  ])
  if (!weights?.success || !tokenizer?.success) return false
  const files = tokenizer.data.tokenizer_files
  const tokenizerFile = files.includes('tokenizer.json') ? 'tokenizer.json' : files.includes('tokenizer.model') ? 'tokenizer.model' : ''
  if (!tokenizerFile) return false
  const urls = new Set((await model.keys()).map(key => key.url))
  return [tokenizerFile, ...weights.data.records.map(record => record.dataPath)].every(file => {
    try { return urls.has(new URL(file, prefix).href) }
    catch { return false }
  })
}

export async function clearLlmCache(prefix: string, wasmUrl: string, signal: AbortSignal) {
  const scopes = [
    { name: 'webllm/model', includes: (url: string) => url.startsWith(prefix) },
    { name: 'webllm/config', includes: (url: string) => url === new URL('mlc-chat-config.json', prefix).href },
    { name: 'webllm/wasm', includes: (url: string) => url === wasmUrl },
  ]
  for (const { name, includes } of scopes) {
    const cache = await caches.open(name)
    for (const key of await cache.keys()) {
      signal.throwIfAborted()
      if (includes(key.url)) await cache.delete(key)
    }
  }
}
