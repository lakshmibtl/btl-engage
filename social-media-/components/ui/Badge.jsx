'use client';

import { C } from '../../lib/theme';

export default function Badge({
  children,
  variant = 'default',
  style,
  ...props
}) {
  const styles = {
    default: { background: C.primarySoft, color: C.primary },
    notification: { background: C.primary, color: '#fff' },
    role: { background: C.primarySoft, color: C.primary, fontSize: '11px', padding: '3px 8px' },
    danger: { background: C.dangerSoft, color: C.danger },
  };
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        borderRadius: '999px',
        fontWeight: 600,
        fontSize: '12px',
        padding: '2px 8px',
        ...styles[variant],
        ...style,
      }}
      {...props}
    >
      {children}
    </span>
  );
}
