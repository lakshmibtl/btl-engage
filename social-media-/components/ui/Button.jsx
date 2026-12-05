'use client';

import { C, P } from '../../lib/theme';

const variants = {
  primary: P.btn,
  ghost: P.btnGhost,
  outline: P.btnOutline,
};

export default function Button({
  children,
  variant = 'primary',
  style,
  disabled,
  ...props
}) {
  const base = variants[variant] || P.btn;
  return (
    <button
      type="button"
      disabled={disabled}
      style={{
        ...base,
        opacity: disabled ? 0.55 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        ...style,
      }}
      {...props}
    >
      {children}
    </button>
  );
}
