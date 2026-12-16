import { useEffect, useRef, useState, type FormEvent } from 'react'
import { assessmentInputLimit, promptData, scoreAssessment, selectQuestions, sessionConfig, transition, type Attempt, type Evaluation, type Phase, type Question, type Session, type Settings } from './domain'
import { db, finishSession, saveAttempt, WriteConflict } from './storage'
import { AppError, gpuReady, messages, modelError, models } from './models'
import { decodeAudio, record, speak } from './audio'
import { difficultyLabels, download, Notice, Panel, Reference, Result } from './ui'

export interface PracticeDraft {
  index: number
  text: string
  original?: { text: string; modelId: string; revision: string }
  audio?: { blob: Blob; durationMs: number }
}

export function Practice({ questions, attempts, activeSessions, settings, refresh, setRecording, drafts }: {
  questions: Question[]; attempts: Attempt[]; activeSessions: Session[]; settings: Settings
  refresh: () => Promise<void>; setRecording: (value: boolean) => void; drafts: Map<string, PracticeDraft>
}) {
  const [session, setSession] = useState<Session>()
  const [phase, setPhase] = useState<Phase>('question')
  const phaseRef = useRef<Phase>('question')
  const [status, setStatus] = useState('')
  const [remaining, setRemaining] = useState<number>()
  const [text, setText] = useState('')
  const [original, setOriginal] = useState<{ text: string; modelId: string; revision: string }>()
  const [audio, setAudio] = useState<{ blob: Blob; durationMs: number }>()
  const [url, setUrl] = useState('')
  const [result, setResult] = useState<Attempt>()
  const [manual, setManual] = useState(false)
  const [score, setScore] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [category, setCategory] = useState('')
  const [difficulty, setDifficulty] = useState('')
  const [count, setCount] = useState(10)
  const [availability, setAvailability] = useState('Sprawdzanie dostępności…')
  const op = useRef<AbortController | null>(null)
  const stop = useRef<() => void>(() => {})
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const next = useRef<Session | undefined>(undefined)
  const saving = useRef(false)
  const [pending, setPending] = useState<{ attempt: Attempt; blob?: Blob }>()
  const [conflict, setConflict] = useState(false)
  const [criticalReview, setCriticalReview] = useState<Evaluation>()
  const question = session?.questions[session.index]
  const assessmentTooLong = phase === 'review' && !!question && promptData(question, text).length > assessmentInputLimit
  const canSelfAssess = score !== undefined && Number.isInteger(score) && score >= 1 && score <= 10

  useEffect(() => {
    if (!session || !['review', 'evaluating', 'transcribing'].includes(phase)) return
    if (text || original || audio) drafts.set(session.id, { index: session.index, text, original, audio })
    else drafts.delete(session.id)
  }, [session, phase, drafts, text, original, audio])

  function resume(saved: Session) {
    reset()
    setSession(saved)
    const draft = drafts.get(saved.id)
    if (draft?.index === saved.index) {
      setText(draft.text); setOriginal(draft.original); setAudio(draft.audio)
      phaseRef.current = 'review'; setPhase('review')
    }
  }

  useEffect(() => {
    let current = true
    void gpuReady().then(gpu => {
      if (current) setAvailability(`${gpu ? 'WebGPU dostępne' : 'Brak zgodnego WebGPU · dostępna samoocena'} · ${typeof navigator.mediaDevices?.getUserMedia === 'function' ? 'mikrofon wymaga zgody' : 'mikrofon niedostępny'}`)
    })
    return () => { current = false }
  }, [])

  useEffect(() => () => { op.current?.abort(); clearInterval(timer.current); setRecording(false); models.dispose() }, [setRecording])
  useEffect(() => {
    if (!audio) return
    const objectUrl = URL.createObjectURL(audio.blob)
    setUrl(objectUrl)
    return () => { URL.revokeObjectURL(objectUrl); setUrl('') }
  }, [audio])

  function go(to: Phase) {
    phaseRef.current = transition(phaseRef.current, to)
    setPhase(to)
  }
  function reset() {
    op.current?.abort(); op.current = null
    clearInterval(timer.current)
    setRecording(false); setRemaining(undefined); setStatus(''); setText(''); setOriginal(undefined)
    setAudio(undefined); setManual(false); setResult(undefined); setPending(undefined); setConflict(false); setCriticalReview(undefined)
    setScore(undefined)
    phaseRef.current = 'question'; setPhase('question')
  }
  function begin() {
    if (op.current) return
    const ctl = new AbortController()
    op.current = ctl
    setStatus('')
    return ctl
  }
  const done = (ctl: AbortController) => { if (op.current === ctl) op.current = null }
  const live = (ctl: AbortController) => op.current === ctl && !ctl.signal.aborted
  function countdown(deadline: number, elapsed: () => void) {
    clearInterval(timer.current)
    const update = () => {
      const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
      setRemaining(left)
      if (!left) { clearInterval(timer.current); elapsed() }
    }
    timer.current = setInterval(update, 100)
    update()
  }
  function preparation() {
    if (!session) return
    go('preparing')
    countdown(performance.now() + session.config.prep * 1000, () => { setRemaining(undefined); go('input') })
  }
  async function readQuestion() {
    if (!question) return
    const ctl = begin()
    if (!ctl) return
    go('speaking')
    try { await speak(question.question, settings.voice, ctl.signal); if (live(ctl)) preparation() }
    catch {
      if (live(ctl)) {
        setStatus('Odczyt niedostępny. Zainstaluj polski głos lokalny w ustawieniach urządzenia lub przeczytaj pytanie.')
        go('question')
      }
    } finally { done(ctl) }
  }
  async function capture() {
    if (!question || !session) return
    const ctl = begin()
    if (!ctl) return
    setBusy(true)
    setStatus('Oczekiwanie na mikrofon…')
    try {
      const capture = await record(ctl.signal, session.config.override ?? question.timeSeconds, deadline => {
        if (!live(ctl)) return
        setRecording(true)
        setStatus('Nagrywanie odpowiedzi')
        go('recording')
        countdown(deadline, () => {})
      })
      stop.current = capture.stop
      const recording = await capture.result
      setRecording(false)
      clearInterval(timer.current)
      setRemaining(undefined)
      if (!live(ctl)) return
      setAudio(recording)
      go('transcribing')
      setStatus('Lokalna transkrypcja…')
      const slow = setTimeout(() => { if (live(ctl)) setStatus('Transkrypcja trwa dłużej. Możesz ją anulować.') }, 15000)
      try {
        const pcm = await decodeAudio(recording.blob, ctl.signal)
        const transcribed = await models.transcribe(settings.profile, pcm, ctl.signal, settings.timeout, message => { if (live(ctl)) setStatus(message) })
        if (live(ctl)) {
          setText(transcribed.text)
          setOriginal(transcribed)
          setStatus('Sprawdź i popraw transkrypcję przed oceną.')
        }
      } catch (error) {
        if (live(ctl)) setStatus(modelError(error, 'INFERENCE_FAILED').message)
      } finally { clearTimeout(slow); if (live(ctl)) go('review') }
    } catch (error) {
      if (live(ctl)) {
        if (phaseRef.current === 'recording') go('input')
        setStatus(modelError(error, 'AUDIO_DECODE_FAILED').message)
      }
    } finally {
      if (op.current === ctl) { clearInterval(timer.current); setRemaining(undefined); setRecording(false); setBusy(false); done(ctl) }
    }
  }

  async function persist(value: { attempt: Attempt; blob?: Blob }) {
    if (!session || saving.current) return
    saving.current = true
    setBusy(true)
    setPending(value)
    try {
      const saved = await saveAttempt(session, value.attempt, value.blob)
      next.current = saved.session
      drafts.delete(session.id)
      setCriticalReview(undefined); setPending(undefined); setResult(saved.attempt); setAudio(undefined); setStatus('')
      if (phaseRef.current === 'review' || phaseRef.current === 'evaluating') go('result')
      else { phaseRef.current = 'result'; setPhase('result') }
      await refresh()
    } catch (error) {
      if (error instanceof WriteConflict) {
        setConflict(true)
        setStatus('Inna karta zmieniła sesję. Pobierz bieżącą próbę przed odświeżeniem sesji.')
      } else setStatus(messages.STORAGE_FAILED)
    }
    finally { saving.current = false; setBusy(false) }
  }
  function makeAttempt(status: Attempt['status'], evaluation?: Evaluation): Attempt {
    if (!session || !question) throw new AppError('STORAGE_FAILED')
    const now = new Date().toISOString()
    const base = {
      id: crypto.randomUUID(), sessionId: session.id, questionId: question.id, questionSnapshot: question,
      mode: session.config.mode, status, createdAt: now, updatedAt: now,
    }
    if (status === 'skipped') return { ...base, transcriptEdited: false }
    return {
      ...base, transcriptFinal: text,
      transcriptOriginal: original?.text, transcriptEdited: !!original && text !== original.text,
      sttModelId: original?.modelId, sttModelRevision: original?.revision, evaluation,
      selfScore: status === 'self-assessed' ? score : undefined,
      durationMs: audio?.durationMs, audioId: settings.retainAudio && audio ? crypto.randomUUID() : undefined,
    }
  }
  async function evaluate() {
    if (!question || !text.trim() || busy || assessmentTooLong) return
    const ctl = begin()
    if (!ctl) return
    go('evaluating')
    setStatus('Lokalna ocena odpowiedzi…')
    const slow = setTimeout(() => { if (live(ctl)) setStatus('Ocena trwa dłużej. Możesz ją anulować.') }, 15000)
    try {
      const evaluation = await models.evaluate(settings.profile, question, text, ctl.signal, settings.timeout, message => {
        if (live(ctl)) setStatus(message)
      })
      if (live(ctl)) {
        if (evaluation.assessment.criticalErrors.length) {
          setCriticalReview(evaluation)
          setStatus('Sprawdź, czy cytaty potwierdzają wszystkie wskazane błędy krytyczne.')
        } else {
          const attempt = makeAttempt('evaluated', evaluation)
          await persist({ attempt, blob: audio?.blob })
        }
      }
    } catch (error) {
      if (live(ctl)) { setStatus(modelError(error, 'INFERENCE_FAILED').message); setManual(true) }
    } finally {
      clearTimeout(slow)
      if (live(ctl) && phaseRef.current === 'evaluating') go('review')
      done(ctl)
    }
  }

  function cancel() {
    op.current?.abort()
    op.current = null
    clearInterval(timer.current)
    setRecording(false); setRemaining(undefined); setBusy(false)
    if (phaseRef.current === 'speaking') preparation()
    else if (phaseRef.current === 'evaluating') go('review')
    else if (phaseRef.current === 'transcribing') go('review')
    else if (phaseRef.current === 'recording') go('input')
    else if (phaseRef.current === 'preparing') go('question')
    setStatus('Operacja anulowana.')
  }
  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fd = new FormData(event.currentTarget)
    const config = sessionConfig.safeParse({
      mode: fd.get('mode'), order: fd.get('order'), count, prep: Number(fd.get('prep')),
      override: fd.get('override') ? Number(fd.get('override')) : undefined, category, difficulty,
    })
    if (!config.success) { setStatus('Sprawdź czasy i liczbę pytań.'); return }
    const selected = selectQuestions(questions, attempts, config.data)
    if (!selected.length) { setStatus('Brak pytań dla wybranych filtrów.'); return }
    setBusy(true)
    try {
      const record: Session = { id: crypto.randomUUID(), status: 'active', index: 0, questions: selected, config: config.data, createdAt: new Date().toISOString() }
      await db.sessions.add(record)
      reset(); setSession(record); await refresh()
    } catch { setStatus(messages.STORAGE_FAILED) }
    finally { setBusy(false) }
  }

  async function finish() {
    if (!session || saving.current) return
    if ((phase === 'recording' || phase === 'evaluating' || phase === 'transcribing') && !confirm('Przerwać bieżącą próbę i zakończyć sesję?')) return
    cancel()
    saving.current = true
    setBusy(true)
    try {
      await finishSession(session)
      drafts.delete(session.id)
      reset()
      setSession(undefined)
      await refresh()
      setStatus('Sesja zakończona.')
    } catch (error) {
      if (error instanceof WriteConflict) {
        setConflict(true)
        setStatus('Inna karta zmieniła sesję. Odśwież sesję przed jej zakończeniem.')
      } else setStatus(messages.STORAGE_FAILED)
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  async function reloadSession() {
    if (!session) return
    try {
      const current = await db.sessions.get(session.id)
      await refresh()
      if (current?.status === 'active') resume(current)
      else {
        drafts.delete(session.id)
        reset()
        setSession(undefined)
      }
    } catch { setStatus(messages.STORAGE_FAILED) }
  }

  const pool = questions.filter(q => (!category || category === q.category) && (!difficulty || difficulty === q.difficulty)).length
  if (!session) return <>
    <h1>Trening</h1>
    <Panel title="Konfiguracja sesji">
      <p>{availability}</p>
      <p><a href="#modele">Sprawdź lub przygotuj modele lokalne</a></p>
      {activeSessions.length > 0 && <section>
        <h3>Rozpoczęte sesje</h3>
        <ul className="rows">{activeSessions.map(saved => <li key={saved.id}>
          <div>
            <strong className="question-text">{saved.questions[saved.index].question}</strong>
            <div className="muted">{new Date(saved.createdAt).toLocaleString('pl-PL')} · Pytanie {saved.index + 1} z {saved.questions.length}</div>
          </div>
          <button onClick={() => resume(saved)}>Wznów sesję</button>
        </li>)}</ul>
      </section>}
      {!questions.length && <p>Dodaj pytania w <a href="#bank">banku pytań</a>.</p>}
      <form className="form-grid" onSubmit={start}>
        <label>Kategoria<select value={category} onChange={e => setCategory(e.target.value)}><option value="">Wszystkie</option>{[...new Set(questions.map(q => q.category))].map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Trudność<select value={difficulty} onChange={e => setDifficulty(e.target.value)}><option value="">Wszystkie</option>{Object.entries(difficultyLabels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Kolejność<select name="order"><option value="random">Losowo</option><option value="bank">Kolejność banku</option><option value="repeat">Powtórka trudnych</option></select></label>
        <label>Tryb<select name="mode" aria-label="Tryb"><option value="text">Tekstowy</option><option value="voice">Głosowy</option></select></label>
        <label>Liczba pytań<input type="number" value={count} min={1} max={30} required onChange={e => setCount(Number(e.target.value))}/></label>
        <label>Czas przygotowania (s)<input name="prep" type="number" min={0} max={30} defaultValue={settings.prep} required/></label>
        <label>Czas odpowiedzi (s, opcjonalnie)<input name="override" type="number" min={15} max={180} defaultValue={settings.override} placeholder="Z banku pytań"/></label>
        <p className="wide muted">W sesji: {Math.min(pool, count || 0)} z {pool} dostępnych pytań.</p>
        <button className="primary" disabled={!pool || busy}>Rozpocznij trening</button>
      </form>
      <Notice>{status}</Notice>
    </Panel>
  </>
  if (!question) return null
  return <>
    <h1>Trening</h1>
    <section className="panel">
      <div className="practice-meta"><span>{question.category} · {difficultyLabels[question.difficulty]}</span><span>Pytanie {session.index + 1} z {session.questions.length}</span></div>
      <h2 className="question">{question.question}</h2>
      {remaining !== undefined && <p className={phase === 'recording' ? 'timer recording' : 'timer'} aria-label="Pozostały czas">{remaining} s</p>}
      {phase === 'recording' && remaining !== undefined && remaining <= 10 && <Notice>Zostało 10 sekund lub mniej.</Notice>}
      {phase === 'question' && <div className="actions">
        <button onClick={() => void readQuestion()}>Odczytaj pytanie</button><button className="primary" onClick={preparation}>Przejdź do odpowiedzi</button>
      </div>}
      {phase === 'speaking' && <button onClick={cancel}>Pomiń odczyt</button>}
      {phase === 'preparing' && <p>Przygotuj odpowiedź</p>}
      {phase === 'input' && <div className="actions">
        {session.config.mode === 'voice' && <button className="primary" disabled={busy} onClick={() => void capture()}>Rozpocznij nagrywanie</button>}
        <button disabled={busy} onClick={() => go('review')}>Wpisz odpowiedź</button>
        {busy && <button onClick={cancel}>Anuluj mikrofon</button>}
      </div>}
      {phase === 'recording' && <div className="actions"><button className="primary" onClick={() => stop.current()}>Zakończ nagranie</button><button onClick={cancel}>Anuluj nagranie</button></div>}
      {(phase === 'transcribing' || phase === 'evaluating') && !saving.current && <button onClick={cancel}>Anuluj przetwarzanie</button>}
      {phase === 'review' && <>
        {url && <audio src={url} controls/>}
        <label>Twoja odpowiedź<textarea value={text} disabled={busy || !!pending || !!criticalReview} onChange={e => setText(e.target.value)} rows={7}/></label>
        {assessmentTooLong && <Notice>{messages.CONTEXT_LIMIT} Pełny tekst jest dostępny w polu odpowiedzi.</Notice>}
        <div className="actions">
          <button className="primary" disabled={!text.trim() || assessmentTooLong || busy || !!pending || !!criticalReview} onClick={() => void evaluate()}>Potwierdź i oceń lokalnie</button>
          <button disabled={!text.trim() || busy || !!pending || !!criticalReview} onClick={() => setManual(true)}>Przejdź do samooceny</button>
          <button disabled={busy || !!pending} onClick={() => { drafts.delete(session.id); setCriticalReview(undefined); setAudio(undefined); setText(''); setOriginal(undefined); setManual(false); setScore(undefined); setStatus(''); go('input') }}>Ponów odpowiedź</button>
        </div>
        {criticalReview && !pending && <div className="reference">
          <h3>Sprawdź dowody błędów krytycznych</h3>
          <ul>{criticalReview.assessment.criticalErrors.map(error => <li key={error.criticalErrorId}>
            {question.criticalErrors[Number(error.criticalErrorId.slice(1)) - 1]} · <q>{error.quote}</q>
          </li>)}</ul>
          <p>Potwierdzenie wszystkich dowodów może ograniczyć ocenę do 4/10.</p>
          <button onClick={() => {
            const evaluation = { ...criticalReview, ...scoreAssessment(criticalReview.assessment, true), criticalEvidenceConfirmed: true }
            void persist({ attempt: makeAttempt('evaluated', evaluation), blob: audio?.blob })
          }}>Potwierdź wszystkie dowody i zapisz</button>
          <button onClick={() => { setCriticalReview(undefined); setManual(true); setStatus('Możesz zapisać samoocenę albo ponowić ocenę lokalną.') }}>Dowody nie potwierdzają błędów</button>
        </div>}
        {manual && !criticalReview && <>
          <Reference question={question}/>
          <div className="actions"><label>Samoocena (1–10)<input type="number" min={1} max={10} value={score ?? ''} onChange={e => setScore(e.target.value === '' ? undefined : e.target.valueAsNumber)}/></label>
            <button disabled={!text.trim() || !canSelfAssess || busy || !!pending} onClick={() => {
              const attempt = makeAttempt('self-assessed')
              void persist({ attempt, blob: audio?.blob })
            }}>Zapisz samoocenę</button></div>
        </>}
      </>}
      {(pending || conflict) && <div className="actions">
        {pending && <button disabled={busy || conflict} onClick={() => void persist(pending)}>Ponów zapis</button>}
        {conflict && <button onClick={() => void reloadSession()}>Odśwież sesję</button>}
        {(pending || (conflict && text)) && <button onClick={() => {
          const attempt = pending?.attempt ?? makeAttempt('draft')
          download(JSON.stringify(attempt, null, 2), 'proba.json', 'application/json')
        }}>Pobierz bieżącą próbę</button>}
      </div>}
      {result && phase === 'result' && <>
        <Result attempt={result}/>
        <button className="primary" onClick={() => {
          const saved = next.current
          reset()
          setSession(saved?.status === 'active' ? saved : undefined)
          if (saved?.status === 'completed') setStatus('Sesja zakończona.')
        }}>{next.current?.status === 'active' ? 'Następne pytanie' : 'Zakończ trening'}</button>
      </>}
      <Notice>{status}</Notice>
      {!result && <div className="actions footer-actions">
        {['question','input','review'].includes(phase) && <button disabled={busy || !!pending || !!criticalReview} onClick={() => void persist({ attempt: makeAttempt('skipped') })}>Pomiń pytanie</button>}
        <button disabled={saving.current} onClick={() => void finish()}>Zakończ wcześniej</button>
      </div>}
    </section>
  </>
}
