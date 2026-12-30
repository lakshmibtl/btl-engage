'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { C, P } from '../lib/theme';

/** Animated inline spinner icon for buttons and loading pills. */
export function Spinner({ size = 15, color = 'currentColor', style = {} }) {
  return (
    <Loader2
      size={size}
      color={color}
      style={{ animation: 'spin 1s linear infinite', flexShrink: 0, ...style }}
    />
  );
}

const shimmerBg = {
  background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)',
  backgroundSize: '400px 100%',
  animation: 'shimmer 1.4s infinite',
};

/** Consistent spinning status pill + shimmer skeleton cards across pages. */
export default function PageLoader({
  label = 'Loading…',
  rows = 3,
  variant = 'cards',
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
      <div
        style={{
          ...P.card,
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          color: C.primary,
          fontSize: '13px',
          fontWeight: 700,
        }}
      >
        <Spinner size={16} />
        <span>{label}</span>
      </div>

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
