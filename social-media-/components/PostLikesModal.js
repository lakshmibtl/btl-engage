'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Heart, X } from 'lucide-react';
import { C, G } from '../lib/theme';
import { getApiUrl } from '../lib/config';
import { avatarProxyUrl } from '../lib/session';

let cachedDirectory = null;
let directoryPromise = null;

async function fetchUserDirectoryCached() {
  if (Array.isArray(cachedDirectory)) return cachedDirectory;
  if (!directoryPromise) {
    directoryPromise = (async () => {
      try {
        const apiUrl = getApiUrl();
        let res = await fetch(`${apiUrl}/users_proxy.php`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        }).catch(() => null);
        if (!res?.ok) {
          res = await fetch(`${apiUrl}/jsonapi/user/user?page[limit]=500`, {
            credentials: 'include',
            cache: 'no-store',
            headers: { Accept: 'application/vnd.api+json' },
          }).catch(() => null);
        }
        if (!res?.ok) return [];
        const json = await res.json().catch(() => ({}));
        const rows = Array.isArray(json?.data) ? json.data : [];
        cachedDirectory = rows;
        return rows;
      } catch {
        return [];
      } finally {
        directoryPromise = null;
      }
    })();
  }
  return directoryPromise;
}

function buildDirectoryIndex(directory = []) {
  const byKey = {};
  (directory || []).forEach((u) => {
    const attrs = u.attributes || u || {};
    const uid = attrs.drupal_internal__uid ?? attrs.drupal_internal_uid ?? null;
    const username = String(attrs.username || attrs.name || '').trim();
    const displayName = String(attrs.display_name || attrs.name || username || '').trim();
    const entry = {
      uid,
      username: username || displayName,
      displayName: displayName || username,
      avatar: uid ? avatarProxyUrl({ uid }) : null,
    };
    if (username) byKey[username.toLowerCase()] = entry;
    if (displayName) byKey[displayName.toLowerCase()] = entry;
  });
  return byKey;
}

function resolveLikerEntries(likers = [], directory = []) {
  const byKey = buildDirectoryIndex(directory);
  const unique = Array.from(new Set((likers || []).map((v) => String(v || '').trim()).filter(Boolean)));
  return unique.map((rawName) => {
    const match = byKey[rawName.toLowerCase()];
    return (
      match || {
        uid: null,
        username: rawName,
        displayName: rawName,
        avatar: null,
      }
    );
  });
}

