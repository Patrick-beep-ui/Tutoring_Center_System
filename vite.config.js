import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react';
import { cpSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';


// https://vitejs.dev/config/
export default defineConfig({ // This should match your GitHub Pages repository name
  plugins: [react(), tailwindcss(), {
    name: 'copy-public-without-profile-uploads',
    apply: 'build',
    writeBundle({ dir }) {
      const root = fileURLToPath(new URL('./public/', import.meta.url));
      cpSync(root, dir, {
        recursive: true,
        filter(source) {
          const [folder, role, file] = relative(root, source).split(sep);
          return !(folder === 'profile' && role && file?.endsWith('.webp'));
        },
      });
    },
  }],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src/client', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    copyPublicDir: false,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/client/test/setup.js'],
  },
});

