import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://postea.cc',
  integrations: [
    sitemap({
      filter: (page) =>
        !page.includes('/admin') &&
        !page.includes('/manage') &&
        !page.includes('/book/') &&
        !page.includes('/gifts/'),
    }),
  ],
  compressHTML: true,
  devToolbar: { enabled: false },
});
