'use client';

import React from 'react';
import { X } from 'lucide-react';
import { C } from '../lib/theme';

/** Styled in-app confirmation modal so delete confirmations never rely on window.confirm(). */
export default function ConfirmDialog({
  open,
  title = 'Confirm Delete',
  message = 'Are you sure you want to delete this item?',
  confirmLabel = 'Delete',
  busy = false,
  onConfirm,
  onCancel,
}) {
  if (!open) return null;

  return (
    <div
      onClick={() => { if (!busy && onCancel) onCancel(); }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(3px)',
        zIndex: 12000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#fff',
          borderRadius: '14px',
          width: '100%',
          maxWidth: '400px',
          padding: '22px',
          boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
          border: `1px solid ${C.border}`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: C.heading }}>{title}</h3>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close"
            style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', display: 'flex', padding: 2 }}
          >
            <X size={18} />
          </button>
        </div>
        <p style={{ margin: '0 0 20px', fontSize: '14px', color: C.muted, lineHeight: 1.5 }}>{message}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            style={{
              padding: '8px 16px',
              borderRadius: '8px',
              border: `1px solid ${C.border}`,
              backgroundColor: '#fff',
              color: C.heading,
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#dc2626',
              color: '#fff',
              fontSize: '13px',
              fontWeight: 700,
              cursor: busy ? 'wait' : 'pointer',
              opacity: busy ? 0.65 : 1,
            }}
          >
            {busy ? 'Deleting...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

