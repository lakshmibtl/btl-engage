'use client';

import React, { useCallback, useState } from 'react';
import Cropper from 'react-easy-crop';
import { cropAndCompressImage, getCroppedAreaPixels } from '../lib/imageProcess';
import { C, G } from '../lib/theme';

/**
 * Modal cropper for profile avatars (1:1) or general images.
 */
export default function ImageCropModal({
  imageSrc,
  fileName = 'avatar.jpg',
  aspect = 1,
  maxSide = 800,
  quality = 0.8,
  title = 'Crop photo',
  onCancel,
  onConfirm,
}) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const onCropComplete = useCallback((_area, pixels) => {
    setCroppedAreaPixels(pixels);
  }, []);

  const handleConfirm = async () => {
    if (!croppedAreaPixels || busy) return;
    setBusy(true);
    setError('');
    try {
      const file = await cropAndCompressImage(
        imageSrc,
        getCroppedAreaPixels(croppedAreaPixels),
        { maxSide, quality, fileName }
      );
      onConfirm?.(file);
    } catch (e) {
      console.error(e);
      setError(e?.message || 'Could not process image');
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.65)',
        zIndex: 10000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(520px, 100%)',
          background: '#fff',
          borderRadius: 16,
          overflow: 'hidden',
          boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
        }}
      >
        <div style={{ padding: '14px 18px', borderBottom: `1px solid ${C.borderLight}`, fontWeight: 700, fontSize: 15, color: C.heading }}>
          {title}
        </div>

        <div style={{ position: 'relative', width: '100%', height: 320, background: '#111' }}>
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            aspect={aspect}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={onCropComplete}
            showGrid
          />
        </div>

        <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: C.muted, display: 'flex', alignItems: 'center', gap: 10 }}>
            Zoom
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              style={{ flex: 1 }}
            />
          </label>
          {error && <div style={{ color: '#dc2626', fontSize: 12, fontWeight: 600 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                border: `1px solid ${C.border}`,
                background: '#fff',
                fontWeight: 600,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={busy || !croppedAreaPixels}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                border: 'none',
                background: G.brand,
                color: '#fff',
                fontWeight: 700,
                fontSize: 13,
                cursor: busy ? 'wait' : 'pointer',
                opacity: busy || !croppedAreaPixels ? 0.7 : 1,
              }}
            >
              {busy ? 'Processing…' : 'Use photo'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
