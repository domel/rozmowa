import { chromium, expect, test, type Dialog, type Page } from '@playwright/test'

async function importSample(page: Page) {
  await page.getByRole('link', { name: 'Bank pytań', exact: true }).click()
  await page.getByRole('button', { name: 'Wczytaj zestaw przykładowy' }).click()
  await page.getByRole('button', { name: 'Importuj poprawne pytania' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Dodano: 10' })).toBeVisible()
}

test('T07/T08/T09/T10/T12: trening bez GPU, reload, samoocena i eksport bez wysyłania treści', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))
  const requests: { url: string; method: string; body: string | null }[] = []
  page.context().on('request', r => requests.push({ url: r.url(), method:r.method(), body:r.postData() }))
  await page.goto('./#start')
  await importSample(page)
  await page.getByRole('link', { name:'Trening', exact:true }).click()
  await expect(page.getByText('Brak zgodnego WebGPU', { exact:false })).toBeVisible()
  await page.getByLabel('Czas przygotowania').fill('0')
  await page.getByLabel('Liczba pytań').fill('1')
  await page.getByRole('button', { name:'Rozpocznij trening' }).click()
  await expect(page.getByRole('button', { name:'Przejdź do odpowiedzi' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name:'Wznów sesję' }).click()
  await page.getByRole('button', { name:'Przejdź do odpowiedzi' }).click()
  await page.getByRole('button', { name:'Wpisz odpowiedź' }).click()
  await expect(page.getByRole('button', { name:'Potwierdź i oceń lokalnie' })).toBeDisabled()
  await page.getByLabel('Twoja odpowiedź').fill('prywatny-syntetyczny-tekst')
  await page.getByRole('button', { name:'Potwierdź i oceń lokalnie' }).click()
  await expect(page.getByText('Brak wymaganych funkcji przeglądarki', { exact:false })).toBeVisible()
  await page.getByLabel('Samoocena (1–10)').fill('7')
  await page.getByRole('button', { name:'Zapisz samoocenę' }).click()
  await expect(page.getByText('/ 10 · Samoocena')).toBeVisible()
  await page.getByRole('link', { name:'Historia', exact:true }).click()
  await page.reload()
  await expect(page.getByText('Samoocena 7/10', { exact:false })).toBeVisible()
  await page.getByRole('link', { name:'Modele i ustawienia' }).click()
  const file = page.waitForEvent('download')
  await page.getByRole('button', { name:'Eksportuj kopię JSON' }).click()
  expect((await file).suggestedFilename()).toBe('asystent-kopia.json')
  expect(requests.every(r => new URL(r.url).hostname === '127.0.0.1' && r.method === 'GET' && !r.body && !r.url.includes('prywatny'))).toBe(true)
})

test('T06/T09: odmowa zgody zachowuje ręczną odpowiedź', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')),
    })
  })
  await page.goto('./#bank')
  await importSample(page)
  await page.getByRole('link', { name:'Trening', exact:true }).click()
  await page.getByLabel('Tryb', { exact:true }).selectOption('voice')
  await page.getByLabel('Czas przygotowania').fill('0')
  await page.getByRole('button', { name:'Rozpocznij trening' }).click()
  await page.getByRole('button', { name:'Przejdź do odpowiedzi' }).click()
  await page.getByRole('button', { name:'Rozpocznij nagrywanie' }).click()
  await expect(page.getByText('Brak zgody na mikrofon', { exact:false })).toBeVisible()
  await page.getByRole('button', { name:'Wpisz odpowiedź' }).click()
  await expect(page.getByLabel('Twoja odpowiedź')).toBeVisible()
})

test('T11/T13: powłoka offline pod base path i klawiatura na 320 px', async ({ page, context }) => {
  await page.setViewportSize({ width:320, height:720 })
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('./#start')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  const manifest = await page.locator('link[rel=manifest]').getAttribute('href')
  expect(manifest).toBeTruthy()
  const response = await page.request.get(new URL(manifest ?? '', page.url()).href)
  expect(await response.json()).toMatchObject({ display:'standalone', lang:'pl' })
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name:'Przećwicz rozmowę kwalifikacyjną.' })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name:'Przejdź do treści' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await importSample(page)
  await expect(page.getByRole('heading', { name:'Bank pytań' })).toBeVisible()
  await page.reload()
  await expect(page.getByText('Czym jest klucz obcy?')).toBeVisible()
})

