// Posts offered as a PDF for a name and email address (components/PdfOffer.tsx, app/api/pdf/route.ts).
// Add a post here, put its PDF in public/downloads/, and add <!-- pdf --> lines where the post should offer it.
// Kept in code, not front matter, so the API route never has to read the post files at run time.
export const POST_PDFS: Record<string, { file: string; title: string }> = {
  'hub-and-spoke-own-your-audience': {
    file: '/downloads/hub-and-spoke-own-your-audience.pdf',
    title: 'What Is Hub and Spoke Content Marketing, and How Does It Build an Audience You Own?',
  },
}
