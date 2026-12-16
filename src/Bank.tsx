import { useState, type FormEvent } from 'react'
import { questionSchema, type Question } from './domain'
import { csvLimit, parseCsv } from './csv'
import { deleteQuestion, editQuestion, importQuestions, WriteConflict } from './storage'
import { difficultyLabels, Notice, Panel } from './ui'
import { bialystokCsv } from './question-bank'
import sample from '../public/examples/questions.pl.csv?raw'

const empty = () => ({
  id: crypto.randomUUID(), question: '', referenceAnswer: '', category: 'Ogólne',
  difficulty: 'medium' as Question['difficulty'], timeSeconds: 90, requiredConcepts: [], optionalConcepts: [],
  criticalErrors: [], language: 'pl' as const, revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
})
export function Bank({ questions, refresh }: { questions: Question[]; refresh: () => Promise<void> }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [difficulty, setDifficulty] = useState('')
  const [raw, setRaw] = useState('')
  const [delimiter, setDelimiter] = useState('')
  const [preview, setPreview] = useState<ReturnType<typeof parseCsv>>()
  const [overwrite, setOverwrite] = useState(false)
  const [editing, setEditing] = useState<Question>()
  const [creating, setCreating] = useState(false)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const filtered = questions.filter(q => (!category || category === q.category) && (!difficulty || difficulty === q.difficulty) &&
    `${q.question} ${q.referenceAnswer} ${q.category}`.toLocaleLowerCase('pl').includes(search.toLocaleLowerCase('pl')))

  function prepare(contents: string, sep: string) {
    setRaw(contents)
    setOverwrite(false)
    setPreview(undefined)
    try { setPreview(parseCsv(contents, sep)); setStatus('') }
    catch (error) { setStatus(error instanceof Error ? error.message : 'Nie udało się odczytać CSV.') }
  }

  async function run(action: () => Promise<string>) {
    setBusy(true)
    try { const message = await action(); await refresh(); setStatus(message) }
    catch (error) { setStatus(error instanceof WriteConflict
      ? 'Pytanie zmieniło się w innej karcie. Skopiuj swoje zmiany i wczytaj nowszą wersję.'
      : 'Nie udało się zapisać banku. Sprawdź dostępne miejsce i spróbuj ponownie.') }
    finally { setBusy(false) }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    const fd = new FormData(event.currentTarget)
    const get = (key: string) => String(fd.get(key) ?? '').trim()
    const multiline = (key: 'question' | 'referenceAnswer') => {
      const value = get(key)
      return value === editing[key].replace(/\r\n?/g, '\n') ? editing[key] : value
    }
    const list = (key: string) => get(key).split('|').map(s => s.trim()).filter(Boolean)
    const parsed = questionSchema.safeParse({
      ...editing, question: multiline('question'), referenceAnswer: multiline('referenceAnswer'), category: get('category'),
      difficulty: get('difficulty'), timeSeconds: Number(get('timeSeconds')), source: get('source') || undefined,
      asOf: get('asOf') || undefined, requiredConcepts: list('requiredConcepts'), optionalConcepts: list('optionalConcepts'),
      criticalErrors: list('criticalErrors'), updatedAt: new Date().toISOString(),
    })
    if (!parsed.success) { setStatus(`Sprawdź pola: ${parsed.error.issues.map(i => i.path.join('.')).join(', ')}.`); return }
    void run(async () => {
      if (creating) await importQuestions([parsed.data], false)
      else await editQuestion(parsed.data, editing)
      setEditing(undefined)
      return 'Zapisano pytanie.'
    })
  }

  return <>
    <h1>Bank pytań</h1>
    <Panel title="Import CSV">
      <div className="actions">
        <label>Separator<select value={delimiter} onChange={event => {
          setDelimiter(event.target.value); if (raw) prepare(raw, event.target.value)
        }}><option value="">Wykryj automatycznie</option><option value=";">Średnik</option><option value=",">Przecinek</option></select></label>
        <label>Plik lokalny<input type="file" accept=".csv,text/csv" disabled={busy} onChange={async event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          if (file.size > csvLimit) { setPreview(undefined); setRaw(''); setStatus('Plik CSV przekracza 5 MiB.'); return }
          try { prepare(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()), delimiter) }
          catch { setPreview(undefined); setRaw(''); setStatus('Wybierz prawidłowy plik CSV w UTF-8.') }
        }}/></label>
        <button disabled={busy} onClick={() => prepare(bialystokCsv, ';')}>Wczytaj zestaw Białystok (100 pytań)</button>
        <a href={import.meta.env.BASE_URL + 'examples/bialystok.pl.csv'} download>Pobierz CSV Białystok</a>
        <button disabled={busy} onClick={() => prepare(sample, ';')}>Wczytaj zestaw przykładowy</button>
        <a href={import.meta.env.BASE_URL + 'examples/questions.pl.csv'} download>Pobierz przykładowy CSV</a>
      </div>
      {preview && <div className="reference">
        <p>Poprawne: {preview.questions.length} · Błędne: {preview.issues.length} · Konflikty: {preview.questions.filter(q => questions.some(current => current.id === q.id)).length}</p>
        {!!preview.unknown.length && <p>Pominięte kolumny: {preview.unknown.join(', ')}</p>}
        <ul>{preview.questions.slice(0,5).map(q => <li className="question-text" key={q.id}>{q.question}</li>)}</ul>
        {!!preview.issues.length && <details><summary>Pokaż błędy</summary><ul>{preview.issues.map(issue => <li key={issue}>{issue}</li>)}</ul></details>}
        <label className="check"><input type="checkbox" checked={overwrite} onChange={e => setOverwrite(e.target.checked)}/> Zastąp istniejące pytania o tym samym ID</label>
        <button className="primary" disabled={!preview.questions.length || busy} onClick={() => void run(async () => {
          const result = await importQuestions(preview.questions, overwrite)
          setPreview(undefined); setRaw('')
          return `Dodano: ${result.added} · Zmieniono: ${result.replaced} · Pominięto: ${result.skipped + preview.issues.length}`
        })}>Importuj poprawne pytania</button>
      </div>}
      <Notice>{status}</Notice>
    </Panel>
    <Panel title={editing ? 'Edycja pytania' : 'Pytania'}>
      {editing ? <form key={editing.id} onSubmit={save} className="form-grid">
        <label className="wide">Pytanie<textarea name="question" defaultValue={editing.question} required maxLength={600}/></label>
        <label className="wide">Odpowiedź wzorcowa<textarea name="referenceAnswer" defaultValue={editing.referenceAnswer} required maxLength={1600}/></label>
        <label>Kategoria<input name="category" defaultValue={editing.category} required maxLength={80}/></label>
        <label>Trudność<select name="difficulty" defaultValue={editing.difficulty}>{Object.entries(difficultyLabels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Czas odpowiedzi (s)<input name="timeSeconds" type="number" defaultValue={editing.timeSeconds} min={15} max={180} required/></label>
        <label>Stan na dzień<input name="asOf" type="date" defaultValue={editing.asOf}/></label>
        <label className="wide">Źródło<input name="source" maxLength={300} defaultValue={editing.source}/></label>
        <p className="wide muted">Oddziel elementy list pionową kreską (|).</p>
        <label>Wymagane pojęcia<input name="requiredConcepts" defaultValue={editing.requiredConcepts.join('|')}/></label>
        <label>Opcjonalne pojęcia<input name="optionalConcepts" defaultValue={editing.optionalConcepts.join('|')}/></label>
        <label className="wide">Błędy krytyczne<input name="criticalErrors" defaultValue={editing.criticalErrors.join('|')}/></label>
        <div className="actions wide"><button className="primary" disabled={busy}>Zapisz pytanie</button><button type="button" onClick={() => { setEditing(undefined); void refresh().catch(() => {}) }}>Anuluj</button></div>
      </form> : <>
        <div className="actions">
          <label>Szukaj<input type="search" value={search} onChange={e => setSearch(e.target.value)}/></label>
          <label>Kategoria<select value={category} onChange={e => setCategory(e.target.value)}><option value="">Wszystkie</option>{[...new Set(questions.map(q => q.category))].map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Trudność<select value={difficulty} onChange={e => setDifficulty(e.target.value)}><option value="">Wszystkie</option>{Object.entries(difficultyLabels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <button onClick={() => { setCreating(true); setEditing(empty()) }}>Dodaj pytanie</button>
        </div>
        {!filtered.length && <p>Brak pytań. Zaimportuj CSV lub dodaj własne pytanie.</p>}
        <ul className="rows">{filtered.map(q => <li key={q.id}>
          <div><strong className="question-text">{q.question}</strong><div className="muted">{q.category} · {difficultyLabels[q.difficulty]} · {q.timeSeconds} s · rewizja {q.revision}</div></div>
          <div className="actions"><button aria-label={`Edytuj: ${q.question}`} onClick={() => { setCreating(false); setEditing(q) }}>Edytuj</button>
            <button disabled={busy} onClick={() => {
              if (!confirm('Usunąć pytanie z banku?')) return
              void run(async () => {
                try { await deleteQuestion(q) }
                catch (error) {
                  if (error instanceof WriteConflict) return 'Pytanie zmieniło się w innej karcie. Sprawdź aktualną wersję przed usunięciem.'
                  throw error
                }
                return 'Usunięto pytanie.'
              })
            }}>Usuń</button></div>
        </li>)}</ul>
      </>}
    </Panel>
  </>
}
