'use client'
// "Download this post as a PDF": the open-hub-with-a-download-offer idea from the hub and spoke post, on our own blog.
// The post stays open to read; anyone who wants a copy to keep trades a name and email address for the PDF.
// Renders the form under the post (id="get-the-pdf", so links work without JavaScript) and opens the same form
// in a dialog when a reader clicks any "Download the PDF" link in the post body (<!-- pdf --> in the markdown).
import { useEffect, useRef, useState } from 'react'

type Props = { slug: string; title: string }

function PdfForm({ slug, title, idPrefix }: Props & { idPrefix: string }) {
  const started = useRef(Date.now())
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  const [url, setUrl] = useState('')

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setState('sending')
    setMsg('')
    try {
      const r = await fetch('/api/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          name: f.get('name'),
          email: f.get('email'),
          updates: f.get('updates') === 'on',
          website: f.get('website'),
          elapsed: Date.now() - started.current,
        }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.url) throw new Error(j.error || 'Something went wrong. Please try again.')
      setUrl(j.url)
      setState('done')
      const a = document.createElement('a')
      a.href = j.url
      a.download = ''
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch (err) {
      setState('error')
      setMsg(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    }
  }

  if (state === 'done')
    return (
      <div className="pdf-done" role="status">
        <p><strong>Your PDF is downloading.</strong></p>
        <p>
          If it didn&rsquo;t start, <a href={url} download className="text-link">download it here</a>.
        </p>
      </div>
    )

  return (
    <form className="pdf-form" onSubmit={submit}>
      <div className="pdf-fields">
        <label htmlFor={`${idPrefix}-name`}>
          First name
          <input id={`${idPrefix}-name`} name="name" required autoComplete="given-name" maxLength={100} />
        </label>
        <label htmlFor={`${idPrefix}-email`}>
          Email address
          <input id={`${idPrefix}-email`} name="email" type="email" required autoComplete="email" maxLength={200} />
        </label>
      </div>
      <label className="pdf-check" htmlFor={`${idPrefix}-updates`}>
        <input id={`${idPrefix}-updates`} name="updates" type="checkbox" /> Also send me Mike&rsquo;s occasional marketing ideas by email.
      </label>
      <input name="website" tabIndex={-1} autoComplete="off" className="pdf-hp" aria-hidden="true" />
      <button type="submit" className="button bronze" disabled={state === 'sending'}>
        {state === 'sending' ? 'Getting your PDF…' : 'Get the PDF'}
      </button>
      {msg && <p className="pdf-error" role="alert">{msg}</p>}
      <p className="pdf-note">
        I&rsquo;ll use your email only for this download and anything you ticked above. See the <a href="/privacy" className="text-link">privacy policy</a>.
      </p>
    </form>
  )
}

export default function PdfOffer({ slug, title }: Props) {
  const dlg = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const open = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a.pdf-link')
      if (!a || !dlg.current?.showModal) return
      e.preventDefault()
      dlg.current.showModal()
    }
    document.addEventListener('click', open)
    return () => document.removeEventListener('click', open)
  }, [])

  return (
    <>
      <section id="get-the-pdf" className="pdf-offer" aria-labelledby="pdf-offer-title">
        <p className="eyebrow">Keep it for later</p>
        <h2 id="pdf-offer-title">Download this post as a PDF</h2>
        <p>&ldquo;{title}&rdquo; as a PDF, with every graphic and the AI prompt, to read offline or share with your team.</p>
        <PdfForm slug={slug} title={title} idPrefix="pdf-page" />
      </section>
      <dialog ref={dlg} className="pdf-dialog" aria-labelledby="pdf-dialog-title" onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
        <div className="pdf-dialog-inner">
          <button type="button" className="pdf-close" aria-label="Close" onClick={() => dlg.current?.close()}>×</button>
          <h2 id="pdf-dialog-title">Download this post as a PDF</h2>
          <p>Every graphic and the AI prompt, to read offline or share with your team.</p>
          <PdfForm slug={slug} title={title} idPrefix="pdf-dlg" />
        </div>
      </dialog>
    </>
  )
}
