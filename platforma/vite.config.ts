import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relativne putanje: radi i na veki1.github.io/FinEduTrade/app/ i na sopstvenom domenu.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { fs: { allow: ['..'] } },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 700 },
});
