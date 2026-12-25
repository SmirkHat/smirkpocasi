const LAYER = 'pointer-events-none absolute inset-0';
const STARS = [
  [12, 22, 1.2], [23, 9, 0.8], [34, 30, 0.9], [46, 13, 1.3], [57, 26, 0.8], [66, 7, 1], [78, 33, 1.2], [88, 16, 0.8],
]
  .map(([x, y, r]) => `radial-gradient(circle ${r}px at ${x}% ${y}%, #fff 60%, transparent)`)
  .join(', ');

/** Stands in for the photo of a place that has none: today's sky over a country of hills. `night` runs from 0 to 1. */
export function HeroLandscape({ clear, night }: { clear: boolean; night: number }) {
  return (
    <div aria-hidden="true" className={`${LAYER} z-0`}>
      <div className={LAYER} style={{ backgroundImage: clear ? 'linear-gradient(#3b7dbb, #b4d3e6 80%)' : 'linear-gradient(#5a6874, #aab4bb 80%)' }} />
      <div
        className={LAYER}
        style={{ opacity: night, backgroundImage: clear ? `${STARS}, linear-gradient(#080e25, #2c3c69 80%)` : 'linear-gradient(#10141d, #39434f 80%)' }}
      />
      <svg className="absolute inset-x-0 bottom-0 h-3/5 w-full" viewBox="0 0 400 130" preserveAspectRatio="xMidYMax slice">
        <path fill="#6d8f8c" d="M0 62C40 40 78 34 112 48s52 14 84-6 74-26 112-4 60 20 92 4v88H0Z" />
        <path fill="#4c7268" d="M0 84c46-18 82-12 122 0s78 2 116-14 104-16 162 10v50H0Z" />
        <path fill="#4c7268" d="M243 70v-9l2-3 1-7 1 7 2 3v3h9v8Z" />
        <path fill="#34544b" d="M0 104c60-14 110-10 160 2s120-10 240-8v32H0Z" />
      </svg>
      <div className={`${LAYER} bg-[#070c22]`} style={{ opacity: night * 0.55 }} />
    </div>
  );
}
