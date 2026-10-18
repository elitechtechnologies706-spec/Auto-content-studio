import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const PORT = Number(process.env.PORT) || 5173;
const basePath = process.env.BASE_PATH || '/';

export default defineConfig({
  base: basePath,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    sourcemap: false,
    outDir: path.resolve(import.meta.dirname, process.env.NETLIFY === 'true' ? '../../dist' : 'dist/public'),
    emptyOutDir: true,
  },
  server: {
    port: PORT,
    strictPort: true,
    host: true,
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    host: true,
    allowedHosts: true,
  },
});
