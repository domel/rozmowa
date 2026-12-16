import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { compareBankOrder, defaults, type Attempt, type Question, type Session, type Settings } from './domain'
import { db, initializeQuestionBank } from './storage'
import { builtInQuestions } from './question-bank'
import { Bank } from './Bank'
import { History } from './History'
import { Practice, type PracticeDraft } from './Practice'
import { SettingsView } from './Settings'
import { Notice } from './ui'
import './styles.css'

const menu = [
  ['start','Start'], ['trening','Trening'], ['bank','Bank pytań'], ['historia','Historia'], ['modele','Modele i ustawienia'],
] as const
const route = () => menu.find(([id]) => '#' + id === location.hash)?.[0] ?? 'start'
let updateAvailable = false
const update = registerSW({ onNeedRefresh() { updateAvailable = true; window.dispatchEvent(new Event('trainer-update')) } })

function App() {
  const [page, setPage] = useState(route)
  const [data, setData] = useState<{ questions: Question[]; attempts: Attempt[]; sessions: Session[]; settings: Settings }>()
  const [error, setError] = useState('')
  const [newVersion, setNewVersion] = useState(updateAvailable)
  const recording = useRef(false)
  const bankInitialized = useRef(false)
  const drafts = useRef(new Map<string, PracticeDraft>())
  const setRecording = useCallback((value: boolean) => { recording.current = value }, [])
  const refresh = useCallback(async () => {
    try {
      if (!bankInitialized.current) {
        await initializeQuestionBank(builtInQuestions)
        bankInitialized.current = true
      }
      const current = await db.transaction('r', db.questions, db.attempts, db.sessions, db.settings, async () => ({
        questions: (await db.questions.toArray()).sort(compareBankOrder), attempts: await db.attempts.orderBy('createdAt').reverse().toArray(),
        sessions: await db.sessions.orderBy('createdAt').reverse().toArray(), settings: await db.settings.get('preferences') ?? defaults,
      }))
      setData(current); setError('')
    } catch { setError('Nie można odczytać danych lokalnych. Sprawdź ustawienia pamięci przeglądarki.'); throw new Error('STORAGE_FAILED') }
  }, [])
  useEffect(() => { void refresh().catch(() => {}) }, [refresh])
  useEffect(() => {
    function changed() {
      const target = route()
      if (target === page) return
      if (recording.current && !confirm('Przerwać nagranie i opuścić trening?')) {
        history.replaceState(null, '', '#' + page)
        return
      }
      setPage(target)
    }
    function unload(event: BeforeUnloadEvent) {
      if (recording.current) { event.preventDefault(); event.returnValue = '' }
    }
    const available = () => setNewVersion(true)
    window.addEventListener('hashchange', changed)
    window.addEventListener('beforeunload', unload)
    window.addEventListener('trainer-update', available)
    return () => {
      window.removeEventListener('hashchange', changed)
      window.removeEventListener('beforeunload', unload)
      window.removeEventListener('trainer-update', available)
    }
  }, [page])
  useEffect(() => {
    document.documentElement.dataset.theme = data?.settings.theme ?? 'system'
  }, [data?.settings.theme])
  return <>
    <a className="skip" href="#tresc" onClick={event => { event.preventDefault(); document.getElementById('tresc')?.focus() }}>Przejdź do treści</a>
    <header className="top"><div className="top-inner">
      <a className="brand" href="#start"><span aria-hidden="true">AK</span> Asystent rozmowy</a>
      <nav aria-label="Główna nawigacja">{menu.map(([id,label]) => <a key={id} href={'#' + id} aria-current={page === id ? 'page' : undefined}>{label}</a>)}</nav>
    </div></header>
    <main id="tresc" tabIndex={-1}>
      {newVersion && <Notice>Aktualizacja aplikacji jest dostępna. {page === 'trening' ? 'Zakończ trening przed aktualizacją.' : <button onClick={() => void update(true)}>Uruchom nową wersję</button>}</Notice>}
      <Notice>{error}</Notice>
      {!data && !error && <Notice>Odczyt danych lokalnych…</Notice>}
      {!data && error && <button onClick={() => void refresh().catch(() => {})}>Ponów odczyt</button>}
      {data && page === 'start' && <>
        <section className="hero">
          <p className="eyebrow">SAMODZIELNY TRENING</p>
          <h1>Przećwicz rozmowę<br/>kwalifikacyjną.</h1>
          <p>Ćwicz z zestawem 100 pytań z Białegostoku lub dodaj własny CSV. Odpowiadaj głosem lub tekstem.</p>
          <div className="actions"><a className="button primary" href="#trening">Rozpocznij trening</a><a className="button" href="#bank">Przejdź do banku pytań</a></div>
        </section>
        <div className="metrics"><div><strong>{data.questions.length}</strong><span>Pytania w banku</span></div><div><strong>{data.attempts.length}</strong><span>Zapisane próby</span></div>
          <div><strong>Tekst</strong><span>Dostępny bez modeli</span></div></div>
        {!data.questions.length && <section className="panel"><h2>Dodaj pytania do treningu</h2><p>Wczytaj zestaw Białystok lub zaimportuj własny CSV.</p><a href="#bank">Otwórz bank pytań</a></section>}
        <section className="panel"><h2>Trening na tym urządzeniu</h2><p>Odpowiedzi i nagrania są przetwarzane lokalnie. Modele do transkrypcji i oceny możesz przygotować w ustawieniach.</p><a href="#modele">Sprawdź modele i zgodność urządzenia</a></section>
      </>}
      {data && page === 'bank' && <Bank questions={data.questions} refresh={refresh}/>}
      {data && page === 'historia' && <History attempts={data.attempts} refresh={refresh}/>}
      {data && page === 'trening' && <Practice {...data} activeSessions={data.sessions.filter(session => session.status === 'active')} refresh={refresh} setRecording={setRecording} drafts={drafts.current}/>}
      {data && page === 'modele' && <SettingsView settings={data.settings} refresh={refresh} clearDrafts={() => drafts.current.clear()}/>}
    </main>
  </>
}
const root = document.getElementById('root')
if (root) createRoot(root).render(<StrictMode><App/></StrictMode>)
