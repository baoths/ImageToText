import './style.css';
import { getDom, render, renderOutput, selectOutput, setDropZoneState } from './ui.js';
import { createOcrController } from './ocr.js';
import { analyzeContrast, preprocessImage } from './preprocess.js';

const dom = getDom();

const defaultPreprocess = {
  grayscale: true,
  contrast: 110,
  invert: false,
  deskew: false
};

const state = {
  image: {
    name: '',
    size: 0,
    sizeLabel: '',
    sourceBlob: null,
    originalUrl: '',
    processedBlob: null,
    processedUrl: '',
    processing: false
  },
  preprocess: { ...defaultPreprocess },
  processing: {
    running: false,
    status: 'Idle',
    progress: 0,
    confidence: null
  },
  output: {
    text: '',
    note: '',
    lineNumbers: false,
    copied: false,
    justUpdated: false,
    autoSelected: false
  },
  language: 'eng',
  lowContrast: false,
  errors: {
    message: '',
    target: ''
  },
  warnings: {
    message: ''
  }
};

let dragDepth = 0;
let preprocessTimer = null;
let preprocessJobId = 0;
let preprocessPromise = null;
let contrastJobId = 0;
let ocrJobId = 0;
let lastAnnounceBucket = -1;

const ocr = createOcrController();

init();

function init() {
  const savedLang = localStorage.getItem('imgtxt-language');
  if (savedLang && dom.languageSelect.querySelector(`option[value="${savedLang}"]`)) {
    state.language = savedLang;
  }
  dom.languageSelect.value = state.language;

  dom.pickButton.addEventListener('click', () => dom.fileInput.click());
  dom.fileInput.addEventListener('change', (event) => {
    const files = event.target.files;
    handleFiles(files);
    dom.fileInput.value = '';
  });

  dom.dropZone.addEventListener('click', () => dom.fileInput.click());
  dom.dropZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      dom.fileInput.click();
    }
  });

  dom.inputPanel.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragDepth += 1;
    setDropZoneState(dom, true);
  });
  dom.inputPanel.addEventListener('dragover', (event) => {
    event.preventDefault();
  });
  dom.inputPanel.addEventListener('dragleave', (event) => {
    event.preventDefault();
    dragDepth -= 1;
    if (dragDepth <= 0) {
      setDropZoneState(dom, false);
      dragDepth = 0;
    }
  });
  dom.inputPanel.addEventListener('drop', (event) => {
    event.preventDefault();
    dragDepth = 0;
    setDropZoneState(dom, false);
    const files = event.dataTransfer?.files;
    handleFiles(files);
  });

  document.addEventListener('paste', handlePasteEvent);

  dom.pasteButton.addEventListener('click', pasteFromClipboard);
  dom.urlButton.addEventListener('click', loadFromUrl);
  dom.urlInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      loadFromUrl();
    }
  });

  dom.removeButton.addEventListener('click', clearImage);
  dom.runButton.addEventListener('click', runOcr);
  dom.cancelButton.addEventListener('click', cancelOcr);
  dom.copyButton.addEventListener('click', copyText);
  dom.downloadButton.addEventListener('click', downloadText);
  dom.clearButton.addEventListener('click', clearAll);

  dom.grayscaleToggle.addEventListener('change', () => {
    state.preprocess.grayscale = dom.grayscaleToggle.checked;
    schedulePreprocess();
    updateUi();
  });
  dom.invertToggle.addEventListener('change', () => {
    state.preprocess.invert = dom.invertToggle.checked;
    schedulePreprocess();
    updateUi();
  });
  dom.deskewToggle.addEventListener('change', () => {
    state.preprocess.deskew = dom.deskewToggle.checked;
    schedulePreprocess();
    updateUi();
  });
  dom.contrastRange.addEventListener('input', () => {
    state.preprocess.contrast = Number(dom.contrastRange.value);
    schedulePreprocess();
    updateUi();
  });
  dom.enhanceButton.addEventListener('click', () => {
    state.preprocess.contrast = 140;
    state.preprocess.grayscale = true;
    dom.contrastRange.value = '140';
    dom.grayscaleToggle.checked = true;
    schedulePreprocess();
    updateUi();
  });

  dom.languageSelect.addEventListener('change', () => {
    state.language = dom.languageSelect.value;
    localStorage.setItem('imgtxt-language', state.language);
  });

  dom.lineNumbersToggle.addEventListener('change', () => {
    state.output.lineNumbers = dom.lineNumbersToggle.checked;
    updateUi();
  });

  const preprocessQuery = window.matchMedia('(max-width: 599px)');
  const syncDetails = () => {
    dom.preprocessDetails.open = !preprocessQuery.matches;
  };
  syncDetails();
  preprocessQuery.addEventListener('change', syncDetails);

  updateUi();
}

function handleFiles(fileList) {
  if (!fileList || fileList.length === 0) {
    return;
  }
  const file = fileList[0];
  if (!file.type || !file.type.startsWith('image/')) {
    setError("That's not an image file.", 'drop');
    return;
  }

  setImageSource(file);
}

