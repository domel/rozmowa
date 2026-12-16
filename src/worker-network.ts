export function gateNetwork() {
  const request = globalThis.fetch.bind(globalThis)
  const add = Cache.prototype.add
  const addAll = Cache.prototype.addAll
  let allowed = false
  function authorize(input: RequestInfo | URL, init?: RequestInit) {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href)
    if (url.protocol === 'blob:' && url.origin === location.origin) return new Request(input, init)
    const staticHost = url.origin === location.origin || url.hostname === 'huggingface.co' ||
      (url.hostname === 'raw.githubusercontent.com' && url.pathname.startsWith('/mlc-ai/'))
    if (!allowed || !staticHost || url.search || (init?.method ?? (input instanceof Request ? input.method : 'GET')) !== 'GET' ||
        init?.body || (input instanceof Request && input.body)) throw new Error('MODEL_NOT_CACHED')
    return new Request(input, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' })
  }
  globalThis.fetch = async (input, init) => request(authorize(input, init))
  Cache.prototype.add = async function (input) {
    await add.call(this, authorize(input))
  }
  Cache.prototype.addAll = async function (inputs) {
    await addAll.call(this, Array.from(inputs, input => authorize(input)))
  }
  return (value: boolean) => { allowed = value }
}
