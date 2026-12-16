import { useEffect, useRef, useState, type FormEvent } from 'react'
import { localVoices } from './audio'
import { defaults, settingsSchema, type Settings } from './domain'
import { backupMaxBytes, backupSizeMessage, BackupLimitError, exportBackup, parseBackup, resetData, restoreBackup, saveSettings, serializeBackup, WriteConflict } from './storage'
import { AppError, gpuReady, modelError, models } from './models'
import { profiles, type ModelKind } from './profiles'
import { download, Notice, Panel } from './ui'

const modelTypes = [
  { id: 'stt', label: 'Transkrypcja' }, { id: 'llm', label: 'Ocena odpowiedzi' },
] as const

export function SettingsView({ settings, refresh, clearDrafts }: { settings: Settings; refresh: () => Promise<void>; clearDrafts: () => void }) {
  const [notice, setNotice] = useState('')
  const [states, setStates] = useState<Partial<Record<ModelKind, string>>>({})
  const [working, setWorking] = useState<ModelKind>()
  const [clearing, setClearing] = useState(false)
  const [gpu, setGpu] = useState<boolean>()
  const [estimate, setEstimate] = useState<StorageEstimate>()
  const [voices, setVoices] = useState(localVoices)
  const [backup, setBackup] = useState<ReturnType<typeof parseBackup>>()
  const controller = useRef<AbortController | null>(null)
  const profile = profiles[settings.profile]
  useEffect(() => {
    let open = true
    void gpuReady().then(ok => { if (open) setGpu(ok) })
    navigator.storage?.estimate?.().then(report => { if (open) setEstimate(report) }).catch(() => { if (open) setEstimate(undefined) })
    const update = () => setVoices(localVoices())
    window.speechSynthesis?.addEventListener('voiceschanged', update)
    return () => { open = false; controller.current?.abort(); window.speechSynthesis?.removeEventListener('voiceschanged', update) }
  }, [])

  async function action(kind: ModelKind, type: 'download'|'verify'|'clear'|'status') {
    if (controller.current) return
    if (type === 'clear' && !confirm('Usunąć pliki modelu z cache?')) return
    const ctl = new AbortController()
    controller.current = ctl
    setWorking(kind)
    setClearing(type === 'clear')
    const update = (message: string) => {
      if (controller.current === ctl && !ctl.signal.aborted) setStates(s => ({ ...s, [kind]: message }))
    }
    update(type === 'download' ? 'Pobieranie i inicjalizacja…' : type === 'clear' ? 'Usuwanie plików…' : 'Sprawdzanie…')
    try {
      if (type === 'clear') {
        await models.cacheAction(kind, settings.profile, true, ctl.signal)
        update('Usunięto pliki modelu.')
      } else if (type === 'status') {
        const exists = await models.cacheAction(kind, settings.profile, false, ctl.signal)
        update(exists ? 'Wykryto pliki w cache. Sprawdź inicjalizację bez pobierania.' : 'Brakuje wymaganych plików modelu lub środowiska uruchomieniowego.')
      } else {
        if (type === 'verify') models.dispose()
        await models.prepare(kind, settings.profile, type === 'download', ctl.signal, update)
        setStates(old => ({ ...old, [kind === 'stt' ? 'llm' : 'stt']: 'Silnik zwolniony. Możesz sprawdzić cache.' }))
        update(type === 'verify' ? `Załadowano z cache · ${new Date().toLocaleString('pl-PL')}` : 'Silnik załadowany. Sprawdź cache po ponownym uruchomieniu.')
      }
    } catch (error) {
      if (controller.current === ctl) {
        const message = type === 'clear' ? 'Nie udało się dokończyć usuwania. Sprawdź pliki pozostałe w cache.'
          : modelError(error, 'DOWNLOAD_FAILED').message
        setStates(s => ({ ...s, [kind]: message }))
      }
    } finally {
      if (controller.current === ctl) {
        controller.current = null
        setWorking(undefined)
        setClearing(false)
      }
    }
  }
  async function operation(task: () => Promise<string>) {
    try { setNotice(await task()) }
    catch (error) { setNotice(error instanceof AppError || error instanceof BackupLimitError ? error.message : 'Operacja nie powiodła się. Sprawdź dostępne miejsce i spróbuj ponownie.') }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fd = new FormData(event.currentTarget)
    const next = settingsSchema.safeParse({
      ...settings, profile: fd.get('profile'), retainAudio: fd.has('retain'), theme: fd.get('theme'),
      voice: fd.get('voice'), prep: Number(fd.get('prep')), override: fd.get('override') ? Number(fd.get('override')) : undefined,
      timeout: Number(fd.get('timeout')),
    })
    if (!next.success) { setNotice('Sprawdź wartości ustawień.'); return }
    if (next.data.profile !== settings.profile && !confirm('Zmienić profil i zwolnić aktywny silnik?')) return
    const needsConsent = next.data.retainAudio && !settings.retainAudio
    const retentionConfirmed = needsConsent && confirm('Zapisywać nowe nagrania na tym urządzeniu?')
    if (needsConsent && !retentionConfirmed) return
    void operation(async () => {
      try {
        await saveSettings(next.data, settings, retentionConfirmed)
      } catch (error) {
        if (!(error instanceof WriteConflict)) throw error
        models.dispose()
        setStates({})
        await refresh()
        return 'Preferencje zmieniły się w innej karcie. Sprawdź aktualne ustawienia i ponów zmianę.'
      }
      if (next.data.profile !== settings.profile) { models.dispose(); setStates({}) }
      await refresh()
      return 'Zapisano ustawienia.'
    })
  }
  const bytes = estimate?.quota !== undefined && estimate.usage !== undefined ? Math.max(0, estimate.quota - estimate.usage) / 1e9 : undefined
  return <>
    <h1>Modele i ustawienia</h1>
    <Panel title="Modele lokalne">
      <p>Profil {profile.label.toLocaleLowerCase('pl')} · eksperymentalny. Pobranie plików zużywa transfer i energię. Uruchom je przez Wi-Fi i z zasilaniem.</p>
      <p>{gpu === undefined ? 'Sprawdzanie GPU…' : gpu ? 'Wykryto WebGPU z shader-f16.' : 'Brak zgodnego WebGPU. Możesz korzystać z samooceny.'}
        {bytes !== undefined && ` Szacowane dostępne miejsce: ${bytes.toFixed(1)} GB.`}</p>
      <div className="model-grid">{modelTypes.map(({ id, label }) => <article className="reference" key={id}>
        <h3>{label}</h3>
        <p>{profile[id]}</p>
        <p className="muted">{id === 'llm' ? `Transfer: ${profile.size}. Szacowana pamięć GPU: ${profile.memory}.` : 'Wielojęzyczny Whisper, WASM q8. Transfer zależy od profilu.'}</p>
        <Notice>{states[id] ?? 'Stan cache nieustalony.'}</Notice>
        <div className="actions">
          <button className="primary" disabled={!!working || (id === 'llm' && gpu === false)} onClick={() => void action(id, 'download')}>Pobierz i uruchom</button>
          <button disabled={!!working} onClick={() => void action(id, 'status')}>Sprawdź pliki</button>
          <button disabled={!!working || (id === 'llm' && gpu === false)} onClick={() => void action(id, 'verify')}>Uruchom bez pobierania</button>
          <button disabled={!!working} onClick={() => void action(id, 'clear')}>Usuń cache</button>
          {working === id && !clearing && <button onClick={() => controller.current?.abort()}>Anuluj</button>}
        </div>
      </article>)}</div>
    </Panel>
    <Panel title="Preferencje">
      <form className="form-grid" onSubmit={save} key={JSON.stringify(settings)}>
        <label>Profil modeli<select name="profile" defaultValue={settings.profile}><option value="balanced">Zrównoważony</option><option value="light">Lekki · niższa jakość</option></select></label>
        <label>Motyw<select name="theme" defaultValue={settings.theme}><option value="system">Systemowy</option><option value="light">Jasny</option><option value="dark">Ciemny</option></select></label>
        <label>Polski głos lokalny<select name="voice" defaultValue={settings.voice}><option value="">{voices.length ? 'Pierwszy dostępny' : 'Brak dostępnych głosów'}</option>
          {voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}</select></label>
        <label>Czas przygotowania (s)<input name="prep" type="number" min={0} max={30} defaultValue={settings.prep} required/></label>
        <label>Czas odpowiedzi (s, opcjonalnie)<input name="override" type="number" min={15} max={180} defaultValue={settings.override}/></label>
        <label>Limit przetwarzania (s)<input name="timeout" type="number" min={15} max={600} defaultValue={settings.timeout} required/></label>
        <label className="check wide"><input name="retain" type="checkbox" defaultChecked={settings.retainAudio}/> Zachowuj nagrania w historii</label>
        <button className="primary" disabled={!!working}>Zapisz preferencje</button>
      </form>
    </Panel>
    <Panel title="Dane i kopie zapasowe">
      <p>Tryb ścisłej prywatności jest zawsze aktywny. Dane pozostają w profilu przeglądarki. Dostęp do profilu umożliwia odczyt danych. Kopia JSON zawiera odpowiedzi i oceny. Nagrania zostają na urządzeniu.</p>
      <div className="actions">
        <button onClick={() => void operation(async () => {
          download(serializeBackup(await exportBackup()), 'asystent-kopia.json', 'application/json')
          return 'Eksport kopii rozpoczęty.'
        })}>Eksportuj kopię JSON</button>
        <label>Wybierz kopię JSON<input type="file" accept=".json,application/json" onChange={async event => {
          const file = event.target.files?.[0]
          event.target.value = ''; setBackup(undefined)
          if (!file) return
          if (file.size > backupMaxBytes) { setNotice(backupSizeMessage); return }
          try { setBackup(parseBackup(await file.text())); setNotice('Kopia zweryfikowana.') }
          catch (error) { setNotice(error instanceof BackupLimitError ? error.message : 'Plik kopii jest niepoprawny. Dane zachowano.') }
        }}/></label>
        <button onClick={() => void operation(async () => navigator.storage?.persist && await navigator.storage.persist() ? 'Przeglądarka przyznała trwałość pamięci.' : 'Przeglądarka nie przyznała trwałości pamięci.')}>Poproś o trwałą pamięć</button>
        <button disabled={!!working} onClick={() => {
          if (confirm('Usunąć bank, sesje, historię, nagrania i preferencje?')) void operation(async () => {
            models.dispose(); await resetData(); clearDrafts(); setBackup(undefined); await refresh(); return 'Usunięto dane osobiste.'
          })
        }}>Usuń dane osobiste</button>
      </div>
      {backup && <div className="reference">
        <p>Pytania: {backup.questions.length} · Sesje: {backup.sessions.length} · Próby: {backup.attempts.length}</p>
        <button disabled={!!working} onClick={() => {
          if (confirm('Zastąpić bieżące dane kopią i usunąć zapisane nagrania?')) void operation(async () => {
            const retainAudio = backup.settings.retainAudio &&
              confirm('Kopia zawiera ustawienie zachowywania nagrań. Zapisywać przyszłe nagrania na tym urządzeniu?')
            models.dispose()
            await restoreBackup(backup, retainAudio)
            clearDrafts()
            setBackup(undefined)
            setStates({})
            await refresh()
            return 'Przywrócono kopię.'
          })
        }}>Zastąp dane kopią</button>
      </div>}
      <Notice>{notice}</Notice>
    </Panel>
  </>
}

export { defaults }