test('T01/T02/T08: plik CSV, obsługa konfliktu i podgląd prywatnej kopii', async ({ page }) => {
  await page.goto('./#bank')
  const file = { name:'pytania.csv', mimeType:'text/csv', buffer:Buffer.from('\uFEFFid;question;reference_answer\na;Żółć?;Wzorzec.\nb;;Brak pytania.') }
  await page.getByLabel('Plik lokalny').setInputFiles(file)
  await expect(page.getByText('Poprawne: 1 · Błędne: 1 · Konflikty: 0')).toBeVisible()
  await page.getByRole('button', { name:'Importuj poprawne pytania' }).click()
  await expect(page.getByText('Dodano: 1 · Zmieniono: 0 · Pominięto: 1')).toBeVisible()
  await page.getByLabel('Plik lokalny').setInputFiles(file)
  await expect(page.getByText('Poprawne: 1 · Błędne: 1 · Konflikty: 1')).toBeVisible()
  await page.getByLabel('Zastąp istniejące pytania o tym samym ID').check()
  await page.getByRole('button', { name:'Importuj poprawne pytania' }).click()
  await expect(page.getByText('rewizja 2', { exact:false })).toBeVisible()
  await page.getByRole('link', { name:'Modele i ustawienia' }).click()
  const save = page.waitForEvent('download')
  await page.getByRole('button', { name:'Eksportuj kopię JSON' }).click()
  const stored = await (await save).path()
  await page.getByLabel('Wybierz kopię JSON').setInputFiles(stored)
  await expect(page.getByText('Pytania: 101 · Sesje: 0 · Próby: 0')).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name:'Zastąp dane kopią' }).click()
  await expect(page.getByText('Przywrócono kopię.')).toBeVisible()
})

test('zachowuje szkic po wejściu w ustawienia i pozwala ponowić ocenę', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))
  await page.goto('./#start')
  await importSample(page)
  await page.getByRole('link', { name:'Trening', exact:true }).click()
  await page.getByLabel('Czas przygotowania').fill('0')
  await page.getByRole('button', { name:'Rozpocznij trening' }).click()
  await page.getByRole('button', { name:'Przejdź do odpowiedzi' }).click()
  await page.getByRole('button', { name:'Wpisz odpowiedź' }).click()
  await page.getByLabel('Twoja odpowiedź').fill('Odpowiedź testowa w szkicu.')
  const evaluate = page.getByRole('button', { name:'Potwierdź i oceń lokalnie' })
  await evaluate.click()
  await expect(page.getByText('Brak wymaganych funkcji przeglądarki', { exact:false })).toBeVisible()
  await expect(evaluate).toBeEnabled()
  await page.getByRole('link', { name:'Modele i ustawienia' }).click()
  await page.getByRole('link', { name:'Trening', exact:true }).click()
  await page.getByRole('button', { name:'Wznów sesję' }).click()
  await expect(page.getByLabel('Twoja odpowiedź')).toHaveValue('Odpowiedź testowa w szkicu.')
})

test('kolejność banku zachowuje kolejność importu pomimo różnych ID', async ({ page }) => {
  await page.goto('./#bank')
  await page.getByLabel('Plik lokalny').setInputFiles({
    name:'kolejnosc.csv', mimeType:'text/csv',
    buffer:Buffer.from('id;question;reference_answer;category\nz;Pierwsze z pliku?;Wzorzec.;Test kolejności\na;Drugie z pliku?;Wzorzec.;Test kolejności'),
  })
  await page.getByRole('button', { name:'Importuj poprawne pytania' }).click()
  await expect(page.getByText('Dodano: 2', { exact:false })).toBeVisible()
  await page.getByRole('link', { name:'Trening', exact:true }).click()
  await expect(page.getByRole('heading', { name: 'Konfiguracja sesji' })).toBeVisible()
  await page.getByLabel('Kategoria').selectOption('Test kolejności')
  await page.getByLabel('Kolejność').selectOption('bank')
  await page.getByRole('button', { name:'Rozpocznij trening' }).click()
  await expect(page.getByRole('heading', { name:'Pierwsze z pliku?' })).toBeVisible()
})

