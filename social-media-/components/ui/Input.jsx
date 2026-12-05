'use client';

import { C, P } from '../../lib/theme';

export default function Input({
  style,
  search = false,
  ...props
}) {
  return (
    <input
      style={{
        ...P.input,
        width: '100%',
        padding: search ? '10px 14px' : '10px 12px',
        fontSize: '14px',
        color: C.text,
        outline: 'none',
        boxSizing: 'border-box',
        ...style,
      }}
      {...props}
    />
  );
}
