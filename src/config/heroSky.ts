/** The sky around a place on a grid of one-kilometre squares with the place in the middle, rows from the north. */
export const SKY_GRID = { columns: 96, rows: 32 }

export type HeroSky = {
  /** One byte for each square in base64, from 0 for clear to 255 for dense cloud. Null where no satellite looks. */
  clouds: string | null
  /** The same for the strength of the radar echo that reaches the ground. */
  rain: string | null
  /** Whether lightning struck nearby a moment ago. Null where nobody watches. */
  flashes: boolean | null
  radar: 'ČHMÚ' | 'LibreWXR' | null
}