test('awaria modułu WebLLM odblokowuje ustawienia bez pobierania modeli', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', {
      value: { requestAdapter: async () => ({ features: new Set(['shader-f16']) }) },
    })
    const BrowserWorker = Worker
    window.Worker = class extends BrowserWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (String(url).includes('llm.worker')) {
          this.terminate()
          setTimeout(() => this.dispatchEvent(new ErrorEvent('error', { message: 'Testowa awaria workera' })), 0)
        }
      }
    }
  })
  await page.goto('./#modele')
  const llm = page.locator('article').filter({ hasText:'Ocena odpowiedzi' })
  await llm.getByRole('button', { name:'Uruchom bez pobierania' }).click()
  await expect(llm.getByRole('status')).toContainText('Przetwarzanie lokalne nie powiodło się', { timeout: 20000 })
  await expect(llm.getByRole('button', { name:'Uruchom bez pobierania' })).toBeEnabled()
})

test('zapis starego formularza w drugiej karcie nie zastępuje nowej rewizji', async ({ page, context }) => {
  await page.goto('./#bank')
  await page.getByLabel('Plik lokalny').setInputFiles({
    name:'rewizje.csv', mimeType:'text/csv',
    buffer:Buffer.from('id;question;reference_answer\na;Pytanie testowe?;Wzorzec.'),
  })
  await page.getByRole('button', { name:'Importuj poprawne pytania' }).click()
  await expect(page.getByText('Dodano: 1', { exact:false })).toBeVisible()
  const second = await context.newPage()
  await second.goto('./#bank')
  for (const tab of [page, second]) await tab.getByRole('button', { name:'Edytuj: Pytanie testowe?' }).click()
  await page.locator('textarea[name=referenceAnswer]').fill('Nowszy wzorzec z pierwszej karty.')
  await page.getByRole('button', { name:'Zapisz pytanie' }).click()
  await expect(page.getByText('rewizja 2', { exact:false })).toBeVisible()
  await second.locator('textarea[name=question]').fill('Zmiana w drugiej karcie?')
  await second.getByRole('button', { name:'Zapisz pytanie' }).click()
  await expect(second.getByText('Pytanie zmieniło się w innej karcie.', { exact:false })).toBeVisible()
  await second.getByRole('button', { name:'Anuluj', exact:true }).click()
  await expect(second.getByText('rewizja 2', { exact:false })).toBeVisible()
  await second.getByRole('button', { name:'Edytuj: Pytanie testowe?' }).click()
  await expect(second.locator('textarea[name=referenceAnswer]')).toHaveValue('Nowszy wzorzec z pierwszej karty.')
})

test('przywrócenie kopii wymaga osobnej zgody na przyszłe nagrania', async ({ page }) => {
  await page.goto('./#modele')
  const copy = {
    version: 1, exportedAt: new Date().toISOString(), questions: [], sessions: [], attempts: [],
    settings: { id: 'preferences', version: 1, profile: 'balanced', retainAudio: true, theme: 'system', voice: '', prep: 0, timeout: 180 },
  }
  const retention = page.getByLabel('Zachowuj nagrania w historii')
  const applyCopy = async (grantRetention: boolean) => {
    await page.getByLabel('Wybierz kopię JSON').setInputFiles({
      name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy)),
    })
    await expect(page.getByText('Kopia zweryfikowana.')).toBeVisible()
    const prompts: string[] = []
    const handleDialog = async (dialog: Dialog) => {
      prompts.push(dialog.message())
      if (dialog.message().includes('przyszłe nagrania') && !grantRetention) await dialog.dismiss()
      else await dialog.accept()
    }
    page.on('dialog', handleDialog)
    try {
      await page.getByRole('button', { name: 'Zastąp dane kopią' }).click()
      await expect(page.getByText('Przywrócono kopię.')).toBeVisible()
      expect(prompts).toEqual([
        'Zastąpić bieżące dane kopią i usunąć zapisane nagrania?',
        'Kopia zawiera ustawienie zachowywania nagrań. Zapisywać przyszłe nagrania na tym urządzeniu?',
      ])
    } finally { page.off('dialog', handleDialog) }
  }
  await applyCopy(false)
  await expect(retention).not.toBeChecked()
  await applyCopy(true)
  await expect(retention).toBeChecked()
})

