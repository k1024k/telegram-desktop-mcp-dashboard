import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 开发时 `pnpm dev` 会把 /api 代理到本地 Go 后端（默认 127.0.0.1:8780）；
// 构建产物输出到 ../server/web，由 Go 二进制通过 go:embed 内嵌托管。
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../server/web',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8780',
        changeOrigin: false,
      },
    },
  },
});
