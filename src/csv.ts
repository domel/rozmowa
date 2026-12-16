import Papa from 'papaparse'
import { questionSchema, type Question } from './domain'

const columns = 'id category question reference_answer required_concepts optional_concepts critical_errors difficulty time_seconds source as_of language'.split(' ')
const list = (value: string) => value.split('|').map(s => s.trim()).filter(Boolean)
export const csvLimit = 5 * 1024 * 1024

export function parseCsv(contents: string, delimiter = '') {
  if (new TextEncoder().encode(contents).length > csvLimit) throw new Error('Plik CSV przekracza 5 MiB.')
  if (!delimiter) {
    const detected = Papa.parse<string[]>(contents, {
      preview: 1, delimitersToGuess: [';', ','], skipEmptyLines: 'greedy',
    })
    if (detected.errors.some(e => e.code === 'UndetectableDelimiter')) throw new Error('Wybierz separator pliku CSV.')
    delimiter = detected.meta.delimiter
  }
  // Papa Parse numbers quote errors before it filters empty rows.
  const { data, errors, meta } = Papa.parse<string[]>(contents, { delimiter })
  const invalid = new Set(errors.filter(e => e.type === 'Quotes').map(e => e.row))
  const records = data.map((row, index) => ({ row, malformed: invalid.has(index) }))
    .filter(({ row, malformed }) => malformed || row.some(cell => cell.trim()))
  const header = records.shift()
  const headers = header?.row.map(h => h.trim()) ?? []
  if (header?.malformed) throw new Error('Niepoprawne cytowanie nagłówka CSV.')
  if (!headers.includes('question') || !headers.includes('reference_answer') || new Set(headers).size !== headers.length) {
    throw new Error('Sprawdź nagłówki question i reference_answer oraz ich unikalność.')
  }
  if (records.length > 5000) throw new Error('Plik zawiera więcej niż 5000 rekordów.')
  const seen = new Set<string>()
  const questions: Question[] = []
  const issues: string[] = []
  const now = new Date().toISOString()
  records.forEach(({ row, malformed }, i) => {
    const get = (key: string) => row[headers.indexOf(key)]?.trim() ?? ''
    const id = get('id') || crypto.randomUUID()
    const parsed = questionSchema.safeParse({
      id, question: get('question'), referenceAnswer: get('reference_answer'), revision: 1,
      category: get('category') || 'Ogólne', difficulty: get('difficulty') || 'medium',
      requiredConcepts: list(get('required_concepts')), optionalConcepts: list(get('optional_concepts')),
      criticalErrors: list(get('critical_errors')), language: get('language') || 'pl',
      timeSeconds: get('time_seconds') && !/^\d+$/.test(get('time_seconds')) ? NaN : Number(get('time_seconds') || 90),
      source: get('source') || undefined, asOf: get('as_of') || undefined, createdAt: now, updatedAt: now,
    })
    const reason = (malformed ? 'Niepoprawne cytowanie CSV.' : '') || (row.length !== headers.length ? 'Nieprawidłowa liczba kolumn.' : '') ||
      (seen.has(id) ? 'Powtórzone ID.' : '') ||
      (!parsed.success ? `Nieprawidłowe pola: ${parsed.error.issues.map(issue => issue.path.join('.')).join(', ')}.` : '')
    seen.add(id)
    if (reason) issues.push(`Rekord ${i+1}: ${reason}`)
    else if (parsed.success) questions.push(parsed.data)
  })
  return { questions, issues, unknown: headers.filter(h => !columns.includes(h)), delimiter: meta.delimiter }
}

export function exportHistoryCsv(rows: { date: string; question: string; score: number | ''; source: string }[]) {
  return Papa.unparse(rows, { escapeFormulae: true })
}
