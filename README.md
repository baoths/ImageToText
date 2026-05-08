# imgtxt

A minimal, client-only OCR utility. Drop an image, extract text, copy or save. Nothing leaves your browser.

## Features
- Drag and drop, file picker, paste, and URL input
- Live preview with preprocessing (grayscale, contrast, invert, deskew)
- OCR progress with scan-line indicator and status text
- Copy, save .txt, and clear actions
- Language selector with persistence

## Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## Deployment (GitHub Pages)
- Push to `main`
- GitHub Actions publishes `dist/` to `gh-pages`
- In GitHub repo settings: Pages → Deploy from branch → `gh-pages` / root

## Privacy
All processing stays in your browser. No uploads. No tracking.
