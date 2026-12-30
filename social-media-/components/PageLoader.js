'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { C, P } from '../lib/theme';
import BrandLockup from './BrandLockup';

/** Animated inline spinner icon for buttons and loading pills. */
export function Spinner({ size = 15, color = 'currentColor', style = {} }) {
  return (
    <Loader2
      size={size}
      color={color}
      style={{ animation: 'spin 0.85s linear infinite', flexShrink: 0, ...style }}
    />
  );
}

/** Bold circular loader ring symbol so loading states are immediately recognizable. */
export function RingLoader({ size = 40, label = 'Loading…' }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        ...P.card,
        padding: '28px 20px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '12px',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '50%',
          border: '3.5px solid #e2e8f0',
          borderTopColor: C.primary,
          animation: 'spin 0.8s linear infinite',
        }}
      />
      {label ? (
        <span style={{ fontSize: '13.5px', fontWeight: 700, color: C.heading }}>
          {label}
        </span>
      ) : null}
    </div>
  );
}

/** Full-viewport centered loader with Brihaspathi logo and spinner ring to avoid blank pages during auth/suspense. */
export function FullPageLoader({ label = 'Loading…', backgroundColor = C.bg }) {
  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        backgroundColor,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '18px',
        padding: '24px',
        boxSizing: 'border-box',
      }}
    >
      <BrandLockup compact showWordmark={false} />
      <div style={{ width: '100%', maxWidth: '280px' }}>
        <RingLoader label={label} />
      </div>
    </div>
  );
}

const shimmerBg = {
  background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)',
  backgroundSize: '400px 100%',
  animation: 'shimmer 1.4s infinite',
};

/** Consistent centered spinning loader symbol + shimmer skeleton cards across pages. */
export default function PageLoader({
  label = 'Loading…',
  rows = 2,
  variant = 'cards',
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
      <RingLoader label={label} />

      {variant === 'grid' ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: '16px',
          }}
        >
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} style={{ ...P.card, padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '44px', height: '44px', borderRadius: '50%', ...shimmerBg, flexShrink: 0 }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ height: '14px', width: '65%', borderRadius: '6px', ...shimmerBg }} />
                  <div style={{ height: '11px', width: '42%', borderRadius: '6px', ...shimmerBg }} />
                </div>
              </div>
              <div style={{ height: '12px', width: '90%', borderRadius: '6px', ...shimmerBg }} />
              <div style={{ height: '32px', width: '100%', borderRadius: '8px', ...shimmerBg }} />
            </div>
          ))}
        </div>
      ) : (
        Array.from({ length: rows }).map((_, i) => (
          <div key={i} style={{ ...P.card, padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '50%', ...shimmerBg, flexShrink: 0 }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ height: '14px', width: '45%', borderRadius: '6px', ...shimmerBg }} />
                <div style={{ height: '11px', width: '28%', borderRadius: '6px', ...shimmerBg }} />
              </div>
            </div>
            <div style={{ height: '12px', width: '88%', borderRadius: '6px', ...shimmerBg }} />
            <div style={{ height: '12px', width: '64%', borderRadius: '6px', ...shimmerBg }} />
          </div>
        ))
      )}
    </div>
  );
}
