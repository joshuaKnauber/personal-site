// @ts-check
import { defineConfig } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';

import react from '@astrojs/react';

// https://astro.build/config
export default defineConfig({
  // the canonical address, used for absolute URLs in metadata and the sitemap
  site: 'https://joshuaknauber.com',

  vite: {
    plugins: [tailwindcss()]
  },

  integrations: [react()]
});