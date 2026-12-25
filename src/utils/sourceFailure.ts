const REASONS: [RegExp, string][] = [
  [/not configured/i, 'Na serveru chybí přístupový klíč.'],
  [/timeout|timed out|aborted/i, 'Zdroj neodpověděl včas.'],
  [/\b429\b|limit|quota|too many/i, 'Zdroj odmítl další dotazy, limit je vyčerpaný.'],
  [/\b40[13]\b|unauthori[sz]ed|forbidden|api key/i, 'Zdroj odmítl přístup.'],
]

/**
 * Why a source is missing, in Czech. Its error comes from the provider, from Node or from one of our thirty handlers,
 * mostly in English and for a log. Czech ones pass; capitals do not tell, because of "ČHMÚ".
 */
export function sourceFailure(error: string) {
  if (/[ěščřžýáíéúůťďňó]/.test(error)) return error
  return REASONS.find(([pattern]) => pattern.test(error))?.[1] ?? 'Zdroj teď není dostupný.'
}
