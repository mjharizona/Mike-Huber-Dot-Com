import { NextRequest, NextResponse } from 'next/server'
import { Resend } from 'resend'
import { POST_PDFS } from '@/lib/postPdfs'

// A reader asks for a post's PDF: we send Mike their name and email (the lead), then hand back the PDF link.
// The reader always gets the PDF, even if the notification email fails, so a delivery problem never blocks them.
const FROM_EMAIL = process.env.CONTACT_EMAIL_FROM || 'Mike Huber Website <onboarding@resend.dev>'

const hits = new Map<string, number[]>()
function limited(ip: string) {
  const now = Date.now()
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60 * 60 * 1000)
  recent.push(now)
  hits.set(ip, recent)
  return recent.length > 10
}
const clip = (v: unknown, n = 200) => (typeof v === 'string' ? v.slice(0, n).trim() : '')

export async function POST(req: NextRequest) {
  try {
    const b = await req.json()
    const post = POST_PDFS[clip(b.slug, 120)]
    if (!post) return NextResponse.json({ error: 'That PDF isn’t available.' }, { status: 404 })

    // spam guards: hidden field filled, or submitted impossibly fast. Bots get the link but no lead is sent.
    if (clip(b.website) || Number(b.elapsed) < 2500) return NextResponse.json({ url: post.file })
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
    if (limited(ip)) return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 })

    const name = clip(b.name, 100)
    const email = clip(b.email)
    if (!name) return NextResponse.json({ error: 'Please add your first name.' }, { status: 400 })
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'That email address looks incomplete.' }, { status: 400 })
    const updates = b.updates === true

    const to = process.env.CONTACT_EMAIL_TO
    const apiKey = process.env.RESEND_API_KEY
    if (apiKey && to) {
      try {
        await new Resend(apiKey).emails.send({
          from: FROM_EMAIL,
          to,
          replyTo: email,
          subject: `PDF download: ${name} — ${post.title}`,
          text: [
            `Name: ${name}`,
            `Email: ${email}`,
            `Post: ${post.title}`,
            `Wants Mike's occasional marketing ideas by email: ${updates ? 'YES' : 'no (send only the PDF)'}`,
            `When: ${new Date().toISOString()}`,
          ].join('\n'),
        })
      } catch {
        console.error('PDF lead email delivery failed')
      }
    } else {
      console.error('PDF lead email not configured (RESEND_API_KEY / CONTACT_EMAIL_TO)')
    }
    return NextResponse.json({ url: post.file })
  } catch {
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
