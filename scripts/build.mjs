import { build } from 'vite';
import preact from '@preact/preset-vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

async function runBuild() {
  console.log('1/3 Building Side Panel UI...');
  await build({
    root,
    base: './',
    plugins: [preact()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
      rollupOptions: {
        input: {
          sidepanel: resolve(root, 'sidepanel.html'),
        },
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
    logLevel: 'info',
  });

  console.log('2/3 Building Background Service Worker (ESM)...');
  await build({
    root,
    configFile: false,
    publicDir: false,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      target: 'es2022',
      lib: {
        entry: resolve(root, 'src/background/index.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    logLevel: 'info',
  });

  console.log('3/3 Building Content Script (IIFE)...');
  await build({
    root,
    configFile: false,
    publicDir: false,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      target: 'es2022',
      lib: {
        entry: resolve(root, 'src/content/index.ts'),
        name: 'FullAutoContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
          extend: true,
        },
      },
    },
    logLevel: 'info',
  });

  console.log('Build selesai: folder dist/ siap di-load ke chrome://extensions');
}

runBuild().catch((err) => {
  console.error('Build gagal:', err);
  process.exit(1);
});
