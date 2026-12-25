import { useState } from 'react'
import { useNearViewport } from '../hooks/useNearViewport'
import { usePlaceImage } from '../hooks/usePlaceImage'
import { PHOTO_SIZES, photoSources } from '../utils/wikimediaThumb'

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

/** A photo of the place. The last thing on the page, and nothing of it is asked for before somebody scrolls near. */
export function PlacePhoto({ location }: { location: any }) {
  const [ref, near] = useNearViewport()
  const image = usePlaceImage(near ? location : null)
  const [thumbnailFailed, setThumbnailFailed] = useState(false)
  const { src, srcSet } = photoSources(image ?? {})

  return (
    <figure ref={ref} className={image === null ? 'hidden' : 'overflow-hidden bg-card sm:rounded-2xl'}>
      <div className="aspect-[16/10]">
        {image ? (
          <img
            key={src}
            // Before src: React sets attributes in this order, and some browsers start fetching on src.
            sizes={PHOTO_SIZES}
            srcSet={thumbnailFailed ? undefined : srcSet}
            src={src}
            alt={`Fotografie místa: ${location.name}`}
            decoding="async"
            onError={() => setThumbnailFailed(true)}
            className="size-full object-cover"
          />
        ) : null}
      </div>
      <figcaption className="px-4 py-2.5 text-xs text-muted-foreground sm:px-6">
        {image ? (
          <a href={image.pageUrl || image.fileUrl} rel="noreferrer" target="_blank" className="underline underline-offset-2">
            Foto: {photoCredit(image)}
          </a>
        ) : (
          '\u00a0'
        )}
      </figcaption>
    </figure>
  )
}
