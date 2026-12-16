import { useState } from 'react'
import { type Attempt } from './domain'
import { deleteAttempts } from './storage'
import { exportHistoryCsv } from './csv'
import { download, Notice, Panel, Result } from './ui'

export function History({ attempts, refresh }: { attempts: Attempt[]; refresh: () => Promise<void> }) {
  const [source, setSource] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const visible = attempts.filter(a => (!source || a.status === source) && (!category || a.questionSnapshot.category === category))
  const average = (scores: number[]) => scores.length ? (scores.reduce((a,b) => a+b, 0) / scores.length).toLocaleString('pl', { maximumFractionDigits: 2 }) : '—'
  async function remove(id?: string) {
    if (!confirm(id ? 'Usunąć próbę i jej nagranie?' : 'Wyczyścić wszystkie próby i nagrania?')) return
    try { await deleteAttempts(id); await refresh(); setStatus('Usunięto z historii.') }
    catch { setStatus('Nie udało się usunąć zapisów. Spróbuj ponownie.') }
  }
  return <>
    <h1>Historia</h1>
    <div className="metrics"><div><strong>{attempts.length}</strong><span>Próby</span></div>
      <div><strong>{average(attempts.flatMap(a => a.evaluation ? [a.evaluation.score] : []))}</strong><span>Średnia AI</span></div>
      <div><strong>{average(attempts.flatMap(a => a.selfScore === undefined ? [] : [a.selfScore]))}</strong><span>Średnia samoocen</span></div></div>
    <Panel title="Zapisane odpowiedzi">
      <div className="actions">
        <label>Źródło oceny<select value={source} onChange={e => setSource(e.target.value)}><option value="">Wszystkie</option><option value="evaluated">AI</option><option value="self-assessed">Samoocena</option><option value="skipped">Pominięte</option></select></label>
        <label>Kategoria<select value={category} onChange={e => setCategory(e.target.value)}><option value="">Wszystkie</option>{[...new Set(attempts.map(a => a.questionSnapshot.category))].map(c => <option key={c}>{c}</option>)}</select></label>
        <button disabled={!visible.length} onClick={() => download(exportHistoryCsv(visible.map(a => ({
          date: a.createdAt, question: a.questionSnapshot.question, score: a.evaluation?.score ?? a.selfScore ?? '',
          source: a.evaluation ? 'AI' : a.selfScore ? 'Samoocena' : 'Bez oceny',
        }))), 'historia.csv', 'text/csv')}>Eksportuj widok CSV</button>
        <button disabled={!attempts.length} onClick={() => void remove()}>Wyczyść historię</button>
      </div>
      <Notice>{status}</Notice>
      {!visible.length && <p>Brak prób w tym widoku.</p>}
      {visible.map(a => <details className="history-item" key={a.id}>
        <summary><strong className="question-text">{a.questionSnapshot.question}</strong><span>{new Date(a.createdAt).toLocaleDateString('pl-PL')} · {a.questionSnapshot.category} · {a.evaluation ? `AI ${a.evaluation.score}/10` : a.selfScore ? `Samoocena ${a.selfScore}/10` : 'Bez oceny'}</span></summary>
        <Result attempt={a}/><button onClick={() => void remove(a.id)}>Usuń próbę</button>
      </details>)}
    </Panel>
  </>
}
