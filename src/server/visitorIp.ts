type HeaderBag = Record<string, string | string[] | undefined> | undefined

// https://www.cloudflare.com/ips/, checked 2026-12-24. Visitors using WARP or Private Relay are not in these ranges.
const CLOUDFLARE_RANGES = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
  '2a06:98c0::/29', '2c0f:f248::/32',
].map(parseRange)

const UNROUTABLE_RANGES = [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12',
  '192.168.0.0/16', '224.0.0.0/3', '::/32', 'fc00::/7', 'fe80::/10', 'ff00::/8',
].map(parseRange)

/** The leading 32 bits: a whole IPv4 address, or the part of an IPv6 one that every range above fits in. */
function leadingBits(ip: string) {
  if (ip.includes(':')) {
    const [first, second] = ip.split(':')
    return parseInt(first || '0', 16) * 0x10000 + parseInt(second || '0', 16)
  }
  return ip.split('.').reduce((bits, part) => bits * 256 + Number(part), 0)
}

function parseRange(range: string) {
  const [base, prefix] = range.split('/')
  const from = leadingBits(base)
  return { v6: base.includes(':'), from, to: from + 2 ** (32 - Number(prefix)) }
}

function isInRanges(ip: string, ranges: ReturnType<typeof parseRange>[]) {
  const bits = leadingBits(ip)
  return ranges.some((range) => range.v6 === ip.includes(':') && bits >= range.from && bits < range.to)
}

/** Drops brackets, ports, zone ids and the IPv4-mapped prefix; returns '' for anything that is not an address. */
function normalizeIp(value: string) {
  const ip = value
    .trim()
    .toLowerCase()
    .replace(/^\[([^\]]*)\].*$/, '$1')
    .replace(/%.*$/, '')
    .replace(/^::ffff:(?=\d+\.)/, '')
    .replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')
  const isV4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip.split('.').every((part) => Number(part) <= 255)
  return isV4 || /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/.test(ip) ? ip : ''
}

function publicAddresses(headers: HeaderBag, name: string) {
  const raw = headers?.[name]
  return (Array.isArray(raw) ? raw.join(',') : raw ?? '')
    .split(',')
    .map(normalizeIp)
    .filter((ip) => ip && !isInRanges(ip, UNROUTABLE_RANGES))
}

/**
 * The visitor's public address, or '' when only our own infrastructure is known.
 *
 * Every proxy appends the address it was called from, so the chain is read from its end: what a visitor
 * writes into the header stays at the start. A proxy that does not trust Cloudflare replaces the chain with
 * the address of Cloudflare's edge, and looking that up puts Czech visitors in Frankfurt or in Kansas.
 */
export function visitorIp(headers: HeaderBag) {
  const forwarded = publicAddresses(headers, 'x-forwarded-for').reverse()
  const hops = forwarded.length ? forwarded : publicAddresses(headers, 'x-real-ip')
  const isEdge = (ip: string) => isInRanges(ip, CLOUDFLARE_RANGES)

  // Cloudflare always overwrites this header, so it is true for requests that came through it and only for those.
  // With no public hop at all (Docker can hide the caller) it is the best there is.
  if (!hops.length || isEdge(hops[0])) {
    const connecting = publicAddresses(headers, 'cf-connecting-ip').find((ip) => !isEdge(ip))
    if (connecting) return connecting
  }
  return hops.find((ip) => !isEdge(ip)) ?? ''
}
