import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Public site URL for canonical / Open Graph tags in index.html (`__SITE_URL__`). Link previews need absolute
 * image URLs. Order: VITE_SITE_URL, then Vercel's production domain (set automatically on Vercel builds),
 * else empty (relative URLs: fine locally, previews then show no image).
 */
function siteUrlPlugin(siteUrl: string): Plugin {
  return {
    name: 'rift-site-url',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', siteUrl),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const vercelHost = env.VERCEL_PROJECT_PRODUCTION_URL;
  const siteUrl = (env.VITE_SITE_URL || (vercelHost ? `https://${vercelHost}` : '')).replace(/\/+$/, '');
  return {
    plugins: [siteUrlPlugin(siteUrl)],
    server: {
      port: 5173,
      strictPort: true,
      host: true,
    },
    preview: { port: 4173 },
    build: {
      outDir: 'dist',
      // Phaser is big; one vendor chunk keeps app rebuilds small.
      chunkSizeWarningLimit: 2000,
    },
  };
});
