'use client';

import { C, P } from '../../lib/theme';

export default function Widget({
  title,
  action,
  children,
  style,
}) {
  return (
    <div style={{ ...P.card, padding: '16px 18px', ...style }}>
      {(title || action) && (
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          marginBottom: '12px', paddingBottom: '10px', borderBottom: `1px solid ${C.borderLight}`,
        }}>
          {title && (
            <span style={{ fontSize: '15px', fontWeight: 700, color: C.heading }}>{title}</span>
          )}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}
