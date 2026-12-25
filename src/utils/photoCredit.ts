export function cleanPhotoAuthor(raw: string) {
  return raw
    .replace(/\bno machine-readable author provided\.?/gi, '')
    .replace(/\bassumed\s*\(based on copyright claims\)\.?/gi, '')
    .replace(/~commonswiki\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;–—-]+|[\s.,;–—-]+$/g, '')
    .trim()
}

export function photoCredit(image: { author?: string | null; title?: string | null; license?: string | null; source?: string | null }) {
  const author = cleanPhotoAuthor(String(image.author || '')) || cleanPhotoAuthor(String(image.title || ''))
  return [author, image.license || image.source].filter(Boolean).join(', ')
}
