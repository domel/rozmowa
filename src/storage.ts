import Dexie, { type EntityTable } from 'dexie'
import { z } from 'zod'
import { attemptSchema, date, defaults, questionSchema, scoreAssessment, sessionSchema, settingsSchema, validateAssessment, type Attempt, type Question, type Session, type Settings } from './domain'

interface AudioRecord { id: string; attemptId: string; blob: Blob; mimeType: string }
const questionBankSetup = { id: 'initial-question-bank' } as const

function stripSkippedAnswer(attempt: Attempt) {
  if (attempt.status !== 'skipped') return attempt
  const clean = { ...attempt }
  delete clean.transcriptOriginal
  delete clean.transcriptFinal
  delete clean.audioId
  delete clean.durationMs
  delete clean.sttModelId
  delete clean.sttModelRevision
  clean.transcriptEdited = false
  return clean
}

export class TrainerDb extends Dexie {
  questions!: EntityTable<Question, 'id'>
  sessions!: EntityTable<Session, 'id'>
  attempts!: EntityTable<Attempt, 'id'>
  audio!: EntityTable<AudioRecord, 'id'>
  settings!: EntityTable<Settings, 'id'>
  setup!: EntityTable<typeof questionBankSetup, 'id'>
  constructor(name = 'interview-trainer') {
    super(name)
    this.version(1).stores({
      questions: 'id, category, difficulty, updatedAt', sessions: 'id, status, createdAt',
      attempts: 'id, sessionId, status, createdAt, questionId', audio: 'id, attemptId', settings: 'id',
    })
    this.version(2).stores({ questions: 'id, category, difficulty, updatedAt, position' }).upgrade(async transaction => {
      const questions = transaction.table<Question>('questions')
      const existing = await questions.toArray()
      await questions.bulkPut(existing.map((q, position) => ({ ...q, position })))
    })
    this.version(3).stores({}).upgrade(async transaction => {
      const skipped = transaction.table<Attempt>('attempts').where('status').equals('skipped')
      const ids = await skipped.primaryKeys()
      if (ids.length) {
        await transaction.table<AudioRecord>('audio').where('attemptId').anyOf(ids).delete()
        await skipped.modify((attempt, context) => { context.value = stripSkippedAnswer(attempt) })
      }
    })
    this.version(4).stores({ setup: 'id' })
  }
}
export const db = new TrainerDb()

export function initializeQuestionBank(load: () => Question[], store = db) {
  return store.transaction('rw', store.questions, store.setup, async () => {
    if (await store.setup.get(questionBankSetup.id)) return
    if (!(await store.questions.count())) {
      await store.questions.bulkAdd(load().map((question, position) => ({
        ...question, position, instanceId: crypto.randomUUID(),
      })))
    }
    await store.setup.add(questionBankSetup)
  })
}

export class WriteConflict extends Error {
  constructor() { super('Dane zmieniły się w innej karcie.') }
}

export function importQuestions(questions: Question[], overwrite: boolean, store = db) {
  return store.transaction('rw', store.questions, async () => {
    let added = 0, replaced = 0, skipped = 0
    let position = (await store.questions.orderBy('position').last())?.position ?? -1
    for (const q of questions) {
      const current = await store.questions.get(q.id)
      if (!current) {
        await store.questions.add({ ...q, instanceId: crypto.randomUUID(), position: ++position })
        added++
      } else if (overwrite) {
        await store.questions.put({
          ...q, instanceId: current.instanceId, position: current.position, revision: current.revision + 1,
          createdAt: current.createdAt, updatedAt: new Date().toISOString(),
        })
        replaced++
      } else skipped++
    }
    return { added, replaced, skipped }
  })
}

async function requireCurrentQuestion(expected: Question, store: TrainerDb) {
  const current = await store.questions.get(expected.id)
  if (!current || current.revision !== expected.revision || current.instanceId !== expected.instanceId ||
      current.createdAt !== expected.createdAt || current.updatedAt !== expected.updatedAt ||
      JSON.stringify(questionSchema.parse(current)) !== JSON.stringify(questionSchema.parse(expected))) {
    throw new WriteConflict()
  }
  return current
}

export function editQuestion(question: Question, expected: Question) {
  return db.transaction('rw', db.questions, async () => {
    const current = await requireCurrentQuestion(expected, db)
    await db.questions.put({ ...question, position: current.position, revision: current.revision + 1 })
  })
}

export function deleteQuestion(expected: Question, store = db) {
  return store.transaction('rw', store.questions, async () => {
    await requireCurrentQuestion(expected, store)
    await store.questions.delete(expected.id)
  })
}

export function saveSettings(next: Settings, expected: Settings, retentionConfirmed: boolean, store = db) {
  return store.transaction('rw', store.settings, async () => {
    const current = await store.settings.get('preferences') ?? defaults
    if (JSON.stringify(settingsSchema.parse(current)) !== JSON.stringify(settingsSchema.parse(expected)) ||
        (next.retainAudio && !current.retainAudio && !retentionConfirmed)) throw new WriteConflict()
    await store.settings.put(next)
  })
}

async function requireCurrentSession(expected: Session, store: TrainerDb) {
  const current = await store.sessions.get(expected.id)
  if (!current || current.status !== 'active' || current.index !== expected.index ||
      current.createdAt !== expected.createdAt) throw new WriteConflict()
  return current
}

export function finishSession(expected: Session, store = db) {
  return store.transaction('rw', store.sessions, async () => {
    const current = await requireCurrentSession(expected, store)
    await store.sessions.update(current.id, { status: 'completed' })
  })
}

