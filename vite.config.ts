import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 字体文件（woff2）在构建时内联为 base64：
 * 导出海报时 html-to-image 不需要再联网抓取字体，国内网络与离线环境都稳定。
 */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2020',
    assetsInlineLimit: 1024 * 1024,
    chunkSizeWarningLimit: 2500,
    sourcemap: false,
  },
});
