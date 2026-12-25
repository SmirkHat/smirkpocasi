import { expect, it } from 'vitest'
import { mapPoint } from './radarMap'

// The corners of the picture are shared with the radar page. Were they ever cut down to the map alone, every place
// would silently read the rain of another one.
it.each([
  ['Praha', 50.075, 14.438, { col: 226, row: 156 }],
  ['Jablunkov near the eastern border', 49.577, 18.765, { col: 536, row: 211 }],
  ['Aš near the western border', 50.224, 12.195, { col: 66, row: 139 }],
])('finds %s in the ČHMÚ picture', (_name, lat, lon, point) => {
  expect(mapPoint(lat, lon)).toEqual(point)
})
