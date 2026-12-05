'use client';

import { useEffect, useState } from 'react';
import { C, G } from '../../lib/theme';

export default function Avatar({
  src,
  alt = '',
  size = 40,
  fallback,
  style,
}) {
  const [failed, setFailed] = useState(false);
  const dim = { width: size, height: size, borderRadius: '50%', flexShrink: 0 };

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    const label = fallback || (alt || '?').charAt(0).toUpperCase();
    return (
      <div
        style={{
          ...dim,
          background: C.primary,
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontWeight: 700,
          fontSize: Math.round(size * 0.35),
          ...style,
        }}
      >
        {label}
      </div>
    );
  }

  return (
    <img
      key={src}
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      style={{ ...dim, objectFit: 'cover', ...style }}
    />
  );
}