export function saveAttempt(session: Session, attempt: Attempt, blob?: Blob, store = db) {
  return store.transaction('rw', store.sessions, store.attempts, store.audio, store.settings, async () => {
    const current = await requireCurrentSession(session, store)
    const question = current.questions[current.index]
    const answer = stripSkippedAnswer(attempt)
    if (JSON.stringify(question) !== JSON.stringify(attempt.questionSnapshot) ||
        attempt.sessionId !== current.id || attempt.mode !== current.config.mode ||
        (answer.audioId && !blob)) throw new Error('Dane próby nie pasują do bieżącej sesji.')
    const next = current.index + 1
    const saved = { ...current, index: next, status: next === current.questions.length ? 'completed' : 'active' } as const
    const retainAudio = answer.audioId && (await store.settings.get('preferences'))?.retainAudio
    const savedAttempt = attemptSchema.parse({ ...answer, ...(retainAudio ? {} : { audioId: undefined }) })
    if (blob && savedAttempt.audioId) {
      await store.audio.add({ id: savedAttempt.audioId, attemptId: savedAttempt.id, blob, mimeType: blob.type })
    }
    await store.attempts.add(savedAttempt)
    await store.sessions.put(saved)
    return { session: saved, attempt: savedAttempt }
  })
}

export function deleteAttempts(id?: string) {
  return db.transaction('rw', db.attempts, db.audio, async () => {
    if (id) {
      await db.audio.where('attemptId').equals(id).delete()
      await db.attempts.delete(id)
    } else {
      await db.audio.clear()
      await db.attempts.clear()
    }
  })
}
export function resetData() {
  return db.transaction('rw', db.tables, () => clearPersonalData(db))
}

async function clearPersonalData(store: TrainerDb) {
  for (const table of [store.questions, store.sessions, store.attempts, store.audio, store.settings]) await table.clear()
  await store.setup.put(questionBankSetup)
}

export const backupMaxBytes = 50 * 1024 * 1024
export class BackupLimitError extends Error {}
export const backupSizeMessage = 'Kopia przekracza 50 MiB.'
const backupRecordLimits = { questions: 20000, sessions: 20000, attempts: 100000 } as const
const backupSchema = z.strictObject({
  version: z.literal(1), exportedAt: date, questions: z.array(questionSchema).max(backupRecordLimits.questions),
  sessions: z.array(sessionSchema).max(backupRecordLimits.sessions),
  attempts: z.array(attemptSchema).max(backupRecordLimits.attempts), settings: settingsSchema,
})
type Backup = z.infer<typeof backupSchema>
export function parseBackup(text: string): Backup {
  if (new Blob([text]).size > backupMaxBytes) throw new BackupLimitError(backupSizeMessage)
  const b = backupSchema.parse(JSON.parse(text))
  for (const group of [b.questions, b.sessions, b.attempts]) {
    if (new Set(group.map(row => row.id)).size !== group.length) throw new Error('Kopia zawiera powtórzone identyfikatory.')
  }
  const sessions = new Map(b.sessions.map(s => [s.id, s]))
  const attempted = new Map<string, Set<string>>()
  b.attempts = b.attempts.map(entry => {
    const a = stripSkippedAnswer(entry)
    const session = sessions.get(a.sessionId)
    const questions = attempted.get(a.sessionId) ?? new Set<string>()
    if (!session || session.config.mode !== a.mode || questions.has(a.questionId) ||
        !session.questions.slice(0, session.index).some(q => JSON.stringify(q) === JSON.stringify(a.questionSnapshot))) {
      throw new Error('Próba w kopii nie odpowiada postępowi sesji albo występuje więcej niż raz.')
    }
    questions.add(a.questionId)
    attempted.set(a.sessionId, questions)
    delete a.audioId
    if (a.evaluation) {
      const legacy = a.evaluation.rubricVersion === 'rubric-v1'
      const assessment = validateAssessment(a.evaluation.assessment, a.questionSnapshot, a.transcriptFinal ?? '', legacy)
      const confirmed = legacy ? assessment.criticalErrors.length > 0 : a.evaluation.criticalEvidenceConfirmed
      a.evaluation = { ...a.evaluation, ...scoreAssessment(assessment, confirmed) }
    }
    return a
  })
  return b
}
export function exportBackup() {
  return db.transaction('r', db.questions, db.sessions, db.attempts, db.settings, async (): Promise<Backup> => {
    const attempts = (await db.attempts.toArray()).map(stripSkippedAnswer)
    for (const a of attempts) delete a.audioId
    return { version: 1, exportedAt: new Date().toISOString(), questions: await db.questions.toArray(),
      sessions: await db.sessions.toArray(), attempts, settings: await db.settings.get('preferences') ?? defaults }
  })
}
export function serializeBackup(backup: Backup) {
  for (const key of ['questions', 'sessions', 'attempts'] as const) {
    if (backup[key].length > backupRecordLimits[key]) {
      throw new BackupLimitError('Dane przekraczają limit liczby rekordów w jednej kopii.')
    }
  }
  const text = JSON.stringify(backup)
  if (new Blob([text]).size > backupMaxBytes) throw new BackupLimitError(backupSizeMessage)
  return text
}

export function restoreBackup(backup: Backup, audioRetentionConfirmed = false, store = db) {
  return store.transaction('rw', store.tables, async () => {
    await clearPersonalData(store)
    await store.questions.bulkAdd(backup.questions)
    await store.sessions.bulkAdd(backup.sessions)
    await store.attempts.bulkAdd(backup.attempts)
    await store.settings.put({
      ...backup.settings, retainAudio: backup.settings.retainAudio && audioRetentionConfirmed,
    })
  })
}