function setImageSource(file, nameOverride) {
  clearError();
  state.warnings.message = '';

  if (state.processing.running) {
    cancelOcr();
  }

  revokeObjectUrl(state.image.originalUrl);
  revokeObjectUrl(state.image.processedUrl);

  state.image.sourceBlob = file;
  state.image.name = nameOverride || file.name || 'image';
  state.image.size = file.size || 0;
  state.image.sizeLabel = file.size ? formatBytes(file.size) : '';
  state.image.originalUrl = URL.createObjectURL(file);
  state.image.processedBlob = null;
  state.image.processedUrl = '';
  state.image.processing = false;

  state.output.text = '';
  state.output.note = '';
  state.output.autoSelected = false;
  state.processing.confidence = null;
  state.processing.progress = 0;
  state.processing.status = 'Idle';

  if (file.size > 10 * 1024 * 1024) {
    state.warnings.message = 'Large file. OCR may take longer.';
  }

  updateUi();

  const contrastJob = ++contrastJobId;
  analyzeContrast(file)
    .then((result) => {
      if (contrastJob !== contrastJobId) {
        return;
      }
      state.lowContrast = result.isLowContrast;
      updateUi();
    })
    .catch(() => {
      if (contrastJob !== contrastJobId) {
        return;
      }
      state.lowContrast = false;
    });

  schedulePreprocess();
}

async function handlePasteEvent(event) {
  const items = event.clipboardData?.items;
  if (!items) {
    return;
  }
  const imageItem = Array.from(items).find((item) => item.type?.startsWith('image/'));
  if (!imageItem) {
    return;
  }
  event.preventDefault();
  const file = imageItem.getAsFile();
  if (file) {
    const named = new File([file], file.name || 'clipboard-image.png', { type: file.type });
    setImageSource(named);
  }
}

async function pasteFromClipboard() {
  if (!navigator.clipboard?.read) {
    setError('Clipboard paste is not supported. Use Ctrl+V / Cmd+V.', 'paste');
    return;
  }

  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      for (const type of item.types) {
        if (type.startsWith('image/')) {
          const blob = await item.getType(type);
          const file = new File([blob], 'clipboard-image.png', { type: blob.type });
          setImageSource(file);
          return;
        }
      }
    }
    setError('No image found in the clipboard.', 'paste');
  } catch (error) {
    setError('Clipboard access blocked. Use Ctrl+V / Cmd+V.', 'paste');
  }
}

async function loadFromUrl() {
  const url = dom.urlInput.value.trim();
  if (!url) {
    setError('Enter an image URL.', 'url');
    return;
  }

  clearError();
  state.warnings.message = '';
  updateUi();

  try {
    const response = await fetch(url, { mode: 'cors' });
    if (!response.ok) {
      throw new Error('fetch-failed');
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) {
      setError("That's not an image file.", 'url');
      return;
    }
    const blob = await response.blob();
    const name = deriveNameFromUrl(url, contentType);
    const file = new File([blob], name, { type: blob.type });
    setImageSource(file, name);
  } catch (error) {
    setError('Could not load that URL - try downloading the image first.', 'url');
  }
}

function schedulePreprocess() {
  if (!state.image.sourceBlob) {
    return;
  }
  if (preprocessTimer) {
    clearTimeout(preprocessTimer);
  }
  const jobId = ++preprocessJobId;
  state.image.processing = true;
  preprocessTimer = setTimeout(() => runPreprocess(jobId), 120);
  updateUi();
}

async function runPreprocess(jobId) {
  if (!state.image.sourceBlob) {
    return;
  }
  preprocessPromise = preprocessImage(state.image.sourceBlob, state.preprocess);
  try {
    const result = await preprocessPromise;
    if (jobId !== preprocessJobId) {
      return;
    }
    revokeObjectUrl(state.image.processedUrl);
    state.image.processedBlob = result.blob;
    state.image.processedUrl = URL.createObjectURL(result.blob);
    state.image.processing = false;
    updateUi();
  } catch (error) {
    if (jobId !== preprocessJobId) {
      return;
    }
    state.image.processing = false;
    updateUi();
  }
}

async function ensureProcessedBlob() {
  if (state.image.processedBlob) {
    return state.image.processedBlob;
  }
  if (preprocessTimer) {
    clearTimeout(preprocessTimer);
    preprocessTimer = null;
  }

  const jobId = ++preprocessJobId;
  state.image.processing = true;
  updateUi();

  preprocessPromise = preprocessImage(state.image.sourceBlob, state.preprocess);
  let result;
  try {
    result = await preprocessPromise;
  } catch (error) {
    state.image.processing = false;
    updateUi();
    throw error;
  }
  if (jobId !== preprocessJobId) {
    return result.blob;
  }
  revokeObjectUrl(state.image.processedUrl);
  state.image.processedBlob = result.blob;
  state.image.processedUrl = URL.createObjectURL(result.blob);
  state.image.processing = false;
  updateUi();
  return result.blob;
}

