'use client';

import React from 'react';
import { Check, Circle } from 'lucide-react';
import { evaluatePasswordStrength } from '../lib/passwordPolicy';

/** Live password strength bar and requirement checklist. */
export default function PasswordStrengthMeter({ password }) {
  if (!password) return null;
  const { score, label, color, checks } = evaluatePasswordStrength(password);

  return (
    <div style={{ marginTop: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
        {[1, 2, 3, 4, 5].map((step) => (
          <div
            key={step}
            style={{
              flex: 1,
              height: '4px',
              borderRadius: '2px',
              backgroundColor: score >= step ? color : '#e2e8f0',
              transition: 'background-color 0.2s',
            }}
          />
        ))}
        <span style={{ fontSize: '11px', fontWeight: 700, color, whiteSpace: 'nowrap' }}>
          {label}
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '4px 10px' }}>
        {checks.map((item) => (
          <div
            key={item.key}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '11px',
              color: item.passed ? '#047857' : '#64748b',
              fontWeight: item.passed ? 600 : 500,
            }}
          >
            {item.passed ? <Check size={12} color="#10b981" /> : <Circle size={10} color="#cbd5e1" />}
            <span>{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

