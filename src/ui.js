const outputRenderState = {
  text: null,
  lineNumbers: null
};

export function getDom() {
  return {
    inputPanel: document.getElementById('input-panel'),
    dropZone: document.getElementById('drop-zone'),
    dropZoneTitle: document.getElementById('drop-zone-title'),
    dropZoneSub: document.getElementById('drop-zone-sub'),
    fileInput: document.getElementById('file-input'),
    pickButton: document.getElementById('pick-button'),
    urlInput: document.getElementById('url-input'),
    urlButton: document.getElementById('url-button'),
    pasteButton: document.getElementById('paste-button'),
    inputError: document.getElementById('input-error'),
    inputWarning: document.getElementById('input-warning'),
    previewFrame: document.getElementById('preview-frame'),
    previewEmpty: document.getElementById('preview-empty'),
    previewImages: document.getElementById('preview-images'),
    previewOriginal: document.getElementById('preview-original'),
    previewProcessed: document.getElementById('preview-processed'),
    previewFile: document.getElementById('preview-file'),
    previewSize: document.getElementById('preview-size'),
    removeButton: document.getElementById('remove-image'),
    scanline: document.getElementById('scanline'),
    scanlineLabel: document.getElementById('scanline-label'),
    preprocessDetails: document.getElementById('preprocess-details'),
    grayscaleToggle: document.getElementById('grayscale-toggle'),
    invertToggle: document.getElementById('invert-toggle'),
    deskewToggle: document.getElementById('deskew-toggle'),
    contrastRange: document.getElementById('contrast-range'),
    contrastValue: document.getElementById('contrast-value'),
    enhanceButton: document.getElementById('enhance-contrast'),
    languageSelect: document.getElementById('language-select'),
    lineNumbersToggle: document.getElementById('line-numbers'),
    runButton: document.getElementById('run-ocr'),
    cancelButton: document.getElementById('cancel-ocr'),
    copyButton: document.getElementById('copy-text'),
    downloadButton: document.getElementById('download-text'),
    clearButton: document.getElementById('clear-all'),
    statusText: document.getElementById('status-text'),
    statusProgress: document.getElementById('status-progress'),
    confidenceValue: document.getElementById('confidence-value'),
    output: document.getElementById('output'),
    outputText: document.getElementById('output-text'),
    outputPlaceholder: document.getElementById('output-placeholder'),
    outputNote: document.getElementById('output-note'),
    liveRegion: document.getElementById('live-region')
  };
}

export function render(state, dom) {
  const hasImage = Boolean(state.image.originalUrl);
  const showSplit =
    hasImage &&
    state.image.processedUrl &&
    (state.preprocess.grayscale ||
      state.preprocess.invert ||
      state.preprocess.deskew ||
      state.preprocess.contrast !== 100);

  dom.previewFile.textContent = hasImage ? state.image.name : 'No file loaded';
  dom.previewSize.textContent = hasImage ? state.image.sizeLabel : '';
  dom.previewOriginal.src = state.image.originalUrl || '';
  dom.previewProcessed.src = state.image.processedUrl || '';
  dom.previewImages.style.display = hasImage ? 'block' : 'none';
  dom.previewEmpty.hidden = hasImage;
  dom.removeButton.disabled = !hasImage;

  dom.previewFrame.dataset.processing = state.processing.running ? 'true' : 'false';
  dom.previewFrame.dataset.showSplit = showSplit ? 'true' : 'false';
  dom.previewFrame.style.setProperty(
    '--scan-progress',
    String(Math.max(0, Math.min(100, state.processing.progress)))
  );
  dom.scanlineLabel.textContent = `${Math.round(state.processing.progress)}%`;

  dom.grayscaleToggle.checked = state.preprocess.grayscale;
  dom.invertToggle.checked = state.preprocess.invert;
  dom.deskewToggle.checked = state.preprocess.deskew;
  dom.contrastRange.value = String(state.preprocess.contrast);
  dom.contrastValue.textContent = `${state.preprocess.contrast}%`;
  dom.enhanceButton.hidden = !state.lowContrast;

  dom.statusText.textContent = state.processing.status;
  dom.statusProgress.textContent = `${Math.round(state.processing.progress)}%`;
  dom.confidenceValue.textContent =
    state.processing.confidence === null
      ? '--'
      : `${Math.round(state.processing.confidence)}%`;

  dom.runButton.disabled = !hasImage || state.processing.running || state.image.processing;
  dom.cancelButton.disabled = !state.processing.running;
  dom.cancelButton.classList.toggle('is-hidden', !state.processing.running);

  dom.copyButton.disabled = !state.output.text;
  dom.downloadButton.disabled = !state.output.text;
  dom.clearButton.disabled = !hasImage && !state.output.text;

  dom.lineNumbersToggle.checked = state.output.lineNumbers;
  dom.output.dataset.lineNumbers = state.output.lineNumbers ? 'on' : 'off';
  dom.output.classList.toggle('has-text', Boolean(state.output.text));

  if (state.output.copied) {
    dom.copyButton.textContent = 'Copied';
    dom.copyButton.classList.add('is-copied');
  } else {
    dom.copyButton.textContent = 'Copy text';
    dom.copyButton.classList.remove('is-copied');
  }

  dom.inputError.textContent = state.errors.message;
  dom.inputError.hidden = !state.errors.message;

  dom.inputWarning.textContent = state.warnings.message;
  dom.inputWarning.hidden = !state.warnings.message;

  dom.urlInput.classList.toggle('has-error', state.errors.target === 'url');
  dom.dropZone.classList.toggle('has-error', state.errors.target === 'drop');
  dom.pasteButton.classList.toggle('has-error', state.errors.target === 'paste');

  dom.outputNote.textContent = state.output.note;
  dom.outputNote.hidden = !state.output.note;
  dom.outputPlaceholder.hidden = Boolean(state.output.text);
}

export function renderOutput(dom, text, lineNumbers, shouldAnimate) {
  const normalizedText = text || '';
  if (outputRenderState.text === normalizedText && outputRenderState.lineNumbers === lineNumbers) {
    if (shouldAnimate) {
      triggerTypeAnimation(dom.outputText);
    }
    return;
  }

  outputRenderState.text = normalizedText;
  outputRenderState.lineNumbers = lineNumbers;

  dom.outputText.innerHTML = '';
  if (!normalizedText) {
    return;
  }
  const lines = normalizedText.split('\n');
  for (const line of lines) {
    const span = document.createElement('span');
    span.className = 'output-line';
    span.textContent = line.length ? line : ' ';
    dom.outputText.appendChild(span);
  }

  if (shouldAnimate) {
    triggerTypeAnimation(dom.outputText);
  }
}

export function selectOutput(outputElement) {
  if (!outputElement) {
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(outputElement);
  const selection = window.getSelection();
  if (!selection) {
    return;
  }
  selection.removeAllRanges();
  selection.addRange(range);
}

export function setDropZoneState(dom, isDragOver) {
  dom.dropZone.classList.toggle('is-dragover', isDragOver);
  dom.dropZoneSub.style.opacity = isDragOver ? '1' : '0';
  dom.dropZoneSub.style.maxHeight = isDragOver ? '20px' : '0';
}

function triggerTypeAnimation(outputElement) {
  outputElement.classList.remove('is-typing');
  void outputElement.offsetWidth;
  outputElement.classList.add('is-typing');
  window.setTimeout(() => outputElement.classList.remove('is-typing'), 240);
}
