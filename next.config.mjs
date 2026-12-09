/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      { source: '/content-marketing', destination: '/books', permanent: true },
      // Old-site addresses Google still crawls (Search Console 404 list, Dec 7, 2026).
      { source: '/home', destination: '/', permanent: true },
      { source: '/feed', destination: '/blog/rss.xml', permanent: true },
      { source: '/images/FINAL-The-Customer-Journey_website_Book-copy.pdf', destination: '/books/business-transformation-ai-marketing', permanent: true },
    ];
  },
  images: { remotePatterns: [{ protocol: 'https', hostname: 'mikehuber.com' }] },
  // Keep scheduled posts available to Netlify's server functions when ISR regenerates a page.
  outputFileTracingIncludes: {
    '/blog': ['./content/posts/**/*'],
    '/blog/[slug]': ['./content/posts/**/*'],
    '/blog/rss.xml': ['./content/posts/**/*'],
    '/sitemap.xml': ['./content/posts/**/*'],
  },
};
export default nextConfig;
