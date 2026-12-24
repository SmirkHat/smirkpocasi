import { describe, expect, it } from 'vitest'
import { visitorIp } from './visitorIp'

const VISITOR = '85.70.1.1'
const EDGE = '162.158.86.1'
const FAKE = '8.8.8.8'

describe('visitorIp', () => {
  it.each([
    ['Cloudflare, then a proxy that overwrites the chain', { 'x-forwarded-for': EDGE, 'x-real-ip': EDGE, 'cf-connecting-ip': VISITOR }],
    ['Cloudflare, then a proxy that appends to the chain', { 'x-forwarded-for': `${VISITOR}, ${EDGE}`, 'cf-connecting-ip': VISITOR }],
    ['the same chain without the Cloudflare header', { 'x-forwarded-for': `${VISITOR}, ${EDGE}, 172.18.0.1` }],
    ['Cloudflare, then Docker hiding the caller', { 'x-forwarded-for': '10.0.0.2', 'cf-connecting-ip': VISITOR }],
    ['Vercel or a single proxy', { 'x-forwarded-for': VISITOR }],
    ['a proxy that only sends X-Real-IP', { 'x-real-ip': VISITOR }],
  ])('finds the visitor behind %s', (_name, headers) => {
    expect(visitorIp(headers)).toBe(VISITOR)
  })

  it('knows nobody on plain Node without a proxy', () => {
    expect(visitorIp({})).toBe('')
    expect(visitorIp(undefined)).toBe('')
  })

  it.each([
    ['a chain started by the visitor, through Cloudflare', { 'x-forwarded-for': `${FAKE}, ${VISITOR}, ${EDGE}`, 'cf-connecting-ip': VISITOR }],
    ['a chain started by the visitor, straight to our proxy', { 'x-forwarded-for': `${FAKE}, ${VISITOR}` }],
    ['a Cloudflare header sent straight to our proxy', { 'x-forwarded-for': VISITOR, 'cf-connecting-ip': FAKE }],
    ['a made-up edge at the start of the chain', { 'x-forwarded-for': `${EDGE}, ${VISITOR}`, 'cf-connecting-ip': FAKE }],
  ])('is not fooled by %s', (_name, headers) => {
    expect(visitorIp(headers)).toBe(VISITOR)
  })

  it('returns nothing rather than an edge, a private or a malformed address', () => {
    expect(visitorIp({ 'x-forwarded-for': '172.71.250.1' })).toBe('')
    expect(visitorIp({ 'x-forwarded-for': '2a06:98c5::1', 'cf-connecting-ip': '172.18.0.1' })).toBe('')
    expect(visitorIp({ 'x-forwarded-for': 'unknown, 999.1.1.1, 100.64.0.9, fe80::1%eth0, ::1' })).toBe('')
  })

  it('reads IPv6, mapped IPv4 and addresses with a port', () => {
    expect(visitorIp({ 'x-forwarded-for': '2606:4700:10::1', 'cf-connecting-ip': '2a00:1028:83a0::5' })).toBe('2a00:1028:83a0::5')
    expect(visitorIp({ 'x-forwarded-for': `::ffff:${VISITOR}` })).toBe(VISITOR)
    expect(visitorIp({ 'x-forwarded-for': `${VISITOR}:51234` })).toBe(VISITOR)
    expect(visitorIp({ 'x-forwarded-for': '[2a00:1028:83a0::5]:443' })).toBe('2a00:1028:83a0::5')
  })

  it('tells the ends of a Cloudflare range from their neighbours', () => {
    for (const edge of ['172.64.0.0', '172.71.255.255', '104.27.255.255']) expect(visitorIp({ 'x-forwarded-for': edge })).toBe('')
    for (const other of ['172.63.255.255', '172.72.0.0', '104.28.0.1']) expect(visitorIp({ 'x-forwarded-for': other })).toBe(other)
  })
})
