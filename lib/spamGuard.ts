import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

// Spam protection for public forms. Layers, cheapest first:
//   1. Honeypot field that people never see (checked in the route).
//   2. A signed form token handed out when the form loads. Bots that post
//      straight to the API have none; bots that fill the form in under
//      MIN_FILL_MS are dropped.
//   3. Best-effort rate limit per IP (in memory, per server instance).
//   4. Optional Cloudflare Turnstile check when TURNSTILE_SECRET_KEY is set.
//   5. Content checks: hard signals are dropped, soft signals are tagged.

const MIN_FILL_MS = 3_000
const MAX_TOKEN_AGE_MS = 24 * 60 * 60 * 1000

function secret() {
  return process.env.FORM_SECRET || process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-form-secret-not-for-production')
}

function sign(payload: string) {
  return createHmac('sha256', secret()).update(payload).digest('base64url')
}

/** A token recording when the form was loaded, signed so it can't be forged. */
export function issueFormToken(): string | null {
  if (secret().length < 16) return null
  const payload = `${Date.now().toString(36)}.${randomBytes(8).toString('base64url')}`
  return `${payload}.${sign(payload)}`
}

export type TokenCheck = 'ok' | 'missing' | 'invalid' | 'too-fast' | 'expired' | 'unconfigured'

export function checkFormToken(token: unknown): TokenCheck {
  // No secret configured: skip this layer rather than lose real inquiries.
  if (secret().length < 16) return 'unconfigured'
  if (typeof token !== 'string' || !token) return 'missing'
  const parts = token.split('.')
  if (parts.length !== 3) return 'invalid'
  const [ts, nonce, sig] = parts
  const expected = Buffer.from(sign(`${ts}.${nonce}`))
  const given = Buffer.from(sig)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'invalid'
  const age = Date.now() - parseInt(ts, 36)
  if (!Number.isFinite(age) || age < 0) return 'invalid'
  if (age < MIN_FILL_MS) return 'too-fast'
  if (age > MAX_TOKEN_AGE_MS) return 'expired'
  return 'ok'
}

const hits = new Map<string, number[]>()
/** True when this IP has sent more than `max` submissions in the last hour. */
export function rateLimited(ip: string, max = 5) {
  const now = Date.now()
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60 * 60 * 1000)
  recent.push(now)
  hits.set(ip, recent)
  if (hits.size > 5000) hits.clear()
  return recent.length > max
}

export function clientIp(headers: Headers) {
  return headers.get('x-nf-client-connection-ip') || headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
}

/** Cloudflare Turnstile. Returns true when Turnstile isn't configured. */
export async function turnstileOk(token: unknown, ip: string) {
  const key = process.env.TURNSTILE_SECRET_KEY
  if (!key) return true
  if (typeof token !== 'string' || !token) return false
  try {
    const body = new URLSearchParams({ secret: key, response: token })
    if (ip !== 'unknown') body.set('remoteip', ip)
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body })
    const data = (await res.json()) as { success?: boolean }
    return data.success === true
  } catch {
    // Cloudflare unreachable: let the other layers decide rather than block everyone.
    console.error('Turnstile verification unavailable')
    return true
  }
}

const URL_RE = /(https?:\/\/|www\.)\S+/gi
const HAS_URL = /(https?:\/\/|www\.)\S+/i
// Letters from scripts the site's audience doesn't write in; spam often is.
const FOREIGN_RE = /[\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g
// Cold-pitch phrases. These only tag the email, never block it, because a
// real client may well ask about SEO or leads.
const PITCH_PHRASES = [
  'guest post', 'backlinks', 'link building service', 'first page of google', 'rank your website', 'rank higher on google',
  'seo services', 'seo package', 'web design services', 'website redesign services', 'app development services',
  'lead generation services', 'appointment setting', 'virtual assistant', 'outsourc', 'white label', 'whitelabel',
  'increase your traffic', 'more traffic to your website', 'i noticed your website', 'i was checking your website',
  'came across your website', 'quick question about your website', 'business funding', 'merchant cash', 'working capital',
  'crypto', 'bitcoin', 'forex', 'casino', 'viagra', 'cialis', 'unsubscribe', 'opt out', 'reply stop',
]

export type ContentVerdict = { verdict: 'ok' | 'suspect' | 'spam'; reasons: string[] }

export function judgeContent(f: { name: string; email: string; company?: string; message: string }): ContentVerdict {
  const reasons: string[] = []
  const all = `${f.name} ${f.company ?? ''} ${f.message}`
  const links = f.message.match(URL_RE)?.length ?? 0

  if (HAS_URL.test(f.name) || HAS_URL.test(f.company ?? '')) reasons.push('link in name or organization')
  if (/\[url[=\]]|<a\s+href|\[link=/i.test(all)) reasons.push('forum or HTML link markup')
  if (links > 3) reasons.push(`${links} links in message`)
  const letters = all.replace(/[^\p{L}]/gu, '').length
  const foreign = all.match(FOREIGN_RE)?.length ?? 0
  if (letters > 20 && foreign / letters > 0.3) reasons.push('mostly non-English script')
  if (reasons.length) return { verdict: 'spam', reasons }

  const lower = all.toLowerCase()
  const pitches = PITCH_PHRASES.filter((p) => lower.includes(p))
  if (pitches.length) reasons.push(`sales-pitch wording: ${pitches.slice(0, 3).join(', ')}`)
  if (links > 1) reasons.push(`${links} links in message`)
  return { verdict: reasons.length ? 'suspect' : 'ok', reasons }
}
