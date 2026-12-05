/**
 * Client-side video compress via canvas + MediaRecorder (~540p by default).
 * Falls back to the original file when unsupported or on failure.
 */

const SKIP_UNDER_BYTES = 2.5 * 1024 * 1024;
/** Re-encode large MP4/MOV to WebM when MP4 recorder is unavailable (size first). */
const FORCE_WEBM_OVER_BYTES = 10 * 1024 * 1024;

function pickMimeType() {
  // Prefer MP4 when available (Safari / iOS); WebM second.
  const candidates = [
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return '';
  }
  for (const t of candidates) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

function isMp4OrMovInput(file) {
  const name = String(file?.name || '').toLowerCase();
  const type = String(file?.type || '').toLowerCase();
  return (
    type === 'video/mp4' ||
    type === 'video/quicktime' ||
    /\.mp4$/i.test(name) ||
    /\.m4v$/i.test(name) ||
    /\.mov$/i.test(name)
  );
}

function isWebmRecorderMime(mimeType) {
  return String(mimeType || '').toLowerCase().includes('webm');
}

function loadVideoMetadata(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    video.onloadedmetadata = () => {
      resolve({
        video,
        url,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        revoke: () => {
          try {
            URL.revokeObjectURL(url);
          } catch (_) { /* ignore */ }
        },
      });
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not load video'));
    };
    try {
      video.load();
    } catch (_) { /* ignore */ }
  });
}

/**
 * Compress a video File by re-encoding at maxSide (default 540).
 * @param {File} file
 * @param {{ maxSide?: number, videoBitsPerSecond?: number, forceCompressOverBytes?: number, onProgress?: (pct: number) => void }} opts
 * @returns {Promise<{ file: File, compressed: boolean, skipped?: boolean, reason?: string }>}
 */
export async function compressVideoFile(file, opts = {}) {
  const maxSide = opts.maxSide ?? 540;
  const forceOver = opts.forceCompressOverBytes ?? FORCE_WEBM_OVER_BYTES;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};

  if (!file) {
    throw new Error('No video file');
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { file, compressed: false, skipped: true, reason: 'ssr' };
  }

  const mimeType = pickMimeType();
  if (!mimeType || typeof MediaRecorder === 'undefined') {
    onProgress(100);
    return { file, compressed: false, skipped: true, reason: 'unsupported' };
  }

  // Prefer keeping playable MP4/MOV unless the file is large enough to need a size pass.
  // Re-encoding via MediaRecorder often hangs or produces worse results for camera/WhatsApp MP4s.
  if (isMp4OrMovInput(file) && file.size <= forceOver) {
    onProgress(100);
    return { file, compressed: false, skipped: true, reason: 'keep_original_codec' };
  }

  let meta;
  try {
    meta = await loadVideoMetadata(file);
  } catch (err) {
    onProgress(100);
    return { file, compressed: false, skipped: true, reason: 'load_failed' };
  }

  const { video, width, height, duration, revoke } = meta;
  try {
    const longest = Math.max(width, height) || maxSide;
    const alreadySmall =
      file.size <= SKIP_UNDER_BYTES && longest <= maxSide;

    if (alreadySmall) {
      onProgress(100);
      return { file, compressed: false, skipped: true, reason: 'already_small' };
    }

    const scale = Math.min(1, maxSide / longest);
    const outW = Math.max(2, Math.round((width || maxSide) * scale / 2) * 2);
    const outH = Math.max(2, Math.round((height || maxSide) * scale / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      onProgress(100);
      return { file, compressed: false, skipped: true, reason: 'no_capture' };
    }

    const fps = 24;
    const stream = canvas.captureStream(fps);
    const bits =
      opts.videoBitsPerSecond ??
      Math.min(1_200_000, Math.max(500_000, Math.round((outW * outH * fps) / 12)));

    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: bits,
      });
    } catch (_) {
      onProgress(100);
      return { file, compressed: false, skipped: true, reason: 'recorder_init' };
    }

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const recorded = new Promise((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error('MediaRecorder failed'));
    });

    let raf = 0;
    let stopped = false;
    const draw = () => {
      if (stopped) return;
      try {
        ctx.drawImage(video, 0, 0, outW, outH);
      } catch (_) { /* ignore frame */ }
      if (duration > 0 && Number.isFinite(video.currentTime)) {
        onProgress(Math.min(99, Math.round((video.currentTime / duration) * 100)));
      }
      raf = requestAnimationFrame(draw);
    };

    video.currentTime = 0;
    await video.play().catch(() => {});
    recorder.start(250);
    draw();

    await new Promise((resolve) => {
      const onEnded = () => resolve();
      video.onended = onEnded;
      const ms = Math.min(90_000, Math.max(3000, (duration || 30) * 1000 + 3000));
      setTimeout(resolve, ms);
    });

    stopped = true;
    cancelAnimationFrame(raf);
    try {
      video.pause();
    } catch (_) { /* ignore */ }

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    await recorded;
    stream.getTracks().forEach((t) => t.stop());
    onProgress(100);

    if (!chunks.length) {
      return { file, compressed: false, skipped: true, reason: 'empty_output' };
    }

    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const outType = mimeType.split(';')[0];
    const base = (file.name || 'video').replace(/\.\w+$/, '');
    const outFile = new File(chunks, `${base}.${ext}`, {
      type: outType,
      lastModified: Date.now(),
    });

    if (outFile.size >= file.size) {
      return { file, compressed: false, skipped: true, reason: 'not_smaller' };
    }

    return { file: outFile, compressed: true };
  } catch (err) {
    onProgress(100);
    return { file, compressed: false, skipped: true, reason: err?.message || 'error' };
  } finally {
    revoke();
  }
}
