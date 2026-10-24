import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const PORT = Number(process.env.PORT) || 5173;
const basePath = process.env.BASE_PATH || '/';
const supabaseFallbackEnv = {
  ...(typeof process.env.SUPABASE_URL === 'string'
    ? { 'import.meta.env.SUPABASE_URL': JSON.stringify(process.env.SUPABASE_URL) }
    : {}),
  ...(typeof process.env.SUPABASE_ANON_KEY === 'string'
    ? { 'import.meta.env.SUPABASE_ANON_KEY': JSON.stringify(process.env.SUPABASE_ANON_KEY) }
    : {}),
};

export default defineConfig({
  base: basePath,
  plugins: [react(), tailwindcss()],
  define: supabaseFallbackEnv,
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
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return;
          if (id.includes('/@supabase/')) return 'vendor-supabase';
          if (id.includes('/@tanstack/')) return 'vendor-query';
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react';
          if (/\/node_modules\/(lucide-react|react-icons)\//.test(id)) return 'vendor-icons';
        },
      },
    },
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
