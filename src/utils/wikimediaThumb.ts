const WIKIMEDIA_FILE =
  /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/([^/]+)\/(?:thumb\/)?([0-9a-f]\/[0-9a-f]{2})\/([^/?#]+\.(?:jpe?g|png|webp))/i

// Wikimedia only renders thumbnails at its standard steps; other widths are refused.
const PHOTO_WIDTHS = [500, 960, 1280]

/** Phones have three pixels per point, but nobody sees more than two of them in a photo. */
export const PHOTO_SIZES = '(min-width: 1152px) 443px, (max-width: 640px) 70vw, 100vw'

type PlaceImage = { imageUrl?: string | null; width?: number }

function thumbnailUrl(imageUrl: string, width: number) {
  const match = WIKIMEDIA_FILE.exec(imageUrl)
  if (!match) return null
  const [, project, hash, file] = match
  return `https://thumb.wikimedia.org/wikipedia/${project}/thumb/${hash}/${file}/${width}px-${file}`
}

/** Unscaled originals reach 12 MB, so a phone must never download one for a 400 px wide picture. */
export function photoSources(image: PlaceImage) {
  const src = image.imageUrl ?? ''
  const originalWidth = image.width ?? 0
  const candidates = PHOTO_WIDTHS.filter((width) => width < originalWidth).flatMap((width) => {
    const url = thumbnailUrl(src, width)
    return url ? [`${url} ${width}w`] : []
  })
  return { src, srcSet: candidates.length ? candidates.join(', ') : undefined }
}
