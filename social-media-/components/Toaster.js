'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { subscribeToasts } from '../lib/toast';

const STYLES = {
  success: { bg: '#ecfdf5', border: '#a7f3d0', color: '#065f46', Icon: CheckCircle2 },
  error: { bg: '#fef2f2', border: '#fecaca', color: '#991b1b', Icon: AlertCircle },
  warning: { bg: '#fffbeb', border: '#fde68a', color: '#92400e', Icon: AlertTriangle },
  info: { bg: '#eef2ff', border: '#c7d2fe', color: '#3730a3', Icon: Info },
};

export default function Toaster() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    return subscribeToasts((toast) => {
      setItems((prev) => [...prev.slice(-4), toast]);
      const ms = toast.ms || 3500;
      window.setTimeout(() => {
        setItems((prev) => prev.filter((t) => t.id !== toast.id));
      }, ms);
    });
  }, []);

  if (!items.length) return null;

  return (
    <div style={{
      position: 'fixed',
      right: 20,
      bottom: 20,
      zIndex: 100000,
      display: 'flex',
      flexDirection: 'column-reverse',
      gap: 10,
      maxWidth: 380,
      width: 'calc(100% - 32px)',
      pointerEvents: 'none',
    }}>
      {items.map((t) => {
        const cfg = STYLES[t.type] || STYLES.info;
        const Icon = cfg.Icon;
        return (
          <div
            key={t.id}
            role="status"
            style={{
              pointerEvents: 'auto',
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              background: cfg.bg,
              color: cfg.color,
              border: `1px solid ${cfg.border}`,
              borderRadius: 12,
              padding: '12px 14px',
              boxShadow: '0 10px 24px rgba(15,23,42,0.12)',
              fontSize: 13,
              fontWeight: 600,
              lineHeight: 1.4,
            }}
          >
            <Icon size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span style={{ flex: 1 }}>{t.message}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setItems((prev) => prev.filter((x) => x.id !== t.id))}
              style={{ background: 'none', border: 'none', color: cfg.color, cursor: 'pointer', padding: 0 }}
            >
              <X size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