function LikerAvatar({ src, name, size = 38, border = 'none', marginLeft = 0 }) {
  const [failed, setFailed] = useState(false);
  const initials =
    String(name || '?')
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?';

  const baseStyle = {
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: '50%',
    flexShrink: 0,
    border,
    marginLeft,
    boxSizing: 'border-box',
  };

  if (!src || failed) {
    return (
      <div
        style={{
          ...baseStyle,
          background: G.brand,
          color: '#fff',
          fontWeight: 800,
          fontSize: `${Math.max(9, Math.round(size * 0.36))}px`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {initials}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      onError={() => setFailed(true)}
      style={{
        ...baseStyle,
        objectFit: 'cover',
        display: 'block',
      }}
    />
  );
}

/**
 * Instagram-style stacked-avatar "Liked by ..." interactive summary pill.
 */
export function LikedByBar({ likers = [], totalCount = 0, onOpen }) {
  const [directory, setDirectory] = useState(() => cachedDirectory || []);

  useEffect(() => {
    if (totalCount <= 0 && (!likers || likers.length === 0)) return undefined;
    let cancelled = false;
    fetchUserDirectoryCached().then((rows) => {
      if (!cancelled && Array.isArray(rows) && rows.length > 0) {
        setDirectory(rows);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [totalCount, likers?.length]);

  const entries = useMemo(() => resolveLikerEntries(likers, directory), [likers, directory]);
  const total = Math.max(entries.length, Number(totalCount || 0));
  if (total <= 0) return null;

  const previewAvatars = entries.slice(0, 3);
  const first = entries[0]?.displayName;
  const second = entries[1]?.displayName;

  return (
    <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center' }}>
      <button
        type="button"
        onClick={onOpen}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: '4px 10px 4px 5px',
          borderRadius: '999px',
          border: `1px solid ${C.border}`,
          background: '#f8fafc',
          cursor: 'pointer',
          fontSize: '12px',
          color: C.muted,
          lineHeight: 1.2,
        }}
        title="View everyone who liked this post"
      >
        {previewAvatars.length > 0 ? (
          <span style={{ display: 'inline-flex', alignItems: 'center' }}>
            {previewAvatars.map((p, idx) => (
              <LikerAvatar
                key={`${p.username}-${idx}`}
                src={p.avatar}
                name={p.displayName}
                size={22}
                border="2px solid #ffffff"
                marginLeft={idx === 0 ? 0 : -7}
              />
            ))}
          </span>
        ) : (
          <Heart size={14} color="#ef4444" fill="#ef4444" style={{ marginLeft: '3px' }} />
        )}

        <span>
          {entries.length === 0 ? (
            <>
              Liked by <strong style={{ color: C.heading }}>{total} {total === 1 ? 'person' : 'people'}</strong>
            </>
          ) : total === 1 ? (
            <>
              Liked by <strong style={{ color: C.heading }}>{first}</strong>
            </>
          ) : total === 2 && second ? (
            <>
              Liked by <strong style={{ color: C.heading }}>{first}</strong> and{' '}
              <strong style={{ color: C.heading }}>{second}</strong>
            </>
          ) : (
            <>
              Liked by <strong style={{ color: C.heading }}>{first}</strong> and{' '}
              <strong style={{ color: C.primary }}>{total - 1} {total - 1 === 1 ? 'other' : 'others'}</strong>
            </>
          )}
        </span>
        <ChevronRight size={13} color={C.muted} />
      </button>
    </div>
  );
}

/**
 * Instagram-style modal listing all users who liked a post.
 */
export default function PostLikesModal({ open, onClose, likers = [], totalCount = 0 }) {
  const [directory, setDirectory] = useState(() => cachedDirectory || []);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    fetchUserDirectoryCached()
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) setDirectory(rows);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const resolvedLikers = useMemo(() => resolveLikerEntries(likers, directory), [directory, likers]);

  if (!open) return null;

  const headingCount = Math.max(resolvedLikers.length, Number(totalCount || 0));

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10000,
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#fff',
          borderRadius: '16px',
          border: `1px solid ${C.border}`,
          width: '100%',
          maxWidth: '420px',
          maxHeight: '75vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 40px rgba(15, 23, 42, 0.2)',
        }}
      >
        <div
          style={{
            padding: '16px 20px',
            borderBottom: `1px solid ${C.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '16px', fontWeight: 800, color: C.heading }}>
            <Heart size={17} color="#ef4444" fill="#ef4444" /> Likes ({headingCount})
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: C.muted, padding: '4px', display: 'flex' }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ overflowY: 'auto', padding: '8px 0' }}>
          {loading && resolvedLikers.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', fontSize: '13px', color: C.muted }}>Loading likes…</div>
          ) : resolvedLikers.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', fontSize: '13px', color: C.muted }}>No likes yet.</div>
          ) : (
            resolvedLikers.map((person) => (
              <a
                key={`${person.username}-${person.uid ?? 'x'}`}
                href={`/profile?username=${encodeURIComponent(person.username || person.displayName)}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '10px 20px',
                  textDecoration: 'none',
                  color: C.heading,
                  borderBottom: `1px solid ${C.borderLight}`,
                }}
              >
                <LikerAvatar src={person.avatar} name={person.displayName} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '14px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {person.displayName}
                  </div>
                  {person.username && person.username.toLowerCase() !== person.displayName.toLowerCase() && (
                    <div style={{ fontSize: '12px', color: C.muted }}>@{person.username}</div>
                  )}
                </div>
                <span style={{ fontSize: '12px', fontWeight: 700, color: C.primary }}>View</span>
              </a>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
