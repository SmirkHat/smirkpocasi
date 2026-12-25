import { describe, expect, it } from 'vitest'
import { photoSources } from './wikimediaThumb'

const THUMB = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Brno_(hrad).jpg/1920px-Brno_(hrad).jpg?utm_source=x'
const ORIGINAL = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Brno.PNG'

describe('photoSources', () => {
  it('offers only widths smaller than the original', () => {
    const { src, srcSet } = photoSources({ imageUrl: THUMB, width: 1500 })
    expect(src).toBe(THUMB)
    expect(srcSet).toBe(
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Brno_(hrad).jpg/500px-Brno_(hrad).jpg 500w, ' +
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Brno_(hrad).jpg/960px-Brno_(hrad).jpg 960w, ' +
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Brno_(hrad).jpg/1280px-Brno_(hrad).jpg 1280w',
    )
  })

  it('turns an unscaled original into thumbnails', () => {
    expect(photoSources({ imageUrl: ORIGINAL, width: 6000 }).srcSet).toContain(
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Brno.PNG/960px-Brno.PNG 960w',
    )
  })

  it('leaves images from other hosts, or of unknown size, alone', () => {
    expect(photoSources({ imageUrl: 'https://example.com/a.jpg', width: 4000 }).srcSet).toBeUndefined()
    expect(photoSources({ imageUrl: THUMB }).srcSet).toBeUndefined()
  })
})
