import csv from '../public/examples/bialystok.pl.csv?raw'
import { parseCsv } from './csv'

export const bialystokCsv = csv

export function builtInQuestions() {
  const parsed = parseCsv(bialystokCsv, ';')
  if (parsed.questions.length !== 100 || parsed.issues.length || parsed.unknown.length) {
    throw new Error('Zestaw Białystok powinien zawierać 100 poprawnych pytań.')
  }
  return parsed.questions
}
