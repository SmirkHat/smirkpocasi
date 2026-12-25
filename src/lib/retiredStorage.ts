/** What earlier versions saved and nothing reads any more. The river and radar lists took hundreds of kilobytes. */
const RETIRED_KEYS = [
  'smirkpocasi:chmi-radar-frames-v5',
  'smirkpocasi:chmi-radar-frames-v6',
  'smirkpocasi:last-consensus:v16',
  'smirkpocasi:last-home:v1',
  'smirkpocasi:last-hydro-v7',
  'smirkpocasi:last-hydro-v8',
  'smirkpocasi:last-hydro-v9',
  'smirkpocasi:last-marine-v2',
  'smirkpocasi:last-marine-v3',
  'smirkpocasi:last-weather',
  'smirkpocasi:librewxr-frames-v1',
  'smirkpocasi:librewxr-frames-v2',
  'smirkpocasi:palettes',
  'smirkpocasi:place-theme',
  'smirkpocasi:rainviewer-frames-v7',
]

export function removeRetiredStorage() {
  try {
    for (const key of RETIRED_KEYS) localStorage.removeItem(key)
  } catch {
    // Blocked storage holds nothing to remove.
  }
}