test('zakończenie w starszej karcie zachowuje aktywną sesję przesuniętą w drugiej karcie', async ({ page, context }) => {
  await page.goto('./#bank')
  await importSample(page)
  await page.getByRole('link', { name: 'Trening', exact: true }).click()
  await page.getByRole('button', { name: 'Rozpocznij trening' }).click()
  await expect(page.getByText('Pytanie 1 z 10')).toBeVisible()
  const second = await context.newPage()
  await second.goto('./#trening')
  await second.getByRole('button', { name: 'Wznów sesję' }).click()
  await second.getByRole('button', { name: 'Pomiń pytanie' }).click()
  await second.getByRole('button', { name: 'Następne pytanie' }).click()
  await page.getByRole('button', { name: 'Zakończ wcześniej' }).click()
  await expect(page.getByText('Inna karta zmieniła sesję. Odśwież sesję przed jej zakończeniem.')).toBeVisible()
  await second.getByRole('button', { name: 'Pomiń pytanie' }).click()
  await expect(second.getByRole('button', { name: 'Następne pytanie' })).toBeVisible()
  await page.getByRole('button', { name: 'Odśwież sesję' }).click()
  await expect(page.getByText('Pytanie 3 z 10')).toBeVisible()
  await page.getByRole('button', { name: 'Zakończ wcześniej' }).click()
  await expect(page.getByText('Sesja zakończona.')).toBeVisible()
})

test('stary formularz nie nadpisuje nowego pytania z użytym ponownie ID', async ({ page, context }) => {
  const csv = (question: string) => ({
    name: 'pytanie.csv', mimeType: 'text/csv',
    buffer: Buffer.from('id;question;reference_answer\na;' + question + ';Wzorzec.'),
  })
  await page.goto('./#bank')
  await page.getByLabel('Plik lokalny').setInputFiles(csv('Pierwsze pytanie?'))
  await page.getByRole('button', { name: 'Importuj poprawne pytania' }).click()
  await expect(page.getByText('Dodano: 1', { exact: false })).toBeVisible()
  const second = await context.newPage()
  await second.goto('./#bank')
  await second.getByRole('button', { name: 'Edytuj: Pierwsze pytanie?' }).click()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('listitem').filter({ hasText: 'Pierwsze pytanie?' })
    .getByRole('button', { name: 'Usuń', exact: true }).click()
  await expect(page.getByText('Usunięto pytanie.')).toBeVisible()
  await page.getByLabel('Plik lokalny').setInputFiles(csv('Nowe pytanie?'))
  await page.getByRole('button', { name: 'Importuj poprawne pytania' }).click()
  await expect(page.getByRole('button', { name: 'Edytuj: Nowe pytanie?' })).toBeVisible()
  await second.getByRole('button', { name: 'Zapisz pytanie' }).click()
  await expect(second.getByText('Pytanie zmieniło się w innej karcie.', { exact: false })).toBeVisible()
  await second.getByRole('button', { name: 'Anuluj', exact: true }).click()
  await expect(second.getByRole('button', { name: 'Edytuj: Nowe pytanie?' })).toBeVisible()
})

