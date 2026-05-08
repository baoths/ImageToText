import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

export default defineConfig({
  base: './',
  plugins: [
    viteStaticCopy({
      targets: [
        {
          src: 'node_modules/tesseract.js/dist/worker.min.js',
          dest: 'tesseract'
        },
        {
          src: 'node_modules/tesseract.js-core/*',
          dest: 'tesseract'
        }
      ]
    })
  ]
});