async function runOcr() {
  if (!state.image.sourceBlob || state.processing.running) {
    return;
  }
  let blob;
  try {
    blob = await ensureProcessedBlob();
  } catch (error) {
    state.processing.running = false;
    state.processing.progress = 0;
    state.processing.status = 'Preprocess failed. Try again.';
    state.output.note = 'Preprocess failed. Try again.';
    updateUi();
    return;
  }
  if (!blob) {
    return;
  }

  const jobId = ++ocrJobId;
  state.processing.running = true;
  state.processing.progress = 0;
  state.processing.status = 'Loading language data...';
  state.processing.confidence = null;
  state.output.note = '';
  updateUi();

  try {
    const result = await ocr.recognize(blob, state.language, (update) => {
      if (jobId !== ocrJobId) {
        return;
      }
      if (typeof update.progress === 'number') {
        state.processing.progress = Math.round(update.progress * 100);
      }
      if (update.status) {
        state.processing.status = update.status;
      }
      announceProgress(state.processing.status, state.processing.progress);
      updateUi();
    });

    if (jobId !== ocrJobId) {
      return;
    }
    state.processing.running = false;
    state.processing.progress = 100;
    state.processing.status = 'Done';
    state.processing.confidence = result.confidence ?? null;
    state.output.text = result.text || '';
    state.output.note = state.output.text.trim()
      ? ''
      : 'No text detected. Try adjusting the image.';
    state.output.justUpdated = true;
    state.output.autoSelected = false;
    updateUi();

    if (state.output.text.trim()) {
      selectOutput(dom.outputText);
      state.output.autoSelected = true;
    }
    state.output.justUpdated = false;
  } catch (error) {
    if (jobId !== ocrJobId) {
      return;
    }
    state.processing.running = false;
    state.processing.progress = 0;
    state.processing.status = 'OCR failed. Try again.';
    state.output.note = 'OCR failed. Try again.';
    updateUi();
  }
}

function cancelOcr() {
  ocr.cancel();
  state.processing.running = false;
  state.processing.progress = 0;
  state.processing.status = 'Canceled';
  updateUi();
}

async function copyText() {
  if (!state.output.text) {
    return;
  }
  try {
    await navigator.clipboard.writeText(state.output.text);
    state.output.copied = true;
    updateUi();
    window.setTimeout(() => {
      state.output.copied = false;
      updateUi();
    }, 900);
  } catch (error) {
    setError('Clipboard copy failed.', 'paste');
  }
}

function downloadText() {
  if (!state.output.text) {
    return;
  }
  const baseName = fileBaseName(state.image.name || 'image');
  const blob = new Blob([state.output.text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${baseName}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function clearImage() {
  revokeObjectUrl(state.image.originalUrl);
  revokeObjectUrl(state.image.processedUrl);
  state.image = {
    name: '',
    size: 0,
    sizeLabel: '',
    sourceBlob: null,
    originalUrl: '',
    processedBlob: null,
    processedUrl: '',
    processing: false
  };
  state.lowContrast = false;
  state.warnings.message = '';
  state.output.text = '';
  state.output.note = '';
  state.processing.confidence = null;
  state.processing.progress = 0;
  state.processing.status = 'Idle';
  updateUi();
}

function clearAll() {
  cancelOcr();
  clearImage();
  state.output.text = '';
  state.output.note = '';
  updateUi();
}

function setError(message, target) {
  state.errors.message = message;
  state.errors.target = target;
  updateUi();
}

function clearError() {
  state.errors.message = '';
  state.errors.target = '';
}

function updateUi() {
  render(state, dom);
  renderOutput(dom, state.output.text, state.output.lineNumbers, state.output.justUpdated);
}

function announceProgress(status, progress) {
  if (!status) {
    return;
  }
  const bucket = Math.floor(progress / 10);
  if (bucket === lastAnnounceBucket && status === state.processing.status) {
    return;
  }
  lastAnnounceBucket = bucket;
  dom.liveRegion.textContent = `${status} ${progress}%`;
}

function formatBytes(bytes) {
  if (!bytes) {
    return '';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  const precision = size < 10 && unit > 0 ? 1 : 0;
  return `${size.toFixed(precision)} ${units[unit]}`;
}

function deriveNameFromUrl(url, contentType) {
  try {
    const parsed = new URL(url);
    const base = parsed.pathname.split('/').filter(Boolean).pop();
    if (base) {
      return base;
    }
  } catch (error) {
    // ignore
  }
  const ext = contentType.split('/')[1] || 'png';
  return `image.${ext}`;
}

function fileBaseName(name) {
  const lastDot = name.lastIndexOf('.');
  if (lastDot === -1) {
    return name;
  }
  return name.slice(0, lastDot);
}

function revokeObjectUrl(url) {
  if (url) {
    URL.revokeObjectURL(url);
  }
}