test('starszy szkic pozostaje dostępny po rozpoczęciu kolejnej sesji', async ({ page }) => {
  await page.goto('./#bank')
  const csv = Buffer.from('id;question;reference_answer;category\na;Pytanie starszej sesji?;Wzorzec.;Starsza\nb;Pytanie nowszej sesji?;Wzorzec.;Nowsza')
  await page.getByLabel('Plik lokalny').setInputFiles({ name: 'sesje.csv', mimeType: 'text/csv', buffer: csv })
  await page.getByRole('button', { name: 'Importuj poprawne pytania' }).click()
  await expect(page.getByText('Dodano: 2', { exact: false })).toBeVisible()
  const training = page.getByRole('link', { name: 'Trening', exact: true })
  for (const category of ['Starsza', 'Nowsza']) {
    await training.click()
    await expect(page.getByRole('heading', { name: 'Konfiguracja sesji' })).toBeVisible()
    await page.getByLabel('Kategoria').selectOption(category)
    await page.getByLabel('Czas przygotowania').fill('0')
    await page.getByRole('button', { name: 'Rozpocznij trening' }).click()
    await page.getByRole('button', { name: 'Przejdź do odpowiedzi' }).click()
    await page.getByRole('button', { name: 'Wpisz odpowiedź' }).click()
    await page.getByLabel('Twoja odpowiedź').fill('Szkic ' + category)
    await page.getByRole('link', { name: 'Historia', exact: true }).click()
  }
  await training.click()
  await expect(page.getByRole('button', { name: 'Wznów sesję' })).toHaveCount(2)
  await page.getByRole('listitem').filter({ hasText: 'Pytanie starszej sesji?' }).getByRole('button', { name: 'Wznów sesję' }).click()
  await expect(page.getByLabel('Twoja odpowiedź')).toHaveValue('Szkic Starsza')
})

test('zachowuje długą transkrypcję i wymaga wybrania nowej samooceny', async ({ baseURL }) => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  try {
    const page = await browser.newPage({ baseURL, permissions: ['microphone'] })
    const longText = 'Rozpoznana polska wypowiedź. '.repeat(450)
    await page.addInitScript((transcript) => {
      const BrowserWorker = Worker
      window.Worker = class extends BrowserWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          if (!String(url).includes('stt.worker')) {
            super(url, options)
            return
          }
          const script = 'self.onmessage = ({ data }) => self.postMessage({ id: data.id, type: "result", value: data.action === "transcribe" ? ' + JSON.stringify(transcript) + ' : null })'
          const workerUrl = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
          super(workerUrl)
          URL.revokeObjectURL(workerUrl)
        }
      }
    }, longText)
    await page.goto('./#bank')
    await importSample(page)
    await page.getByRole('link', { name: 'Trening', exact: true }).click()
    await page.getByLabel('Tryb', { exact: true }).selectOption('voice')
    await page.getByLabel('Czas przygotowania').fill('0')
    await page.getByLabel('Liczba pytań').fill('2')
    await page.getByRole('button', { name: 'Rozpocznij trening' }).click()
    const prepare = page.getByRole('button', { name: 'Przejdź do odpowiedzi' })
    await prepare.click()
    await page.getByRole('button', { name: 'Rozpocznij nagrywanie' }).click()
    const stop = page.getByRole('button', { name: 'Zakończ nagranie' })
    await expect(stop).toBeVisible()
    // Give MediaRecorder time to collect a decodable audio segment from the virtual microphone.
    await page.waitForTimeout(500)
    await stop.click()
    await expect(page.getByLabel('Twoja odpowiedź')).toHaveValue(longText)
    await expect(page.getByText('Skróć tekst przed oceną', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Potwierdź i oceń lokalnie' })).toBeDisabled()
    const manual = page.getByRole('button', { name: 'Przejdź do samooceny' })
    const save = page.getByRole('button', { name: 'Zapisz samoocenę' })
    const score = page.getByLabel('Samoocena (1–10)')
    await manual.click()
    await expect(save).toBeDisabled()
    await score.fill('7')
    await save.click()
    await page.getByRole('button', { name: 'Następne pytanie' }).click()
    await prepare.click()
    await page.getByRole('button', { name: 'Wpisz odpowiedź' }).click()
    await page.getByLabel('Twoja odpowiedź').fill('Drugie pytanie.')
    await manual.click()
    await expect(score).toHaveValue('')
    await expect(save).toBeDisabled()
    await page.getByRole('link', { name: 'Historia', exact: true }).click()
    await page.getByText('Samoocena 7/10', { exact: false }).click()
    await page.getByText('Twoja odpowiedź', { exact: true }).click()
    await expect(page.getByText(longText.trim(), { exact: true })).toBeVisible()
  } finally { await browser.close() }
})

