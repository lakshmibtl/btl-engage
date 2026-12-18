'use client';

import React, { useEffect, useRef, useState } from 'react';
import { fetchMentionUsers } from '../lib/mentions';
import { C, G, S } from '../lib/theme';

function detectActiveMention(value, caretPos) {
  const str = String(value ?? '');
  const pos = typeof caretPos === 'number' ? caretPos : str.length;
  const before = str.slice(0, pos);
  const match = before.match(/(?:^|[\s(>])@([a-zA-Z0-9_.-]{0,40})$/);
  if (!match) return null;
  const query = match[1];
  const start = pos - query.length - 1;
  return { query, start, end: pos };
}

/**
 * Controlled input/textarea with @mention user autocomplete dropdown.
 * Drop-in replacement for <input> and <textarea> using value + onChange.
 */
export default function MentionInput({
  multiline = false,
  value = '',
  onChange,
  onKeyDown,
  dropdownPlacement = 'bottom',
  allowedUsers = null,
  wrapperStyle,
  style,
  ...rest
}) {
  const fieldRef = useRef(null);
  const [users, setUsers] = useState([]);
  const [activeMention, setActiveMention] = useState(null);
  const [highlightIdx, setHighlightIdx] = useState(0);

  const hasScopedUsers = Array.isArray(allowedUsers);

  useEffect(() => {
    if (hasScopedUsers || !activeMention || users.length > 0) return;
    let cancelled = false;
    fetchMentionUsers().then((list) => {
      if (!cancelled && Array.isArray(list)) setUsers(list);
    });
    return () => {
      cancelled = true;
    };
  }, [hasScopedUsers, activeMention, users.length]);

  const candidateUsers = hasScopedUsers
    ? allowedUsers
        .map((u) => {
          const username = String(u?.username || u?.name || '').trim();
          const displayName = String(u?.displayName || u?.name || username || '').trim();
          return {
            uid: u?.uid ?? null,
            uuid: String(u?.uuid || u?.userUuid || ''),
            username,
            displayName,
            avatar: u?.avatar || null,
          };
        })
        .filter((u) => u.username)
    : users;

  const suggestions = activeMention
    ? candidateUsers
        .filter((u) => {
          const q = activeMention.query.toLowerCase();
          if (!q) return true;
          return (
            u.username.toLowerCase().includes(q) ||
            u.displayName.toLowerCase().includes(q)
          );
        })
        .slice(0, 6)
    : [];

  const updateMentionFromTarget = (target) => {
    const val = target?.value ?? '';
    const caret = typeof target?.selectionStart === 'number' ? target.selectionStart : val.length;
    const found = detectActiveMention(val, caret);
    setActiveMention(found);
    setHighlightIdx(0);
  };

  const handleChange = (e) => {
    onChange?.(e);
    updateMentionFromTarget(e.target);
  };

  const insertUserMention = (user) => {
    if (!activeMention || !user) return;
    const str = String(value ?? '');
    const token = `@${user.username} `;
    const nextValue = str.slice(0, activeMention.start) + token + str.slice(activeMention.end);
    const nextCaret = activeMention.start + token.length;

    onChange?.({ target: { value: nextValue } });
    setActiveMention(null);
    setHighlightIdx(0);

    requestAnimationFrame(() => {
      const el = fieldRef.current;
      if (el) {
        el.focus();
        try {
          el.setSelectionRange(nextCaret, nextCaret);
        } catch (_) {
          /* ignore */
        }
      }
    });
  };

  const handleKeyDown = (e) => {
    if (activeMention && suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = suggestions[highlightIdx] || suggestions[0];
        insertUserMention(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setActiveMention(null);
        return;
      }
    }
    onKeyDown?.(e);
  };

  const Tag = multiline ? 'textarea' : 'input';
  const dropdownPosStyle =
    dropdownPlacement === 'top'
      ? { bottom: 'calc(100% + 6px)', left: 0 }
      : { top: 'calc(100% + 6px)', left: 0 };

  return (
    <div style={{ position: 'relative', flex: style?.flex, width: style?.width || '100%', minWidth: 0, ...wrapperStyle }}>
      <Tag
        ref={fieldRef}
        value={value}
        onChange={handleChange}
        onClick={(e) => updateMentionFromTarget(e.target)}
        onKeyUp={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            updateMentionFromTarget(e.target);
          }
        }}
        onBlur={() => {
          setTimeout(() => setActiveMention(null), 160);
        }}
        onKeyDown={handleKeyDown}
        style={{
          ...style,
          width: style?.width || '100%',
          boxSizing: 'border-box',
        }}
        {...rest}
      />

      {activeMention && suggestions.length > 0 && (
        <div
          role="listbox"
          aria-label="Mention suggestions"
          style={{
            position: 'absolute',
            ...dropdownPosStyle,
            minWidth: 220,
            maxWidth: 300,
            width: 'max-content',
            maxHeight: 220,
            overflowY: 'auto',
            backgroundColor: '#ffffff',
            border: `1px solid ${C.border}`,
            borderRadius: 12,
            boxShadow: S.cardHover || '0 10px 28px rgba(15,23,42,0.16)',
            zIndex: 9999,
            padding: 4,
          }}
        >
          {suggestions.map((u, idx) => {
            const active = idx === highlightIdx;
            const initials = (u.displayName || u.username || '?').substring(0, 2).toUpperCase();
            return (
              <button
                key={u.uuid || u.uid || u.username}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertUserMention(u);
                }}
                onMouseEnter={() => setHighlightIdx(idx)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                  border: 'none',
                  borderRadius: 8,
                  backgroundColor: active ? C.primarySoft : 'transparent',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div
                  style={{
                    position: 'relative',
                    width: 30,
                    height: 30,
                    borderRadius: '50%',
                    background: G.brand,
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 11,
                    fontWeight: 800,
                    flexShrink: 0,
                    overflow: 'hidden',
                  }}
                >
                  {initials}
                  {u.avatar && (
                    <img
                      src={u.avatar}
                      alt={u.username}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        borderRadius: '50%',
                      }}
                    />
                  )}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: C.heading,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {u.displayName || u.username}
                  </div>
                  <div style={{ fontSize: 11, color: C.muted }}>@{u.username}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

