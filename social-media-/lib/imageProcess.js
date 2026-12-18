/**
 * Client-side image crop + JPEG compress helpers (canvas).
 */

const SKIP_JPEG_UNDER_BYTES = 150 * 1024;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.crossOrigin = 'anonymous';
    img.src = src;
  });
}

/**
 * Create a cropped/scaled JPEG File from an image source and pixel crop rect.
 * @param {string} imageSrc - object URL or data URL
 * @param {{ x: number, y: number, width: number, height: number }} pixelCrop - from react-easy-crop
 * @param {{ maxSide?: number, quality?: number, fileName?: string }} opts
 * @returns {Promise<File>}
 */
export async function cropAndCompressImage(imageSrc, pixelCrop, opts = {}) {
  const maxSide = opts.maxSide ?? 800;
  const quality = opts.quality ?? 0.8;
  const fileName = (opts.fileName || 'image.jpg').replace(/\.\w+$/, '.jpg');

  const image = await loadImage(imageSrc);
  const cropW = Math.max(1, Math.round(pixelCrop.width));
  const cropH = Math.max(1, Math.round(pixelCrop.height));

  const scale = Math.min(1, maxSide / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');

  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    cropW,
    cropH,
    0,
    0,
    outW,
    outH
  );

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('JPEG encode failed'))),
      'image/jpeg',
      quality
    );
  });

  return new File([blob], fileName, { type: 'image/jpeg', lastModified: Date.now() });
}

/**
 * Compress a File/Blob without cropping (full image, scaled JPEG).
 * Defaults favor smaller uploads (1280px side, ~0.72 quality).
 * @param {File|Blob} file
 * @param {{ maxSide?: number, quality?: number }} opts
 * @returns {Promise<File>}
 */
export async function compressImageFile(file, opts = {}) {
  const maxSide = opts.maxSide ?? 1280;
  const quality = opts.quality ?? 0.72;
  const src = URL.createObjectURL(file);
  try {
    const image = await loadImage(src);
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const outW = Math.max(1, Math.round(image.width * scale));
    const outH = Math.max(1, Math.round(image.height * scale));

    // Already small enough JPEG — skip re-encode
    if (scale === 1 && file.type === 'image/jpeg' && file.size <= SKIP_JPEG_UNDER_BYTES) {
      return file instanceof File
        ? file
        : new File([file], 'image.jpg', { type: 'image/jpeg' });
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');
    ctx.drawImage(image, 0, 0, outW, outH);

    let q = quality;
    let blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('JPEG encode failed'))),
        'image/jpeg',
        q
      );
    });

    // If still large (>1.5 MB), re-encode once at lower quality / smaller side
    if (blob.size > 1.5 * 1024 * 1024) {
      q = Math.min(q, 0.6);
      const shrink = Math.min(1, 1024 / Math.max(outW, outH));
      if (shrink < 1) {
        const w2 = Math.max(1, Math.round(outW * shrink));
        const h2 = Math.max(1, Math.round(outH * shrink));
        canvas.width = w2;
        canvas.height = h2;
        ctx.drawImage(image, 0, 0, w2, h2);
      }
      blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('JPEG encode failed'))),
          'image/jpeg',
          q
        );
      });
    }

    const base = (file.name || 'image').replace(/\.\w+$/, '');
    const out = new File([blob], `${base}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
    // Prefer compressed when smaller; otherwise keep original only if already JPEG and smaller
    if (out.size >= file.size && file.type === 'image/jpeg') {
      return file instanceof File ? file : out;
    }
    return out;
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Convert react-easy-crop percent crop to pixels. */
export function getCroppedAreaPixels(croppedAreaPixels) {
  return {
    x: croppedAreaPixels.x,
    y: croppedAreaPixels.y,
    width: croppedAreaPixels.width,
    height: croppedAreaPixels.height,
  };
}

/**
 * Compress an uploaded image File and return a compact base64 data URL.
 */
export async function fileToCompressedDataUrl(file, opts = {}) {
  if (!file || !String(file.type || '').startsWith('image/')) {
    throw new Error('Please choose a valid image file.');
  }
  const maxSide = opts.maxSide ?? 400;
  const quality = opts.quality ?? 0.82;
  let processed = file;
  try {
    processed = await compressImageFile(file, { maxSide, quality });
  } catch (_) {
    // Fall back to original file when canvas decode fails (e.g., SVG).
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(processed);
  });
}
