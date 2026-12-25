/** The server's own text is often English and written for a log, so the page names only the number. */
export function badAnswer(response: Pick<Response, 'status'>) {
  return new Error(`Server odpověděl chybou ${response.status}.`)
}

/** What to show when loading fails. Browsers describe that in English and differently from each other. */
export function failureMessage(error: unknown) {
  if (error instanceof TypeError) return 'Server není dostupný, nejspíš chybí připojení k internetu.'
  if (error instanceof SyntaxError) return 'Server poslal nečitelnou odpověď.'
  if (error instanceof DOMException) return 'Server neodpověděl včas.'
  return error instanceof Error ? error.message : 'Načtení se nepodařilo.'
}
