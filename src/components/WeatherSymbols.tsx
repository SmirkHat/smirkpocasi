import type { ComponentProps } from 'react'
import { icons, INK, LIGHT, RAIN } from './WeatherIcons'

type Props = ComponentProps<'svg'>

function SymbolFrame(props: Props) {
  return <svg viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...props} />
}

export function IconAlertTriangleFilled(props: Props) {
  return (
    <SymbolFrame fill="currentColor" {...props}>
      <path d="M9.8 4.25a2.55 2.55 0 0 1 4.4 0l7.35 12.8A2.55 2.55 0 0 1 19.35 21H4.65a2.55 2.55 0 0 1-2.2-3.95Z" />
      <path d="M12 8.5v4.6M12 16.65v.1" strokeWidth="2.3" />
    </SymbolFrame>
  )
}

export function IconUmbrellaFilled(props: Props) {
  return (
    <SymbolFrame {...props}>
      <path d="M12 2v17c0 3.4 5 3.4 5 0" strokeWidth="3.3" />
      <path d="M12 13v6c0 3.4 5 3.4 5 0" stroke={LIGHT} strokeWidth="1.15" />
      <path d="M1.5 13a10.5 10 0 0 1 21 0q-3.5-2.8-7 0-3.5-2.8-7 0-3.5-2.8-7 0Z" fill={RAIN} />
      <path d="M8.5 13q.2-7.3 3.5-10 3.3 2.7 3.5 10-3.5-2.8-7 0Z" fill="#ade7ff" strokeWidth="1.2" />
    </SymbolFrame>
  )
}

export function IconUmbrellaOff(props: Props) {
  return (
    <SymbolFrame {...props}>
      <IconUmbrellaFilled />
      <path d="M3 3l18 18" strokeWidth="4" />
      <path d="M3 3l18 18" stroke="white" strokeWidth="1.8" />
    </SymbolFrame>
  )
}

export function IconBoltFilled(props: Props) {
  return <SymbolFrame {...props}><path fill="#ffd23f" d="m13.7 1-10 13.2h6.2L8.3 23l12-14H14Z" /></SymbolFrame>
}

export function IconRipple(props: Props) {
  const waves = 'M2.5 7q3.2 2.6 6.4 0t6.4 0 6.2 0M2.5 12q3.2 2.6 6.4 0t6.4 0 6.2 0M2.5 17q3.2 2.6 6.4 0t6.4 0 6.2 0'
  return (
    <SymbolFrame {...props}>
      <path d={waves} strokeWidth="4.3" />
      <path d={waves} stroke={RAIN} strokeWidth="2.1" />
    </SymbolFrame>
  )
}

export function IconMountainFilled(props: Props) {
  return (
    <SymbolFrame {...props}>
      <path fill="#93a4b3" d="m1 20 9-17 5.5 9.5L18 9l5 11Z" />
      <path fill="white" d="m5.9 10.8 4.1-7.8 4.45 7.7-3 1.8-2.3-2.7-2 2Z" strokeWidth="1.2" />
    </SymbolFrame>
  )
}

export function IconSeedlingFilled(props: Props) {
  return (
    <SymbolFrame {...props}>
      <path fill="#84d493" d="M12 15Q10 3 22 3q.6 11.6-10 12Z" />
      <path fill="#b9e488" d="M12 16Q.7 17.4 2 6.5 12 5.5 12 16Z" />
      <path d="M12 21v-6l4.8-5.9m-4.8 7-5-5" />
    </SymbolFrame>
  )
}

export function IconSnowflake(props: Props) {
  const flake = 'M12 2v20M8.7 4.8 12 8l3.3-3.2M8.7 19.2 12 16l3.3 3.2'
  return (
    <SymbolFrame {...props}>
      {[INK, '#ccf3ff'].map((stroke, layer) => (
        <g key={stroke} stroke={stroke} strokeWidth={layer ? 1.7 : 3.8}>
          {[0, 60, 120].map((angle) => <path key={angle} d={flake} transform={`rotate(${angle} 12 12)`} />)}
        </g>
      ))}
    </SymbolFrame>
  )
}

export function IconSunFilled(props: Props) {
  return <icons.clear {...props} />
}

export function IconTemperatureFilled(props: Props) {
  return (
    <SymbolFrame {...props}>
      <path d="M7.5 12V5a3.5 3.5 0 0 1 7 0v7a5.8 5.8 0 1 1-7 0Z" fill={LIGHT} />
      <path stroke="#ff754d" strokeWidth="3" d="M11 7.5V17" />
      <circle cx="11" cy="16.8" r="3.3" fill="#ff754d" stroke="none" />
      <path d="M17.5 5h3m-3 4H19" />
    </SymbolFrame>
  )
}

export function IconCarFilled(props: Props) {
  return (
    <SymbolFrame {...props}>
      <path d="M5 17v3m14-3v3" strokeWidth="4" />
      <path d="m4 10 2-5q.4-1 1.8-1h8.4Q17.6 4 18 5l2 5" fill="#c6edff" />
      <rect x="2" y="10" width="20" height="8" rx="3" fill="#75b9f1" />
      <path d="M5.5 13.7h2M16.5 13.7h2" stroke="white" strokeWidth="2" />
    </SymbolFrame>
  )
}
