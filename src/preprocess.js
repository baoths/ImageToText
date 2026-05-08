const MAX_ANALYSIS_WIDTH = 320;
const DESKEW_ANGLES = [-3, -2, -1, 0, 1, 2, 3];

export async function analyzeContrast(blob) {
  const bitmap = await loadBitmap(blob);
  const { canvas, ctx } = drawToCanvas(bitmap, MAX_ANALYSIS_WIDTH);

  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0;
  let sumSq = 0;
  const total = canvas.width * canvas.height;

  for (let i = 0; i < data.length; i += 4) {
    const luminance = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += luminance;
    sumSq += luminance * luminance;
  }

  const mean = sum / total;
  const variance = sumSq / total - mean * mean;
  const std = Math.sqrt(Math.max(0, variance));

  return {
    isLowContrast: std < 28 || mean < 45 || mean > 210,
    mean,
    std
  };
}

export async function preprocessImage(blob, settings) {
  const bitmap = await loadBitmap(blob);
  const angle = settings.deskew ? estimateSkewAngle(bitmap) : 0;

  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    throw new Error('canvas-unavailable');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (angle !== 0) {
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.drawImage(bitmap, -canvas.width / 2, -canvas.height / 2);
    ctx.restore();
  } else {
    ctx.drawImage(bitmap, 0, 0);
  }

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  applyAdjustments(imageData, settings);
  ctx.putImageData(imageData, 0, 0);

  const outputBlob = await canvasToBlob(canvas);
  return {
    blob: outputBlob,
    width: canvas.width,
    height: canvas.height
  };
}

function applyAdjustments(imageData, settings) {
  const data = imageData.data;
  const contrast = (settings.contrast - 100) * 2.55;
  const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (settings.grayscale) {
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luminance;
      g = luminance;
      b = luminance;
    }

    r = factor * (r - 128) + 128;
    g = factor * (g - 128) + 128;
    b = factor * (b - 128) + 128;

    if (settings.invert) {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }

    data[i] = clamp(r, 0, 255);
    data[i + 1] = clamp(g, 0, 255);
    data[i + 2] = clamp(b, 0, 255);
  }
}

function estimateSkewAngle(bitmap) {
  const { canvas, ctx } = drawToCanvas(bitmap, MAX_ANALYSIS_WIDTH);
  const baseData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const normalized = toBinary(baseData);
  ctx.putImageData(normalized, 0, 0);

  let bestAngle = 0;
  let bestScore = -Infinity;

  for (const angle of DESKEW_ANGLES) {
    const rotated = rotateCanvas(canvas, angle);
    const score = projectionScore(rotated.getContext('2d'), rotated.width, rotated.height);
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }

  return bestAngle;
}

function projectionScore(ctx, width, height) {
  if (!ctx) {
    return 0;
  }
  const data = ctx.getImageData(0, 0, width, height).data;
  const rows = new Array(height).fill(0);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const value = data[index];
      if (value < 128) {
        rows[y] += 1;
      }
    }
  }

  const mean = rows.reduce((sum, value) => sum + value, 0) / height;
  let variance = 0;
  for (const row of rows) {
    const diff = row - mean;
    variance += diff * diff;
  }
  return variance;
}

function toBinary(imageData) {
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const luminance = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    const value = luminance > 140 ? 255 : 0;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }
  return imageData;
}

function drawToCanvas(bitmap, maxWidth) {
  const scale = Math.min(1, maxWidth / bitmap.width);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    throw new Error('canvas-unavailable');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  return { canvas, ctx };
}

function rotateCanvas(sourceCanvas, angle) {
  const radians = (angle * Math.PI) / 180;
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.translate(width / 2, height / 2);
  ctx.rotate(radians);
  ctx.drawImage(sourceCanvas, -width / 2, -height / 2);
  return canvas;
}

function loadBitmap(blob) {
  if ('createImageBitmap' in window) {
    return createImageBitmap(blob);
  }
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(blob);
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = (error) => {
      URL.revokeObjectURL(objectUrl);
      reject(error);
    };
    image.src = objectUrl;
  });
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('blob-failed'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
