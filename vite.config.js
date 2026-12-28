import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The page may load its own files and nothing else, and it may not run code from anywhere but its own
// script file. So even a description that somehow contained code could not do anything.
const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self'",
  "connect-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ');

const contentPolicy = {
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', 'content': POLICY }, injectTo: 'head-prepend' }],
};

export default defineConfig({
  // Works at any address, also in a folder such as GitHub Pages gives each project.
  base: './',
  plugins: [react(), tailwindcss(), contentPolicy],
  build: { assetsInlineLimit: 0 },
});
