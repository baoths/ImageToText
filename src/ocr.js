import { createWorker } from 'tesseract.js';

const LANG_PATH = 'https://tessdata.projectnaptha.com/4.0.0';
const IDLE_TIMEOUT_MS = 60_000;

export function createOcrController() {
  let worker = null;
  let currentLang = null;
  let idleTimer = null;
  let progressHandler = null;

  const assetBase = import.meta.env.BASE_URL || '/';
  const workerPath = `${assetBase}tesseract/worker.min.js`;
  const corePath = `${assetBase}tesseract/`;

  async function ensureWorker(lang) {
    if (!worker) {
      worker = await createWorker(lang, 1, {
        workerPath,
        corePath,
        langPath: LANG_PATH,
        logger: (message) => {
          if (progressHandler) {
            progressHandler({
              progress: message.progress ?? 0,
              status: mapStatus(message.status)
            });
          }
        }
      });
      currentLang = lang;
      return;
    }

    if (currentLang !== lang) {
      await worker.reinitialize(lang, 1);
      currentLang = lang;
    }
  }

  async function recognize(blob, lang, onProgress) {
    clearIdle();
    progressHandler = onProgress;
    await ensureWorker(lang);

    const result = await worker.recognize(blob);
    scheduleIdle();
    return {
      text: result.data?.text || '',
      confidence: typeof result.data?.confidence === 'number' ? result.data.confidence : null
    };
  }

  async function cancel() {
    clearIdle();
    if (worker) {
      await worker.terminate();
      worker = null;
      currentLang = null;
    }
  }

  function scheduleIdle() {
    clearIdle();
    idleTimer = window.setTimeout(() => {
      cancel();
    }, IDLE_TIMEOUT_MS);
  }

  function clearIdle() {
    if (idleTimer) {
      window.clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  return {
    recognize,
    cancel
  };
}

function mapStatus(status) {
  if (!status) {
    return 'Working...';
  }
  const lowered = status.toLowerCase();
  if (lowered.includes('loading language')) {
    return 'Loading language data...';
  }
  if (lowered.includes('loading tesseract core')) {
    return 'Loading OCR engine...';
  }
  if (lowered.includes('initializing')) {
    return 'Preparing engine...';
  }
  if (lowered.includes('recognizing')) {
    return 'Reading image...';
  }
  return 'Working...';
}
