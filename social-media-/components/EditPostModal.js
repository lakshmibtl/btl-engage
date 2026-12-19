'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, ImagePlus, Video, Loader2 } from 'lucide-react';
import { C, G, P } from '../lib/theme';
import { getApiUrl } from '../lib/config';
import { compressImageFile } from '../lib/imageProcess';
import { compressVideoFile } from '../lib/videoProcess';
import { classifyComposerFiles, friendlyMediaError, isVideoFile, MEDIA_ACCEPT } from '../lib/postMedia';
import { updatePostContent } from '../lib/postCrud';
import { toast } from '../lib/toast';
import MentionInput from './MentionInput';

/**
 * Shared Edit Post modal supporting caption text plus adding/removing photos & videos.
 * post shape: { id, type, text, images: [{ id, url }], videos: [{ id, url }] }
 */
export default function EditPostModal({
  open,
  post,
  allowedMentionUsers = null,
  onClose,
  onSaved,
}) {
  const fileInputRef = useRef(null);
  const [text, setText] = useState('');
  const [keptImages, setKeptImages] = useState([]);
  const [keptVideos, setKeptVideos] = useState([]);
  const [newItems, setNewItems] = useState([]); // { id, file, url, isVideo }
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(null);

  useEffect(() => {
    if (!open || !post) return;
    setText(post.text || '');
    setKeptImages(Array.isArray(post.images) ? post.images.filter((x) => x?.id || x?.url) : []);
    setKeptVideos(Array.isArray(post.videos) ? post.videos.filter((x) => x?.id || x?.url) : []);
    setNewItems([]);
    setPreparing(false);
    setSaving(false);
    setProgress(null);
  }, [open, post]);

  useEffect(() => {
    return () => {
      newItems.forEach((it) => {
        if (it?.url?.startsWith('blob:')) {
          try { URL.revokeObjectURL(it.url); } catch {}
        }
      });
    };
  }, [newItems]);

  if (!open || !post) return null;

  const busy = preparing || saving;
  const totalMediaCount = keptImages.length + keptVideos.length + newItems.length;
  const canSave = !busy && (text.trim().length > 0 || totalMediaCount > 0);

  const handlePickFiles = async (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) return;

    const { images, videos } = classifyComposerFiles(picked, { showToast: (m) => toast.error(m) });
    const all = [...images, ...videos];
    if (all.length === 0) return;

    setPreparing(true);
    try {
      const prepared = [];
      for (const rawFile of all) {
        const video = isVideoFile(rawFile);
        let processed = rawFile;
        try {
          processed = video
            ? await compressVideoFile(rawFile)
            : await compressImageFile(rawFile, { maxSide: 1600, quality: 0.85 });
        } catch {
          processed = rawFile;
        }
        prepared.push({
          id: `new-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file: processed,
          url: URL.createObjectURL(processed),
          isVideo: video,
        });
      }
      setNewItems((prev) => [...prev, ...prepared]);
    } finally {
      setPreparing(false);
    }
  };

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    if (!canSave) return;
    setSaving(true);
    setProgress({ label: 'Saving…', percent: 10 });
    try {
      const result = await updatePostContent({
        apiBase: getApiUrl(),
        id: post.id,
        type: post.type || 'post--post',
        text: text.trim(),
        imageIds: keptImages.map((x) => x.id).filter(Boolean),
        videoIds: keptVideos.map((x) => x.id).filter(Boolean),
        newFiles: newItems.map((it) => it.file),
        onProgress: (p) => setProgress(p),
      });
      toast.success('Post updated');
      onSaved?.(result);
      onClose?.();
    } catch (err) {
      toast.error(friendlyMediaError(err) || err?.message || 'Could not update post');
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <div
      onClick={() => { if (!busy) onClose?.(); }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.5)',
        backdropFilter: 'blur(3px)',
        zIndex: 12000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        style={{
          backgroundColor: '#fff',
          borderRadius: 16,
          width: '100%',
          maxWidth: 520,
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 22px 50px rgba(15, 23, 42, 0.28)',
          border: `1px solid ${C.border}`,
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: `1px solid ${C.borderLight}` }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.heading }}>Edit Post</h3>
          <button
            type="button"
            disabled={busy}
            onClick={() => onClose?.()}
            aria-label="Close"
            style={{ background: 'none', border: 'none', color: C.muted, cursor: busy ? 'not-allowed' : 'pointer', display: 'flex', padding: 4 }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '18px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <MentionInput
            multiline
            rows={4}
            allowedUsers={allowedMentionUsers}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Update your post text... (@ to mention)"
            style={{
              width: '100%',
              borderRadius: 10,
              border: `1px solid ${C.border}`,
              padding: '10px 12px',
              fontSize: 14,
              fontFamily: 'inherit',
              boxSizing: 'border-box',
              resize: 'vertical',
            }}
          />

          {(keptImages.length > 0 || newItems.some((it) => !it.isVideo)) && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 8 }}>Photos</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 10 }}>
                {keptImages.map((img, idx) => (
                  <div key={img.id || `kimg-${idx}`} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: `1px solid ${C.borderLight}`, aspectRatio: '1 / 1', background: '#f8fafc' }}>
                    <img src={img.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    <button
                      type="button"
                      disabled={busy}
                      title="Remove photo"
                      onClick={() => setKeptImages((prev) => prev.filter((_, i) => i !== idx))}
                      style={{ position: 'absolute', top: 5, right: 5, width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'rgba(15,23,42,0.75)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
                {newItems.filter((it) => !it.isVideo).map((it) => (
                  <div key={it.id} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: `1px solid ${C.primary}55`, aspectRatio: '1 / 1', background: '#f8fafc' }}>
                    <img src={it.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    <button
                      type="button"
                      disabled={busy}
                      title="Remove photo"
                      onClick={() => setNewItems((prev) => prev.filter((x) => x.id !== it.id))}
                      style={{ position: 'absolute', top: 5, right: 5, width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'rgba(15,23,42,0.75)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(keptVideos.length > 0 || newItems.some((it) => it.isVideo)) && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 8 }}>Videos</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {keptVideos.map((vid, idx) => (
                  <div key={vid.id || `kvid-${idx}`} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: `1px solid ${C.borderLight}`, background: '#0f172a' }}>
                    <video src={vid.url} controls playsInline preload="metadata" style={{ width: '100%', maxHeight: 200, display: 'block', objectFit: 'contain' }} />
                    <button
                      type="button"
                      disabled={busy}
                      title="Remove video"
                      onClick={() => setKeptVideos((prev) => prev.filter((_, i) => i !== idx))}
                      style={{ position: 'absolute', top: 8, right: 8, padding: '4px 8px', borderRadius: 8, border: 'none', background: 'rgba(220,38,38,0.9)', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                    >
                      <X size={12} /> Remove
                    </button>
                  </div>
                ))}
                {newItems.filter((it) => it.isVideo).map((it) => (
                  <div key={it.id} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: `1px solid ${C.primary}55`, background: '#0f172a' }}>
                    <video src={it.url} controls playsInline preload="metadata" style={{ width: '100%', maxHeight: 200, display: 'block', objectFit: 'contain' }} />
                    <button
                      type="button"
                      disabled={busy}
                      title="Remove video"
                      onClick={() => setNewItems((prev) => prev.filter((x) => x.id !== it.id))}
                      style={{ position: 'absolute', top: 8, right: 8, padding: '4px 8px', borderRadius: 8, border: 'none', background: 'rgba(220,38,38,0.9)', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                    >
                      <X size={12} /> Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept={MEDIA_ACCEPT}
              multiple
              onChange={handlePickFiles}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: 10,
                border: `1px solid ${C.border}`,
                backgroundColor: '#f8fafc',
                color: C.heading,
                fontSize: 13,
                fontWeight: 600,
                cursor: busy ? 'not-allowed' : 'pointer',
              }}
            >
              <ImagePlus size={15} color={C.primary} />
              <Video size={15} color={C.primary} />
              {preparing ? 'Preparing media...' : 'Add Photos / Videos'}
            </button>
          </div>

          {progress && (
            <div style={{ fontSize: 12, color: C.primary, fontWeight: 600 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span>{progress.label}</span>
                <span>{progress.percent}%</span>
              </div>
              <div style={{ height: 6, borderRadius: 999, backgroundColor: '#e2e8f0', overflow: 'hidden' }}>
                <div style={{ width: `${Math.min(100, Math.max(0, progress.percent || 0))}%`, height: '100%', background: G.brand, transition: 'width 0.2s ease' }} />
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '14px 20px', borderTop: `1px solid ${C.borderLight}`, backgroundColor: '#fafbfc' }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => onClose?.()}
            style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${C.border}`, background: '#fff', color: C.heading, fontWeight: 600, fontSize: 13, cursor: busy ? 'not-allowed' : 'pointer' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSave}
            style={{
              ...P.btn,
              padding: '8px 18px',
              fontSize: 13,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              opacity: canSave ? 1 : 0.6,
              cursor: canSave ? 'pointer' : 'not-allowed',
            }}
          >
            {saving && <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />}
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