test('zapis starego formularza motywu nie przywraca zgody na nagrania', async ({ page, context }) => {
  await page.goto('./#modele')
  const retention = (tab: Page) => tab.getByLabel('Zachowuj nagrania w historii')
  const save = (tab: Page) => tab.getByRole('button', { name: 'Zapisz preferencje' }).click()
  page.once('dialog', dialog => dialog.accept())
  await retention(page).check()
  await save(page)
  await expect(page.getByText('Zapisano ustawienia.')).toBeVisible()

  const old = await context.newPage()
  await old.goto('./#modele')
  await expect(retention(old)).toBeChecked()
  await retention(page).uncheck()
  await save(page)
  await expect(retention(page)).not.toBeChecked()

  await old.getByLabel('Motyw').selectOption('dark')
  await save(old)
  await expect(old.getByText('Preferencje zmieniły się w innej karcie.', { exact: false })).toBeVisible()
  await expect(retention(old)).not.toBeChecked()
  await old.getByLabel('Motyw').selectOption('dark')
  await save(old)
  await page.reload()
  await expect(page.getByLabel('Motyw')).toHaveValue('dark')
  await expect(retention(page)).not.toBeChecked()
})

test('edycja zachowuje wielowierszowe pytanie, a stara karta nie usuwa nowszej rewizji', async ({ page, context }) => {
  await page.goto('./#bank')
  await page.getByLabel('Plik lokalny').setInputFiles({
    name: 'pytanie.csv', mimeType: 'text/csv',
    buffer: Buffer.from('id;question;reference_answer\r\na;"Pierwsza\r\nDruga";Wzorzec'),
  })
  await page.getByRole('button', { name: 'Importuj poprawne pytania' }).click()
  await expect(page.getByText('Dodano: 1', { exact: false })).toBeVisible()
  const old = await context.newPage()
  await old.goto('./#bank')
  const question = { name: /Edytuj: Pierwsza Druga/ }
  await expect(old.getByRole('button', question)).toBeVisible()
  await page.getByRole('button', question).click()
  await expect(page.getByRole('textbox', { name: 'Pytanie', exact: true })).toHaveValue('Pierwsza\nDruga')
  await page.getByRole('textbox', { name: 'Odpowiedź wzorcowa' }).fill('Nowszy wzorzec')
  await page.getByRole('button', { name: 'Zapisz pytanie' }).click()
  await expect(page.getByText('rewizja 2', { exact: false })).toBeVisible()
  expect(await page.locator('.rows strong').filter({ hasText: /Pierwsza\s+Druga/ }).textContent()).toBe('Pierwsza\r\nDruga')
  old.once('dialog', dialog => dialog.accept())
  await old.getByRole('listitem').filter({ has: old.getByRole('button', question) })
    .getByRole('button', { name: 'Usuń', exact: true }).click()
  await expect(old.getByText('Pytanie zmieniło się w innej karcie.', { exact: false })).toBeVisible()
  await expect(old.getByText('rewizja 2', { exact: false })).toBeVisible()
})

test('świeża instalacja otwiera bank 100 pytań, a reset pozwala przywrócić go offline', async ({ page, context }) => {
  await page.goto('./#trening')
  const count = page.getByText('W sesji: 10 z 100 dostępnych pytań.')
  await expect(count).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)

  await page.getByRole('link', { name: 'Modele i ustawienia' }).click()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Usuń dane osobiste' }).click()
  await expect(page.getByText('Usunięto dane osobiste.')).toBeVisible()
  await page.reload()
  await page.getByRole('link', { name: 'Trening', exact: true }).click()
  await expect(page.getByText('W sesji: 0 z 0 dostępnych pytań.')).toBeVisible()
  await page.getByRole('link', { name: 'Bank pytań', exact: true }).click()
  await page.getByRole('button', { name: 'Wczytaj zestaw Białystok (100 pytań)' }).click()
  await expect(page.getByText('Poprawne: 100 · Błędne: 0 · Konflikty: 0')).toBeVisible()
  await page.getByRole('button', { name: 'Importuj poprawne pytania' }).click()
  await expect(page.getByText('Dodano: 100 · Zmieniono: 0 · Pominięto: 0')).toBeVisible()
  await page.getByRole('link', { name: 'Trening', exact: true }).click()
  await expect(count).toBeVisible()
})
