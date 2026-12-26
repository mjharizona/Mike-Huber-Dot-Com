import { NextRequest, NextResponse } from 'next/server'
import { saveLead } from '@/lib/leads'
import { Resend } from 'resend'
import { checkFormToken, clientIp, issueFormToken, judgeContent, rateLimited, turnstileOk } from '@/lib/spamGuard'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Swap for a verified sending domain (e.g. "Mike Huber <hello@mikehuber.com>")
// once mikehuber.com is verified in the Resend dashboard.
const FROM_EMAIL = process.env.CONTACT_EMAIL_FROM || 'Mike Huber Website <onboarding@resend.dev>'

// Bots get a normal-looking success so they don't learn what tripped them.
const fakeSuccess = () => NextResponse.json({ success: true }, { status: 201 })

/** Hands the form a signed "loaded at" token when the page opens. */
export async function GET() {
  return NextResponse.json({ token: issueFormToken() }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { name, email, phone, company, interest, message, website, formToken, turnstileToken } = body
    if (typeof website === 'string' && website.trim()) return fakeSuccess()

    const tokenState = checkFormToken(formToken)
    if (tokenState === 'too-fast') return fakeSuccess()
    if (tokenState === 'missing' || tokenState === 'invalid' || tokenState === 'expired') {
      return NextResponse.json({ error: 'This form has expired. Please refresh the page and try again.' }, { status: 400 })
    }

    const ip = clientIp(req.headers)
    if (rateLimited(ip)) return NextResponse.json({ error: 'Too many messages from here. Please try again later or email mike@mikehuber.com.' }, { status: 429 })
    if (!(await turnstileOk(turnstileToken, ip))) {
      return NextResponse.json({ error: 'Please complete the verification check and try again.' }, { status: 400 })
    }

    if ([name, email, company ?? "", interest, message].some(v => typeof v !== "string") || name?.length > 120 || email?.length > 160 || company?.length > 180 || message?.length > 8000) return NextResponse.json({ error: "Invalid inquiry." }, { status: 400 })

    // Basic validation
    if (!name || !email || !interest || !message) {
      return NextResponse.json({ error: 'Missing required fields.' }, { status: 400 })
    }

    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRe.test(email)) {
      return NextResponse.json({ error: 'Invalid email address.' }, { status: 400 })
    }

    const content = judgeContent({ name, email, company, message })
    if (content.verdict === 'spam') {
      console.log('Contact form spam dropped:', content.reasons.join('; '))
      return fakeSuccess()
    }
    const suspect = content.verdict === 'suspect'

    // Save to file-based store
    const lead = saveLead({ name, email, phone, company, interest, message })

    // ─── Email notification (Resend) ───────────────────────────────────
    const to = process.env.CONTACT_EMAIL_TO
    const apiKey = process.env.RESEND_API_KEY

    if (apiKey && to) {
      try {
        const resend = new Resend(apiKey)
        const { error } = await resend.emails.send({
          from: FROM_EMAIL,
          to,
          replyTo: email,
          subject: `${suspect ? '[Possible spam] ' : ''}New inquiry from ${name} — ${interest}`,
          text: [
            ...(suspect ? [`Flagged as possible spam (${content.reasons.join('; ')}). It was still delivered in case it's real.`, ''] : []),
            `Name: ${name}`,
            `Email: ${email}`,
            `Phone: ${phone || '—'}`,
            `Company: ${company || '—'}`,
            `Interest: ${interest}`,
            '',
            message,
          ].join('\n'),
        })

        if (error) {
          console.error('Contact email provider rejected delivery')
          return NextResponse.json({ error: 'Email delivery failed. Please email Mike directly.' }, { status: 502 })
        }
      } catch (mailErr) {
        // Don't fail the whole request if email delivery fails — the lead is already saved
        // and viewable in the admin dashboard.
        console.error('Contact email delivery failed')
        return NextResponse.json({ error: 'Email delivery failed. Please email Mike directly.' }, { status: 502 })
      }
    } else {
      return NextResponse.json({ error: 'Contact delivery is not configured. Please email mike@mikehuber.com.' }, { status: 503 })
    }
    // ─────────────────────────────────────────────────────────────────

    return NextResponse.json({ success: true, id: lead.id }, { status: 201 })
  } catch (err) {
    console.error('Contact form error:', err)
    return NextResponse.json({ error: 'Server error. Please try again.' }, { status: 500 })
  }
}
