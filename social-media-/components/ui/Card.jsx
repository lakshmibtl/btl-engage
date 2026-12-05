'use client';

import { P } from '../../lib/theme';

export default function Card({ children, style, padding = '20px', ...props }) {
  return (
    <div
      style={{ ...P.card, padding, ...style }}
      {...props}
    >
      {children}
    </div>
  );
}
