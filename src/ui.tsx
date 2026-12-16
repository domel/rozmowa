import { useEffect, useState, type ReactNode } from 'react'
import { type Attempt, type Question } from './domain'
import { db } from './storage'

export const difficultyLabels = { easy: 'Łatwe', medium: 'Średnie', hard: 'Trudne' }
export const criterionLabels = { correctness: 'Poprawność', completeness: 'Kompletność', relevance: 'Trafność', clarity: 'Jasność', terminology: 'Terminologia' }
const statusLabels = { covered: 'Obecne', partial: 'Częściowe', missing: 'Brakuje', uncertain: 'Niepewne' }

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel"><h2>{title}</h2>{children}</section>
}
export function Notice({ children }: { children?: ReactNode }) {
  return <div role="status" className={children ? 'notice' : undefined}>{children}</div>
}
export function download(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function Reference({ question }: { question: Question }) {
  return <div className="reference"><h3>Odpowiedź wzorcowa</h3><p>{question.referenceAnswer}</p>
    {question.asOf && <p className="muted">Data stanu podana w zestawie: <time dateTime={question.asOf}>{question.asOf}</time></p>}
    {question.source && <p className="muted">Źródło podane w zestawie: {question.source}</p>}
    {!!question.requiredConcepts.length && <><h4>Sprawdź, czy odpowiedź zawiera</h4>
      <ul>{question.requiredConcepts.map((text, i) => <li key={i}>{text}</li>)}</ul></>}</div>
}
export function Result({ attempt }: { attempt: Attempt }) {
  const result = attempt.evaluation
  const score = result?.score ?? attempt.selfScore
  return <div>
    {score !== undefined && <p className="score">{score}<span> / 10 · {result ? 'Ocena AI' : 'Samoocena'}</span></p>}
    {result && <>
      <p>{result.assessment.feedback}</p><p><strong>Do przećwiczenia</strong> {result.assessment.recommendation}</p>
      <dl className="criteria">{Object.entries(criterionLabels).map(([id, label]) => <div key={id}><dt>{label}</dt><dd>{result.assessment.scores[id as keyof typeof criterionLabels]} / 10</dd></div>)}</dl>
      {result.assessment.strengths.length > 0 && <><h3>Mocne strony</h3><ul>{result.assessment.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></>}
      {result.assessment.concepts.length > 0 && <><h3>Pojęcia</h3><ul>{result.assessment.concepts.map(c => <li key={c.conceptId}>
        {attempt.questionSnapshot.requiredConcepts[Number(c.conceptId.slice(1)) - 1]} · {statusLabels[c.status]} {c.quote && <q>{c.quote}</q>}</li>)}</ul></>}
      {result.assessment.errors.length > 0 && <><h3>Błędy</h3><ul>{result.assessment.errors.map((e,i) => <li key={i}>{e.description} <q>{e.quote}</q></li>)}</ul></>}
      {result.assessment.criticalErrors.length > 0 && <><h3>Błędy krytyczne</h3>
        {result.criticalCapApplied && <p>Wynik ograniczono do 4 ze względu na udokumentowany błąd krytyczny.</p>}
        <ul>{result.assessment.criticalErrors.map(e => <li key={e.criticalErrorId}>
          {attempt.questionSnapshot.criticalErrors[Number(e.criticalErrorId.slice(1)) - 1]} · {e.explanation} <q>{e.quote}</q></li>)}</ul></>}
      <p className="muted">{result.modelId} · {result.rubricVersion} · wynik orientacyjny</p>
    </>}
    {attempt.status === 'skipped' && <p>Pytanie pominięte</p>}
    {attempt.transcriptFinal && <details><summary>Twoja odpowiedź</summary><p>{attempt.transcriptFinal}</p>
      {attempt.transcriptEdited && attempt.transcriptOriginal && <p>Przed korektą: {attempt.transcriptOriginal}</p>}</details>}
    {attempt.audioId && <SavedAudio id={attempt.audioId}/>}
    <Reference question={attempt.questionSnapshot}/>
  </div>
}
function SavedAudio({ id }: { id: string }) {
  const [url, setUrl] = useState('')
  const [error,setError] = useState('')
  useEffect(() => {
    let owned = '', disposed = false
    db.audio.get(id).then(record => {
      if (!disposed && record) { owned = URL.createObjectURL(record.blob); setUrl(owned) }
      if (!disposed && !record) setError('Nagranie jest niedostępne.')
    }).catch(() => { if (!disposed) setError('Nie udało się odczytać nagrania.') })
    return () => { disposed = true; if (owned) URL.revokeObjectURL(owned) }
  }, [id])
  return url ? <audio controls src={url}/> : <Notice>{error}</Notice>
}
