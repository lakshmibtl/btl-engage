'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { C } from '../lib/theme';

/**
 * Shared top-right three-dot (⋮) action menu showing Edit, Delete, and optional extra actions.
 */
export default function ActionMenu({
  onEdit,
  onDelete,
  editLabel = 'Edit',
  deleteLabel = 'Delete',
  extraItems = [],
  buttonSize = 30,
  ariaLabel = 'More actions',
  stopPropagation = false,
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const items = [
    ...(onEdit
      ? [{ key: 'edit', label: editLabel, icon: <Pencil size={13} />, danger: false, onClick: onEdit }]
      : []),
    ...(Array.isArray(extraItems) ? extraItems.filter(Boolean) : []),
    ...(onDelete
      ? [{ key: 'delete', label: deleteLabel, icon: <Trash2 size={13} />, danger: true, onClick: onDelete }]
      : []),
  ];

  if (items.length === 0) return null;

  return (
    <div
      ref={wrapRef}
      style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}
      onClick={(e) => { if (stopPropagation) e.stopPropagation(); }}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        title={ariaLabel}
        aria-expanded={open}
        onClick={(e) => {
          if (stopPropagation) e.stopPropagation();
          setOpen((v) => !v);
        }}
        style={{
          border: `1px solid ${C.borderLight || '#e2e8f0'}`,
          background: open ? '#f1f5f9' : '#fff',
          color: C.muted || '#64748b',
          borderRadius: '8px',
          width: `${buttonSize}px`,
          height: `${buttonSize}px`,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          padding: 0,
        }}
      >
        <MoreVertical size={15} />
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: `${buttonSize + 4}px`,
            right: 0,
            minWidth: '144px',
            backgroundColor: '#fff',
            border: `1px solid ${C.border || '#e2e8f0'}`,
            borderRadius: '10px',
            boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.16)',
            zIndex: 60,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {items.map((item, idx) => (
            <button
              key={item.key || idx}
              type="button"
              onClick={(e) => {
                if (stopPropagation) e.stopPropagation();
                setOpen(false);
                item.onClick?.(e);
              }}
              style={{
                border: 'none',
                borderBottom: idx < items.length - 1 ? `1px solid ${C.borderLight || '#f1f5f9'}` : 'none',
                background: '#fff',
                color: item.danger ? '#dc2626' : (item.color || C.heading || '#0f172a'),
                padding: '10px 14px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = item.danger ? '#fff5f5' : '#f8fafc'; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#fff'; }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
