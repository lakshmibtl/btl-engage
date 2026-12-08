'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, ImagePlus, Camera, Video, Plus, RefreshCw, ArrowLeft } from 'lucide-react';
import { C, G } from '../lib/theme';
import { compressImageFile } from '../lib/imageProcess';
import { compressVideoFile } from '../lib/videoProcess';
import {
  MEDIA_ACCEPT,
  VIDEO_MAX_BYTES,
  assertAuthenticated,
  classifyComposerFiles,
  friendlyMediaError,
  formatFileSize,
  isVideoFile,
} from '../lib/postMedia';
import { getApiUrl } from '../lib/config';
import useResponsive from '../lib/useResponsive';
import MentionInput from './MentionInput';

const PREPARE_MS = 20_000;
const SUCCESS_MS = 900;
const SHEET_W = 420;
const GALLERY_ID = 'btl-media-gallery';
const PHOTO_ID = 'btl-media-photo';
const VIDEO_ID = 'btl-media-video';

function uid() {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function fileKey(f) {
  return `${f?.name || ''}|${f?.size || 0}|${f?.lastModified || 0}`;
}

function raceTimeout(promise, ms, fallback) {
  let t;
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((resolve) => {
      t = setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

/**
 * Brand-new Instagram-style mobile media composer.
 * Contract unchanged: onShare({ files, caption, onProgress }).
 */
export default function MediaUploadModal({
  open,
  onClose,
  onShare,
  initialCaption = '',
  showToast,
}) {
  const { isMobile } = useResponsive();
  const galleryRef = useRef(null);
  const photoRef = useRef(null);
  const videoRef = useRef(null);
  const liveVideoRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const recordTimerRef = useRef(null);

  const genRef = useRef(0);
  const inflightRef = useRef(0);
  const itemsRef = useRef([]);

  const [caption, setCaption] = useState('');
  const [items, setItems] = useState([]);
  const [active, setActive] = useState(0);
  const [preparing, setPreparing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [toast, setToast] = useState(null);
  const [cameraMode, setCameraMode] = useState(null); // null | 'photo' | 'video'
  const [cameraFacing, setCameraFacing] = useState('user');
  const [cameraError, setCameraError] = useState('');
  const [cameraLoading, setCameraLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  itemsRef.current = items;

  const busy = preparing || sharing;
  const readyItems = items.filter((it) => it.status === 'ready' && it.file);
  const canShare = !busy && readyItems.length > 0;
  const overall = items.length
    ? Math.round(items.reduce((s, it) => s + (Number(it.percent) || 0), 0) / items.length)
    : 0;

  const stopCameraStream = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.ondataavailable = null;
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    recorderRef.current = null;
    chunksRef.current = [];
    setRecording(false);
    setRecordSeconds(0);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try { t.stop(); } catch { /* ignore */ }
      });
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      try { liveVideoRef.current.srcObject = null; } catch { /* ignore */ }
    }
  };

  // Reset every open
  useEffect(() => {
    if (!open) {
      stopCameraStream();
      setCameraMode(null);
      setCameraError('');
      return undefined;
    }
    genRef.current += 1;
    inflightRef.current = 0;
    setCaption(initialCaption || '');
    setToast(null);
    setPreparing(false);
    setSharing(false);
    setCameraMode(null);
    setCameraError('');
    setActive(0);
    setItems((prev) => {
      prev.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
      return [];
    });
    itemsRef.current = [];
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (cameraMode && liveVideoRef.current && streamRef.current) {
      if (liveVideoRef.current.srcObject !== streamRef.current) {
        liveVideoRef.current.srcObject = streamRef.current;
      }
      liveVideoRef.current.play().catch(() => {});
    }
  }, [cameraMode, cameraLoading]);

  useEffect(
    () => () => {
      stopCameraStream();
      itemsRef.current.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
    },
    []
  );

  if (!open) return null;

  const ping = (text, type = 'info') => {
    const msg = String(text || '').trim();
    if (!msg) return;
    setToast({ text: msg, type });
    showToast?.(msg);
  };

  const patch = (id, partial) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...partial } : it)));
  };

  const closeAll = () => {
    stopCameraStream();
    setCameraMode(null);
    setCameraError('');
    genRef.current += 1;
    inflightRef.current = 0;
    setPreparing(false);
    setSharing(false);
    setItems((prev) => {
      prev.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
      return [];
    });
    itemsRef.current = [];
    setToast(null);
    onClose?.();
  };

  const startLiveCamera = async (mode, facing = cameraFacing) => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraMode(null);
      ping('Live camera is blocked on non-HTTPS pages; opening file picker instead.', 'info');
      (mode === 'video' ? videoRef.current : photoRef.current)?.click();
      return;
    }

    stopCameraStream();
    setCameraMode(mode);
    setCameraError('');
    setCameraLoading(true);

    try {
      let stream = null;
      const videoConstraint = { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } };
      if (mode === 'video') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: true });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
        }
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
      }
      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play().catch(() => {});
      }
    } catch (err) {
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError('Camera permission was blocked. Allow camera access in your browser address bar, or pick a file below.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError('No camera device was detected on this computer.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setCameraError('Camera is currently in use by another app.');
      } else {
        setCameraError(err?.message || 'Could not start camera.');
      }
    } finally {
      setCameraLoading(false);
    }
  };

  const capturePhotoFrame = async () => {
    const vid = liveVideoRef.current;
    if (!vid || !vid.videoWidth || !vid.videoHeight) {
      ping('Camera is still warming up…', 'info');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) {
      ping('Could not capture photo.', 'error');
      return;
    }
    const file = new File([blob], `camera-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
    stopCameraStream();
    setCameraMode(null);
    await addFiles([file]);
  };

  const startVideoRecording = () => {
    if (!streamRef.current || typeof MediaRecorder === 'undefined') {
      setCameraError('Video recording is not supported in this browser.');
      return;
    }
    const candidates = [
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
    chunksRef.current = [];
    try {
      const recorder = mimeType
        ? new MediaRecorder(streamRef.current, { mimeType })
        : new MediaRecorder(streamRef.current);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const finalMime = recorder.mimeType || mimeType || 'video/webm';
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        chunksRef.current = [];
        if (blob.size === 0) {
          ping('No video frames were recorded.', 'error');
          return;
        }
        const file = new File([blob], `camera-video-${Date.now()}.${ext}`, { type: finalMime });
        stopCameraStream();
        setCameraMode(null);
        await addFiles([file]);
      };

      recorder.start(250);
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setCameraError(err?.message || 'Unable to start video recording.');
    }
  };

  const stopVideoRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    setRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
  };

  const markReady = (id, file) => {
    const preview = URL.createObjectURL(file);
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        if (it.preview && it.preview !== preview) {
          try {
            URL.revokeObjectURL(it.preview);
          } catch {
            /* ignore */
          }
        }
        return {
          ...it,
          file,
          preview,
          size: file.size,
          status: 'ready',
          percent: 100,
          error: null,
        };
      })
    );
  };

  const prepareOne = async (row, gen) => {
    patch(row.id, { status: 'preparing', percent: 8, error: null });
    try {
      if (row.kind === 'video') {
        if (row.raw.size > VIDEO_MAX_BYTES) {
          patch(row.id, { status: 'error', percent: 0, error: 'Max 50 MB' });
          ping(`"${row.name}" is over 50 MB.`, 'error');
          return;
        }
        const before = row.raw.size;
        const result = await raceTimeout(
          compressVideoFile(row.raw, {
            maxSide: 540,
            videoBitsPerSecond: 1_000_000,
            onProgress: (pct) => {
              if (gen !== genRef.current) return;
              patch(row.id, {
                status: 'preparing',
                percent: Math.max(8, Math.min(99, Number(pct) || 0)),
              });
            },
          }),
          PREPARE_MS,
          { file: row.raw, compressed: false, reason: 'timeout' }
        );
        if (gen !== genRef.current) {
          markReady(row.id, row.raw);
          return;
        }
        const out = result.file || row.raw;
        if (out.size > VIDEO_MAX_BYTES) {
          patch(row.id, { status: 'error', percent: 0, error: 'Still over 50 MB' });
          return;
        }
        if (result.compressed) {
          ping(`${row.name}: ${formatFileSize(before)} → ${formatFileSize(out.size)}`, 'ok');
        }
        markReady(row.id, out);
        return;
      }

      const before = row.raw.size;
      const out = await raceTimeout(
        compressImageFile(row.raw, { maxSide: 1280, quality: 0.7 }),
        PREPARE_MS,
        row.raw
      );
      if (gen !== genRef.current) {
        markReady(row.id, row.raw);
        return;
      }
      if (out.size < before) {
        ping(`${row.name}: ${formatFileSize(before)} → ${formatFileSize(out.size)}`, 'ok');
      }
      markReady(row.id, out);
    } catch (err) {
      console.error(err);
      if (gen !== genRef.current) {
        markReady(row.id, row.raw);
        return;
      }
      if (row.raw && (row.kind !== 'video' || row.raw.size <= VIDEO_MAX_BYTES)) {
        ping(`${row.name}: using original file.`, 'info');
        markReady(row.id, row.raw);
      } else {
        const msg = friendlyMediaError(err) || 'Could not prepare';
        patch(row.id, { status: 'error', percent: 0, error: msg });
        ping(msg, 'error');
      }
    }
  };

  const prepareAll = async (rows, gen) => {
    inflightRef.current += 1;
    setPreparing(true);
    try {
      for (const row of rows) {
        if (gen !== genRef.current) {
          markReady(row.id, row.raw);
          continue;
        }
        await prepareOne(row, gen);
      }
    } finally {
      inflightRef.current = Math.max(0, inflightRef.current - 1);
      if (inflightRef.current === 0) setPreparing(false);
    }
  };

  const addFiles = async (list) => {
    const files = Array.from(list || []);
    if (!files.length || busy) return;

    const { images, videos } = classifyComposerFiles(files, {
      showToast: (m) => ping(m, 'error'),
    });
    const queue = [...videos, ...images];
    if (!queue.length) return;

    const prev = itemsRef.current;
    const seen = new Set(prev.map((it) => fileKey(it.raw)));
    const rows = [];
    for (const file of queue) {
      const key = fileKey(file);
      if (seen.has(key)) continue;
      seen.add(key);
      const kind = isVideoFile(file) ? 'video' : 'image';
      rows.push({
        id: uid(),
        name: file.name || (kind === 'video' ? 'video.mp4' : 'photo.jpg'),
        size: file.size || 0,
        kind,
        raw: file,
        file: null,
        preview: URL.createObjectURL(file),
        status: 'preparing',
        percent: 8,
        error: null,
      });
    }
    if (!rows.length) {
      ping('Those files are already added.', 'info');
      return;
    }

    const next = [...prev, ...rows];
    setItems(next);
    itemsRef.current = next;
    if (prev.length === 0) setActive(0);

    const gen = ++genRef.current;
    await prepareAll(rows, gen);
  };

  const onPick = async (e) => {
    const list = e.target?.files;
    // Snapshot before clearing — FileList is live and empties when value is reset.
    const files = list && list.length ? Array.from(list) : [];
    e.target.value = '';
    if (!files.length) return;
    await addFiles(files);
  };

  const removeAt = (idx) => {
    setItems((prev) => {
      const copy = [...prev];
      const [rm] = copy.splice(idx, 1);
      if (rm?.preview) URL.revokeObjectURL(rm.preview);
      return copy;
    });
    setActive((a) => {
      if (idx < a) return a - 1;
      if (idx === a) return Math.max(0, a - 1);
      return a;
    });
  };

  const share = async () => {
    if (!canShare) {
      ping(
        busy
          ? 'Still preparing your file…'
            : items.length
            ? 'Wait until files show Ready, then tap Share.'
            : 'Tap Choose file first, then Share.',
        busy ? 'info' : 'error'
      );
      return;
    }
    const ready = items.filter((it) => it.status === 'ready' && it.file);
    if (!ready.length) return;

    setSharing(true);
    setToast(null);
    ready.forEach((it) => patch(it.id, { status: 'uploading', percent: 4, error: null }));

    try {
      await assertAuthenticated(getApiUrl());
      await onShare?.({
        files: ready.map((it) => it.file),
        caption: String(caption || '').trim(),
        onProgress: (info) => {
          if (!info) return;
          const total = Number(info.fileTotal) || ready.length || 1;
          let idx = Number(info.fileIndex);
          if (!Number.isFinite(idx) || idx < 0) {
            const pct = Math.max(0, Math.min(90, Number(info.percent) || 0));
            idx = Math.min(total - 1, Math.floor((pct / 90) * total));
          }
          const filePct =
            info.filePercent != null
              ? Number(info.filePercent)
              : Math.max(0, Math.min(100, Number(info.percent) || 0));
          const target = ready[idx];
          if (target) {
            patch(target.id, {
              status: 'uploading',
              percent: Math.max(4, Math.min(100, filePct)),
            });
            for (let j = 0; j < idx; j += 1) {
              patch(ready[j].id, { status: 'done', percent: 100 });
            }
          }
          if (/publishing|uploaded/i.test(String(info.label || ''))) {
            ready.forEach((it) => patch(it.id, { status: 'done', percent: 100 }));
          }
        },
      });
      ready.forEach((it) => patch(it.id, { status: 'done', percent: 100 }));
      ping('Posted!', 'ok');
      await new Promise((r) => setTimeout(r, SUCCESS_MS));
      closeAll();
    } catch (err) {
      console.error(err);
      const msg = friendlyMediaError(err);
      ping(msg, 'error');
      setItems((prev) =>
        prev.map((it) =>
          it.status === 'uploading'
            ? { ...it, status: 'error', error: msg, percent: it.percent || 0 }
            : it
        )
      );
    } finally {
      setSharing(false);
    }
  };

  const current = items[active] || items[0];
  const step = cameraMode ? 'camera' : items.length ? 'compose' : 'pick';
  const formatClock = (secs) => `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;

  const toastTone = {
    error: { bg: '#FEF2F2', border: '#FECACA', color: '#991B1B' },
    ok: { bg: '#ECFDF5', border: '#A7F3D0', color: '#065F46' },
    info: { bg: '#EFF6FF', border: '#BFDBFE', color: '#1E40AF' },
  }[toast?.type || 'info'];

  const statusText = (it) => {
    if (it.error) return it.error;
    if (it.status === 'preparing') return `Preparing ${Math.round(it.percent || 0)}%`;
    if (it.status === 'uploading') return `Uploading ${Math.round(it.percent || 0)}%`;
    if (it.status === 'ready') return 'Ready';
    if (it.status === 'done') return 'Done';
    return 'Waiting';
  };

  const fill = (it) => {
    if (it.status === 'error') return '#DC2626';
    if (it.status === 'ready' || it.status === 'done') return '#059669';
    return G.brand || '#0047AB';
  };

  const sheet = isMobile
    ? {
        width: '100%',
        height: '100dvh',
        maxHeight: '100dvh',
        borderRadius: 0,
        background: '#fff',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }
    : {
        width: '100%',
        maxWidth: SHEET_W,
        height: 'min(780px, 94vh)',
        borderRadius: 20,
        background: '#fff',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxShadow: '0 28px 80px rgba(15,23,42,0.4)',
      };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New post"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        background: isMobile ? '#fff' : 'rgba(15,23,42,0.75)',
        display: 'flex',
        alignItems: isMobile ? 'stretch' : 'center',
        justifyContent: 'center',
        padding: isMobile ? 0 : 16,
      }}
      onClick={() => {
        if (!busy && !isMobile) closeAll();
      }}
    >
      <style>{`
        @keyframes muPulse { 0%,100%{opacity:.55} 50%{opacity:1} }
        .mu-pulse { animation: muPulse 1s ease-in-out infinite; }
      `}</style>

      <div style={sheet} onClick={(e) => e.stopPropagation()}>
        {/* Top bar */}
        <header
          style={{
            display: 'grid',
            gridTemplateColumns: '56px 1fr 72px',
            alignItems: 'center',
            minHeight: 56,
            paddingTop: isMobile ? 'max(8px, env(safe-area-inset-top))' : 8,
            paddingInline: 8,
            borderBottom: `1px solid ${C.borderLight || '#E2E8F0'}`,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            aria-label="Close"
            disabled={sharing}
            onClick={closeAll}
            style={{
              border: 'none',
              background: 'transparent',
              width: 48,
              height: 48,
              display: 'grid',
              placeItems: 'center',
              cursor: sharing ? 'not-allowed' : 'pointer',
              color: C.heading,
            }}
          >
            <X size={24} />
          </button>
          <div
            style={{
              textAlign: 'center',
              fontWeight: 800,
              fontSize: 16,
              color: C.heading,
            }}
          >
            New post
          </div>
          <button
            type="button"
            onClick={share}
            disabled={!canShare}
            style={{
              border: 'none',
              background: 'transparent',
              color: G.brand || '#0047AB',
              fontWeight: 800,
              fontSize: 15,
              height: 48,
              opacity: canShare ? 1 : 0.35,
              cursor: canShare ? 'pointer' : 'not-allowed',
            }}
          >
            {sharing ? '…' : preparing ? '…' : 'Share'}
          </button>
        </header>

        {toast?.text ? (
          <div
            role="status"
            style={{
              margin: '10px 14px 0',
              padding: '10px 12px',
              borderRadius: 12,
              background: toastTone.bg,
              border: `1px solid ${toastTone.border}`,
              color: toastTone.color,
              fontSize: 13,
              fontWeight: 600,
              display: 'flex',
              gap: 8,
              flexShrink: 0,
            }}
          >
            <span style={{ flex: 1 }}>{toast.text}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setToast(null)}
              style={{
                border: 'none',
                background: 'transparent',
                color: toastTone.color,
                cursor: 'pointer',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <X size={16} />
            </button>
          </div>
        ) : null}

        {busy ? (
          <div
            role="status"
            aria-live="polite"
            style={{
              margin: '10px 14px 0',
              padding: '12px 14px',
              borderRadius: 14,
              background: '#EFF6FF',
              border: '1px solid #BFDBFE',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginBottom: 8,
                fontWeight: 800,
                fontSize: 13,
                color: '#1E40AF',
              }}
            >
              <span>{sharing ? 'Uploading…' : 'Preparing…'}</span>
              <span>{overall}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={overall}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Overall progress"
              style={{
                height: 12,
                borderRadius: 999,
                background: '#DBEAFE',
                overflow: 'hidden',
              }}
            >
              <div
                className={overall < 12 ? 'mu-pulse' : undefined}
                style={{
                  height: '100%',
                  width: `${Math.max(8, overall)}%`,
                  background: G.brand || '#0047AB',
                  borderRadius: 999,
                  transition: 'width .2s ease',
                }}
              />
            </div>
          </div>
        ) : null}

        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {step === 'camera' ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#0B1220', color: '#fff', minHeight: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', background: 'rgba(15,23,42,0.85)', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => { stopCameraStream(); setCameraMode(null); setCameraError(''); }}
                  style={{ border: 'none', background: 'rgba(255,255,255,0.14)', color: '#fff', borderRadius: 10, padding: '7px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <ArrowLeft size={15} /> Back
                </button>
                <span style={{ fontSize: 13, fontWeight: 700, color: recording ? '#FCA5A5' : '#E2E8F0' }}>
                  {recording ? `● REC ${formatClock(recordSeconds)}` : cameraMode === 'video' ? 'Record Video' : 'Take Photo'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
                    setCameraFacing(nextFacing);
                    startLiveCamera(cameraMode, nextFacing);
                  }}
                  title="Switch camera"
                  style={{ border: 'none', background: 'rgba(255,255,255,0.14)', color: '#fff', borderRadius: 10, padding: '7px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <RefreshCw size={14} /> Flip
                </button>
              </div>

              <div style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', background: '#000' }}>
                {cameraError ? (
                  <div style={{ padding: 24, textAlign: 'center', maxWidth: 320, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                    <Camera size={38} color="#94A3B8" />
                    <div style={{ fontSize: 14, color: '#E2E8F0', lineHeight: 1.5 }}>{cameraError}</div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                      <button
                        type="button"
                        onClick={() => startLiveCamera(cameraMode, cameraFacing)}
                        style={{ border: 'none', background: G.brand || '#0047AB', color: '#fff', borderRadius: 10, padding: '10px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Try Again
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const mode = cameraMode;
                          stopCameraStream();
                          setCameraMode(null);
                          (mode === 'video' ? videoRef.current : photoRef.current)?.click();
                        }}
                        style={{ border: '1px solid rgba(255,255,255,0.3)', background: 'transparent', color: '#fff', borderRadius: 10, padding: '10px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Choose file instead
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <video
                      ref={liveVideoRef}
                      autoPlay
                      playsInline
                      muted
                      style={{ width: '100%', height: '100%', objectFit: 'cover', transform: cameraFacing === 'user' ? 'scaleX(-1)' : 'none' }}
                    />
                    {cameraLoading && (
                      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.6)', fontSize: 14, fontWeight: 700 }}>
                        Opening camera…
                      </div>
                    )}
                  </>
                )}
              </div>

              {!cameraError && (
                <div style={{ padding: '18px 20px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, background: '#0F172A', flexShrink: 0 }}>
                  {cameraMode === 'photo' ? (
                    <button
                      type="button"
                      disabled={cameraLoading}
                      onClick={capturePhotoFrame}
                      aria-label="Capture photo"
                      style={{ width: 68, height: 68, borderRadius: '50%', border: '4px solid #fff', background: G.brand || '#2563EB', cursor: cameraLoading ? 'not-allowed' : 'pointer', display: 'grid', placeItems: 'center', color: '#fff', boxShadow: '0 6px 20px rgba(0,0,0,0.4)' }}
                    >
                      <Camera size={26} />
                    </button>
                  ) : !recording ? (
                    <button
                      type="button"
                      disabled={cameraLoading}
                      onClick={startVideoRecording}
                      style={{ border: 'none', background: '#EF4444', color: '#fff', borderRadius: 999, padding: '14px 28px', fontSize: 15, fontWeight: 800, cursor: cameraLoading ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 10 }}
                    >
                      <Video size={18} /> Start Recording
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopVideoRecording}
                      style={{ border: '3px solid #fff', background: '#DC2626', color: '#fff', borderRadius: 999, padding: '14px 28px', fontSize: 15, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 10 }}
                    >
                      Stop Recording ({formatClock(recordSeconds)})
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : step === 'pick' ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '28px 20px',
                gap: 0,
                background: '#FAFBFC',
              }}
            >
              <div
                style={{
                  width: 96,
                  height: 96,
                  borderRadius: '50%',
                  background: '#DBEAFE',
                  color: G.brand || '#0047AB',
                  display: 'grid',
                  placeItems: 'center',
                  marginBottom: 20,
                }}
              >
                <ImagePlus size={42} strokeWidth={1.75} />
              </div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 22,
                  fontWeight: 800,
                  color: C.heading,
                  textAlign: 'center',
                }}
              >
                Create a post
              </h2>
              <p
                style={{
                  margin: '10px 0 0',
                  fontSize: 14,
                  lineHeight: 1.45,
                  color: C.muted,
                  textAlign: 'center',
                  maxWidth: 280,
                }}
              >
                Photos & videos only · JPG PNG GIF WebP · MP4 WebM MOV · 50 MB max
              </p>
              <p
                style={{
                  margin: '12px 0 0',
                  fontSize: 13,
                  fontWeight: 700,
                  color: C.heading,
                  textAlign: 'center',
                  maxWidth: 300,
                }}
              >
                Tap Choose file, pick a photo or video, then Share
              </p>

              <div
                style={{
                  width: '100%',
                  maxWidth: 320,
                  marginTop: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                {/* Native label→input: most reliable way to open the OS file dialog */}
                <label
                  htmlFor={busy ? undefined : GALLERY_ID}
                  data-ui-test="choose-file-btn"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    minHeight: 52,
                    borderRadius: 14,
                    border: 'none',
                    background: G.brand || '#0047AB',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: 16,
                    cursor: busy ? 'not-allowed' : 'pointer',
                    opacity: busy ? 0.55 : 1,
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <ImagePlus size={20} /> Choose file
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startLiveCamera('photo', cameraFacing)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    minHeight: 52,
                    borderRadius: 14,
                    background: '#fff',
                    color: C.heading,
                    border: `1.5px solid ${C.border || '#CBD5E1'}`,
                    fontWeight: 700,
                    fontSize: 15,
                    cursor: busy ? 'not-allowed' : 'pointer',
                    opacity: busy ? 0.55 : 1,
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <Camera size={18} /> Take photo
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startLiveCamera('video', cameraFacing)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    minHeight: 52,
                    borderRadius: 14,
                    background: '#fff',
                    color: C.heading,
                    border: `1.5px solid ${C.border || '#CBD5E1'}`,
                    fontWeight: 700,
                    fontSize: 15,
                    cursor: busy ? 'not-allowed' : 'pointer',
                    opacity: busy ? 0.55 : 1,
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <Video size={18} /> Record video
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Preview */}
              <div
                style={{
                  background: '#0B1220',
                  minHeight: '34vh',
                  maxHeight: '40vh',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                  padding: 8,
                }}
              >
                {current?.preview ? (
                  current.kind === 'video' ? (
                    <video
                      key={current.id}
                      src={current.preview}
                      controls
                      playsInline
                      style={{
                        maxWidth: '100%',
                        maxHeight: '36vh',
                        borderRadius: 10,
                        background: '#000',
                      }}
                    />
                  ) : (
                    <img
                      key={current.id}
                      src={current.preview}
                      alt=""
                      style={{
                        maxWidth: '100%',
                        maxHeight: '36vh',
                        objectFit: 'contain',
                        borderRadius: 10,
                      }}
                    />
                  )
                ) : null}
              </div>

              {/* Filmstrip + queue */}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  padding: '12px 14px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    gap: 10,
                    overflowX: 'auto',
                    paddingBottom: 4,
                  }}
                >
                  {items.map((it, idx) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setActive(idx)}
                      style={{
                        width: 64,
                        height: 64,
                        borderRadius: 12,
                        overflow: 'hidden',
                        border:
                          idx === active
                            ? `2px solid ${G.brand || '#0047AB'}`
                            : '2px solid transparent',
                        padding: 0,
                        flexShrink: 0,
                        background: '#0B1220',
                        cursor: 'pointer',
                        position: 'relative',
                      }}
                    >
                      {it.kind === 'video' ? (
                        <video
                          src={it.preview}
                          muted
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <img
                          src={it.preview}
                          alt=""
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      )}
                    </button>
                  ))}
                  <label
                    htmlFor={busy ? undefined : GALLERY_ID}
                    aria-label="Add more"
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 12,
                      border: `1.5px dashed ${C.border || '#94A3B8'}`,
                      display: 'grid',
                      placeItems: 'center',
                      color: C.muted,
                      cursor: busy ? 'not-allowed' : 'pointer',
                      flexShrink: 0,
                      background: '#F8FAFC',
                      opacity: busy ? 0.5 : 1,
                      boxSizing: 'border-box',
                    }}
                  >
                    <Plus size={22} />
                  </label>
                </div>

                {items.map((it, idx) => (
                  <div
                    key={`row-${it.id}`}
                    style={{
                      display: 'flex',
                      gap: 12,
                      alignItems: 'center',
                      padding: 12,
                      borderRadius: 14,
                      border: `1px solid ${
                        idx === active ? G.brand || '#0047AB' : C.borderLight || '#E2E8F0'
                      }`,
                      background: '#fff',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 8,
                          marginBottom: 4,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: C.heading,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {it.name}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 800,
                            color: fill(it),
                            flexShrink: 0,
                          }}
                        >
                          {Math.round(it.percent || 0)}%
                        </div>
                      </div>
                      <div style={{ fontSize: 11, color: C.muted, marginBottom: 8 }}>
                        {formatFileSize(it.size)} · {it.kind} · {statusText(it)}
                      </div>
                      <div
                        role="progressbar"
                        aria-valuenow={Math.round(it.percent || 0)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${it.name} progress`}
                        data-ui-test="file-progress"
                        style={{
                          height: 12,
                          borderRadius: 999,
                          background: '#E2E8F0',
                          border: '1px solid #CBD5E1',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          className={
                            (it.status === 'preparing' || it.status === 'uploading') &&
                            (it.percent || 0) < 15
                              ? 'mu-pulse'
                              : undefined
                          }
                          style={{
                            height: '100%',
                            width: `${Math.max(
                              it.status === 'preparing' || it.status === 'uploading' ? 8 : 0,
                              Math.min(100, it.percent || 0)
                            )}%`,
                            background: fill(it),
                            borderRadius: 999,
                            transition: 'width .2s ease',
                          }}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove"
                      disabled={sharing}
                      onClick={() => removeAt(idx)}
                      style={{
                        border: 'none',
                        background: '#F1F5F9',
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        display: 'grid',
                        placeItems: 'center',
                        color: C.muted,
                        cursor: sharing ? 'not-allowed' : 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}

                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: C.muted,
                    letterSpacing: 0.3,
                    textTransform: 'uppercase',
                  }}
                >
                  Caption
                </label>
                <MentionInput
                  multiline
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Write a caption… (@ to mention)"
                  disabled={sharing}
                  rows={3}
                  dropdownPlacement="top"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    border: `1px solid ${C.border || '#CBD5E1'}`,
                    borderRadius: 14,
                    padding: 14,
                    fontSize: 15,
                    fontFamily: 'inherit',
                    resize: 'none',
                    outline: 'none',
                    color: C.text,
                  }}
                />
              </div>

              {/* Sticky share footer */}
              <div
                style={{
                  display: 'flex',
                  gap: 10,
                  padding: '12px 14px',
                  paddingBottom: isMobile
                    ? 'max(12px, env(safe-area-inset-bottom))'
                    : 14,
                  borderTop: `1px solid ${C.borderLight || '#E2E8F0'}`,
                  background: '#fff',
                  flexShrink: 0,
                }}
              >
                <button
                  type="button"
                  onClick={closeAll}
                  disabled={sharing}
                  style={{
                    flex: 1,
                    minHeight: 52,
                    borderRadius: 14,
                    border: `1.5px solid ${C.border || '#CBD5E1'}`,
                    background: '#fff',
                    fontWeight: 800,
                    fontSize: 15,
                    color: C.heading,
                    cursor: sharing ? 'not-allowed' : 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={share}
                  disabled={!canShare}
                  data-ui-test="share"
                  style={{
                    flex: 1.5,
                    minHeight: 52,
                    borderRadius: 14,
                    border: 'none',
                    background: G.brand || '#0047AB',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: 15,
                    opacity: canShare ? 1 : 0.45,
                    cursor: canShare ? 'pointer' : 'not-allowed',
                  }}
                >
                  {sharing
                    ? `Uploading ${overall}%`
                    : preparing
                      ? `Preparing ${overall}%`
                      : `Share${readyItems.length ? ` (${readyItems.length})` : ''}`}
                </button>
              </div>
            </>
          )}
        </div>

        {/*
          File inputs must stay in the document (not display:none / clip:rect) so
          native <label htmlFor> can open the OS picker on mobile browsers.
        */}
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: -9999,
            top: 0,
            width: 200,
            height: 40,
            overflow: 'hidden',
            opacity: 0.01,
          }}
        >
          <input
            ref={galleryRef}
            id={GALLERY_ID}
            data-ui-test="gallery"
            type="file"
            accept={MEDIA_ACCEPT}
            multiple
            onChange={onPick}
            tabIndex={-1}
          />
          <input
            ref={photoRef}
            id={PHOTO_ID}
            data-ui-test="photo"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={onPick}
            tabIndex={-1}
          />
          <input
            ref={videoRef}
            id={VIDEO_ID}
            data-ui-test="video"
            type="file"
            accept="video/*"
            capture="environment"
            onChange={onPick}
            tabIndex={-1}
          />
        </div>
      </div>
    </div>
  );
}
