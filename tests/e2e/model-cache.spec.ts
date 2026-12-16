import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { expect, test } from '@playwright/test'
import { profiles } from '../../src/profiles'

test.use({ serviceWorkers: 'block' })

const balanced = profiles.balanced
const modelUrl = `https://huggingface.co/mlc-ai/${balanced.llm}/resolve/${balanced.llmRevision}/`
const wasmUrl = 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/af907d8829718ce89cfdf6127aceb4d1f1a84f7a/web-llm-models/v0_2_83/base/Qwen3-4B-q4f16_1_cs1k-webgpu.wasm'

test('sprawdzanie i czyszczenie WebLLM nie pobiera brakujących plików', async ({ page, context }) => {
  test.setTimeout(60000)
  const unexpected: string[] = []
  await context.route('https://**', route => {
    unexpected.push(route.request().url())
    return route.abort()
  })
  const nativeCalls: string[] = []
  page.on('console', message => {
    if (message.text().startsWith('native-cache-add:')) nativeCalls.push(message.text())
  })
  await page.addInitScript(() => {
    window.confirm = () => true
    Object.defineProperty(navigator, 'gpu', {
      value: { requestAdapter: async () => ({ features: new Set(['shader-f16']) }) },
    })
  })
  await page.route('**/llm.worker-*.js', async route => {
    const worker = await readFile(join('dist/assets', basename(new URL(route.request().url()).pathname)), 'utf8')
    const probe = `
      Cache.prototype.add = async request => { console.warn('native-cache-add:' + request.url); throw new Error('test'); };
      Cache.prototype.addAll = async () => { console.warn('native-cache-add:batch'); throw new Error('test'); };
    `
    await route.fulfill({ contentType: 'text/javascript', body: probe + worker })
  })
  await page.goto('./#modele')
  const card = page.locator('article').filter({ hasText: balanced.llm })
  await card.getByRole('button', { name: 'Uruchom bez pobierania' }).click()
  await expect(card.getByRole('status')).toContainText('Nie udało się uruchomić modelu z cache', { timeout: 20000 })
  expect(nativeCalls).toEqual([])

  await page.evaluate(async ({ modelUrl, wasmUrl }) => {
    const model = await caches.open('webllm/model')
    const config = await caches.open('webllm/config')
    const wasm = await caches.open('webllm/wasm')
    await config.put(modelUrl + 'mlc-chat-config.json', new Response(JSON.stringify({ tokenizer_files: ['tokenizer.json'] })))
    await model.put(modelUrl + 'tensor-cache.json', new Response(JSON.stringify({ records: [{ dataPath: 'params.bin' }] })))
    await model.put(modelUrl + 'params.bin', new Response('weights'))
    await model.put('https://huggingface.co/inny/model/tokenizer.json', new Response('inny model'))
    await wasm.put(wasmUrl, new Response('runtime'))
  }, { modelUrl, wasmUrl })
  const status = card.getByRole('button', { name: 'Sprawdź pliki' })
  await status.click()
  await expect(card.getByRole('status')).toContainText('Brakuje wymaganych plików')
  await page.evaluate(async prefix => {
    await (await caches.open('webllm/model')).put(prefix + 'tokenizer.json', new Response('tokenizer'))
  }, modelUrl)
  await status.click()
  await expect(card.getByRole('status')).toContainText('Wykryto pliki w cache')
  const clear = card.getByRole('button', { name: 'Usuń cache' })
  await clear.click()
  await expect(card.getByRole('status')).toContainText('Usunięto pliki modelu')
  const remaining = await page.evaluate(async () => Promise.all(['model', 'config', 'wasm'].map(async scope =>
    (await (await caches.open('webllm/' + scope)).keys()).map(key => key.url))))
  expect(remaining).toEqual([['https://huggingface.co/inny/model/tokenizer.json'], [], []])
  await clear.click()
  await expect(card.getByRole('status')).toContainText('Usunięto pliki modelu')
  expect(unexpected).toEqual([])

  await card.getByRole('button', { name: 'Pobierz i uruchom' }).click()
  await expect(card.getByRole('status')).toContainText('Nie udało się przygotować modelu', { timeout: 20000 })
  expect(nativeCalls).toEqual(['native-cache-add:' + modelUrl + 'mlc-chat-config.json'])
})

test('przerwanie obsługi cache po wyjściu z ustawień kończy pracę workera Whisper', async ({ page }) => {
  await page.addInitScript(() => { window.confirm = () => true })
  await page.route('**/stt.worker-*.js', async route => {
    const worker = await readFile(join('dist/assets', basename(new URL(route.request().url()).pathname)), 'utf8')
    const probe = `
      const originalDelete = Cache.prototype.delete;
      Cache.prototype.delete = async function (...args) {
        console.warn('test-whisper-delete');
        await new Promise(resolve => setTimeout(resolve, 1200));
        return originalDelete.apply(this, args);
      };
    `
    await route.fulfill({ contentType: 'text/javascript', body: probe + worker })
  })
  await page.goto('./#modele')
  const url = `https://huggingface.co/${balanced.stt}/resolve/${balanced.sttRevision}/config.json`
  await page.evaluate(async url => { await (await caches.open('transformers-cache')).put(url, new Response('{}')) }, url)
  const card = page.locator('article').filter({ hasText: balanced.stt })
  const started = page.waitForEvent('console', msg => msg.text() === 'test-whisper-delete')
  await card.getByRole('button', { name: 'Usuń cache' }).click()
  await started
  await expect(card.getByRole('status')).toContainText('Usuwanie plików')
  await expect(card.getByRole('button', { name: 'Anuluj', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'Start', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Przećwicz rozmowę kwalifikacyjną.' })).toBeVisible()
  // Wait beyond the intercepted delete so this also detects late cache mutations.
  await page.waitForTimeout(1400)
  const remains = await page.evaluate(async url => !!await (await caches.open('transformers-cache')).match(url), url)
  expect(remains).toBe(true)
})
