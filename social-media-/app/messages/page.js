'use client';

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import AppShell from '../../components/Appshell';
import useResponsive from '../../lib/useResponsive';
import { C, G, S, P } from '../../lib/theme';
import { MessageCircle, Search, Phone, Settings, Send, ArrowLeft, Plus, Users, Pencil, Trash2, Check, X } from 'lucide-react';
import { getApiUrl, getRealtimeUrl } from '../../lib/config';
import { toast } from '../../lib/toast';
import { fetchCurrentSessionUser, avatarProxyUrl } from '../../lib/session';
import PageLoader, { Spinner } from '../../components/PageLoader';
import { io } from 'socket.io-client';

/* ---------- Helpers ---------- */
const getInitials = (name) => {
  const n = (name || '').trim();
  if (!n) return '??';
  const parts = n.split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : n.slice(0, 2)).toUpperCase();
};

const asText = (raw, fallback = '(message)') => {
  if (raw == null) return fallback;
  if (typeof raw === 'string') return raw;
  return raw.value || fallback;
};

function Avatar({ src, name, size = 40 }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div style={{ width: size, height: size, borderRadius: '50%', background: G.brand, color: '#fff', fontWeight: 800, fontSize: Math.round(size * 0.32), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {getInitials(name)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
      onError={() => setFailed(true)}
    />
  );
}

async function getCsrfToken() {
  const base = getApiUrl();
  const res = await fetch(`${base}/session/token`, { credentials: 'include' });
  if (!res.ok) throw new Error(`Login to Drupal first (${base})`);
  return (await res.text()).trim();
}

async function apiWrite(path, method, body) {
  const base = getApiUrl();
  const token = await getCsrfToken();
  const res = await fetch(`${base}/jsonapi${path}`, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json', 'X-CSRF-Token': token },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let detail = `HTTP ${res.status}`;
    try {
      const err = errText ? JSON.parse(errText) : null;
      detail = err?.errors?.[0]?.detail || err?.errors?.[0]?.title || detail;
    } catch (e) { }
    throw new Error(detail);
  }

  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function apiProxyWrite(queryString, body) {
  // NOTE: X-CSRF-Token intentionally dropped here. messages_proxy.php never
  // reads/validates it server-side, but sending ANY custom header forces the
  // browser to send an OPTIONS preflight first. If the server/Apache config
  // doesn't route OPTIONS to PHP correctly (as seen in your Network tab —
  // "CORS Missing Allow Origin" on the OPTIONS row), the whole request gets
  // blocked before POST ever fires. Using only 'text/plain' + no custom
  // headers keeps this a CORS-"simple" request, which skips preflight
  // entirely and avoids the broken-OPTIONS issue altogether.
  const base = getApiUrl();
  let res;
  try {
    res = await fetch(`${base}/messages_proxy.php${queryString}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body)
    });
  } catch (networkErr) {
    // This is where "NetworkError when attempting to fetch resource" originates.
    // Usually means: CORS rejected the request, wrong API URL, or the PHP
    // endpoint is unreachable (server down / wrong port / mixed http-https).
    throw new Error(
      `Could not reach ${base}/messages_proxy.php — check API URL, that the PHP endpoint is running, and that its CORS Allow-Origin matches this app's origin (${window.location.origin}).`
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let detail = `HTTP ${res.status}`;
    try {
      const err = errText ? JSON.parse(errText) : null;
      detail = err?.errors?.[0]?.detail || err?.errors?.[0]?.title || detail;
    } catch (e) { }
    throw new Error(detail);
  }

  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const fmtTime = (iso) => iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Now';

export default function PrivateMessagesPage() {
  return (
    <Suspense fallback={
      <AppShell>
        <div style={{ padding: '24px' }}>
          <PageLoader label="Loading messages…" rows={3} variant="cards" />
        </div>
      </AppShell>
    }>
      <PrivateMessagesContent />
    </Suspense>
  );
}

function PrivateMessagesContent() {
  const { isMobile } = useResponsive();
  const searchParams = useSearchParams();
  const chatQuery = (searchParams?.get('chat') || '').trim();
  const deepLinkHandledRef = useRef('');
  const autoSelectedRef = useRef(false);
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState('');
  const [messages, setMessages] = useState([]);
  const [newMessageText, setNewMessageText] = useState('');
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [msgActionBusy, setMsgActionBusy] = useState(null);
  const [deletingConvId, setDeletingConvId] = useState(null);
  const [pendingConfirm, setPendingConfirm] = useState(null); // { type: 'message', msg } | { type: 'conversation', conv }
  const [loading, setLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState('');
  const [allPeople, setAllPeople] = useState([]);
  const [followingIds, setFollowingIds] = useState(() => new Set());
  const [followingNames, setFollowingNames] = useState(() => new Set());
  const [showNewChat, setShowNewChat] = useState(false);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [myUuid, setMyUuid] = useState('');
  // FIX: this state was referenced in JSX (isMobile mobile-view toggle) but never declared
  const [viewChat, setViewChat] = useState(false);

  const [currentUser, setCurrentUser] = useState({ name: '', role: 'Employee', uuid: null, uid: null });
  const activeConvIdRef = useRef('');
  const myUuidRef = useRef('');
  const usernameRef = useRef('');
  const pollBusyRef = useRef(false);
  const conversationsRef = useRef([]);
  const socketRef = useRef(null);

  const showToast = (msg) => {
    if (/fail|error|could not/i.test(msg)) toast.error(msg);
    else toast.success(msg);
  };

  /* ---------- merge all threads of same person → ONE row (WhatsApp style) ---------- */
  const buildConversations = useCallback((json, myId) => {
    const userName = {}; const userUid = {}; const msgById = {};
    (json.included || []).forEach((i) => {
      if (i.type === 'user--user') {
        userName[i.id] = i.attributes?.name || i.attributes?.display_name || 'User';
        userUid[i.id] =
          i.attributes?.drupal_internal__uid ??
          i.attributes?.drupal_internal__target_id ??
          null;
      }
      if (i.type === 'private_message--private_message') {
        msgById[i.id] = {
          id: i.id,
          text: asText(i.attributes?.message),
          ownerId: i.relationships?.owner?.data?.id,
          created: i.attributes?.created
        };
      }
    });

    const myLower = String(myId || '').toLowerCase();
    const byPerson = {};
    (json.data || []).forEach((t) => {
      const memberIds = (t.relationships?.members?.data || []).map((m) => m.id);
      const otherId = memberIds.find((id) => String(id || '').toLowerCase() !== myLower) || memberIds[0] || 'unknown';
      const personKey = String(otherId).toLowerCase();
      if (!byPerson[personKey]) {
        byPerson[personKey] = { recipient: userName[otherId] || 'User', recipientId: otherId, threads: [], msgs: [] };
      }
      byPerson[personKey].threads.push({ id: t.id, updated: t.attributes?.updated || '' });
      (t.relationships?.private_messages?.data || []).forEach((d) => {
        if (msgById[d.id]) byPerson[personKey].msgs.push(msgById[d.id]);
      });
    });

    const convs = Object.values(byPerson).map((g) => {
      const sortedRaw = [...g.msgs].sort((a, b) => new Date(a.created || 0).getTime() - new Date(b.created || 0).getTime());
      const msgs = sortedRaw.map((m) => ({
        id: m.id,
        sender: userName[m.ownerId] || 'User',
        isMe: String(m.ownerId || '').toLowerCase() === myLower,
        text: m.text,
        time: fmtTime(m.created),
      }));
      const latestThread = [...g.threads].sort((a, b) => new Date(a.updated || 0).getTime() - new Date(b.updated || 0).getTime())[g.threads.length - 1];
      const lastMsgTs = sortedRaw.length ? new Date(sortedRaw[sortedRaw.length - 1].created || 0).getTime() : 0;
      const threadTs = latestThread?.updated ? new Date(latestThread.updated).getTime() : 0;
      const lastTs = Math.max(Number.isFinite(lastMsgTs) ? lastMsgTs : 0, Number.isFinite(threadTs) ? threadTs : 0);
      return {
        id: 'conv-' + g.recipientId,
        threadId: latestThread?.id || null,
        threadIds: g.threads.map((t) => t.id).filter(Boolean),
        recipient: g.recipient,
        recipientId: g.recipientId,
        role: 'Member',
        avatar: userUid[g.recipientId] ? avatarProxyUrl({ uid: userUid[g.recipientId] }) : null,
        unread: 0,
        online: true,
        msgs,
        lastMessage: msgs.length ? msgs[msgs.length - 1].text : 'No messages yet',
        time: msgs.length ? msgs[msgs.length - 1].time : 'Now',
        lastTs,
      };
    });

    convs.sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0));
    return convs;
  }, []);

  const loadThreads = useCallback(async (myId, username, { silent = false } = {}) => {
    try {
      const base = getApiUrl();
      const res = await fetch(`${base}/messages_proxy.php?username=${encodeURIComponent(username || '')}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        if (!silent) showToast(`Could not load messages (HTTP ${res.status})`);
        return null;
      }
      const json = await res.json();
      const convs = buildConversations(json, myId);

      setConversations((prev) => {
        // Preserve locally opened threads not yet on server (incl. active with pending msgs).
        const serverIds = new Set(convs.map((c) => c.id));
        const activeId = activeConvIdRef.current;
        const localOnly = prev.filter((c) => {
          if (serverIds.has(c.id)) return false;
          const hasMsgs = (c.msgs || []).length > 0;
          const isActive = activeId && c.id === activeId;
          // Keep empty drafts and any active pending thread with local messages.
          return !hasMsgs || isActive || String(c.id || '').startsWith('conv-pending-');
        });
        return [...convs, ...localOnly];
      });

      const activeId = activeConvIdRef.current;
      if (activeId) {
        const active = convs.find((c) => c.id === activeId);
        if (active) {
          setMessages((prev) => {
            const serverIds = new Set((active.msgs || []).map((m) => String(m.id)));
            const pendingLocal = prev.filter((m) => m.id && m.pending && !serverIds.has(String(m.id)));
            return [...(active.msgs || []), ...pendingLocal];
          });
        }
      }
      return convs;
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [buildConversations]);

  /* ---------- Boot ---------- */
  useEffect(() => {
    (async () => {
      try {
        const me = await fetchCurrentSessionUser();
        if (!me?.authenticated) {
          setLoading(false);
          return;
        }
        const uname = me.username || me.name || '';
        usernameRef.current = uname;
        setCurrentUser({
          name: me.name || '',
          role: me.role || 'Employee',
          uuid: me.uuid || null,
          uid: me.uid || null,
        });
        // Prefer UUID already stored at login — avoids fragile name matching
        let resolvedUuid = me.uuid || '';
        const base = getApiUrl();
        if (!resolvedUuid) {
          try {
            const meRes = await fetch(`${base}/current_user_proxy.php`, { credentials: 'include' });
            if (meRes.ok) {
              const meJson = await meRes.json();
              if (meJson.uuid) resolvedUuid = meJson.uuid;
            }
          } catch (e) { /* fall through */ }
        }

        const [res, followRes] = await Promise.all([
          fetch(`${base}/users_proxy.php`, { credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' } })
            .then(async (r) => {
              if (r.ok) return r;
              return fetch(`${base}/jsonapi/user/user?page[limit]=500`, { credentials: 'include', headers: { Accept: 'application/vnd.api+json' } });
            }),
          fetch(`${base}/follow_proxy.php`, { credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' } }).catch(() => null),
        ]);

        if (followRes?.ok) {
          const fJson = await followRes.json().catch(() => null);
          const fMeUid = String(fJson?.current_user?.uid || me.uid || '');
          const fMeUuid = String(fJson?.current_user?.uuid || resolvedUuid || '').toLowerCase();
          const fMeName = String(fJson?.current_user?.name || me.name || '').toLowerCase();
          const nextIds = new Set();
          const nextNames = new Set();
          (fJson?.data || []).forEach((row) => {
            const isMine =
              (fMeUid && String(row.follower_uid || '') === fMeUid) ||
              (fMeUuid && String(row.follower_uuid || '').toLowerCase() === fMeUuid) ||
              (fMeName && String(row.follower_name || '').toLowerCase() === fMeName);
            if (!isMine) return;
            if (row.target_uid) nextIds.add(String(row.target_uid));
            if (row.target_uuid) nextIds.add(String(row.target_uuid).toLowerCase());
            if (row.target_name) nextNames.add(String(row.target_name).trim().toLowerCase());
          });
          setFollowingIds(nextIds);
          setFollowingNames(nextNames);
        }

        if (res.ok) {
          const json = await res.json();
          const people = (json.data || [])
            .map((u) => {
              const attrs = u.attributes || u || {};
              const uid =
                attrs.drupal_internal__uid ??
                attrs.drupal_internal_uid ??
                u.meta?.drupal_internal__target_id ??
                null;
              const username = String(attrs.username || attrs.name || '').trim();
              const displayName = String(attrs.display_name || attrs.name || username || 'User').trim();
              const active = attrs.status !== false && attrs.status !== 0 && attrs.status !== '0';
              return {
                id: u.id || attrs.uuid || '',
                name: displayName || username || 'User',
                username: username || displayName,
                role: 'Member',
                email: attrs.mail || '',
                uid,
                active,
                avatar: uid ? avatarProxyUrl({ uid }) : null,
              };
            })
            .filter((p) => p.id && p.active && p.username.toLowerCase() !== 'anonymous');
          setAllPeople(people);
          if (!resolvedUuid) {
            const matchedMe = people.find((p) =>
              p.name === (me.name || '') ||
              p.username === (me.username || '') ||
              p.name?.toLowerCase() === (me.name || '').toLowerCase() ||
              p.username?.toLowerCase() === (me.username || me.name || '').toLowerCase()
            );
            if (matchedMe) resolvedUuid = matchedMe.id;
          }
          if (resolvedUuid) {
            myUuidRef.current = resolvedUuid;
            setMyUuid(resolvedUuid);
            await loadThreads(resolvedUuid, uname);
          } else if (uname) {
            showToast('Could not resolve your user id for chat. Try signing out and back in.');
          }
        } else {
          showToast(`Could not load users for chat (HTTP ${res.status})`);
        }
      } catch (e) {
        console.error(e);
        showToast(`Chat load failed: ${e.message || 'network error'}`);
      }
      setLoading(false);
    })();
  }, [loadThreads]);

  /* ---------- Live poll (~5s) while page visible ---------- */
  useEffect(() => {
    if (!myUuid) return undefined;

    const tick = async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (pollBusyRef.current) return;
      const uid = myUuidRef.current || myUuid;
      const uname = usernameRef.current;
      if (!uid || !uname) return;
      pollBusyRef.current = true;
      try {
        await loadThreads(uid, uname, { silent: true });
      } finally {
        pollBusyRef.current = false;
      }
    };

    const id = window.setInterval(tick, 5000);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [myUuid, loadThreads]);

  /* ---------- Socket.io near-instant DMs ---------- */
  useEffect(() => {
    const uname = usernameRef.current;
    if (!uname || !myUuid) return undefined;

    let socket;
    try {
      socket = io(getRealtimeUrl(), {
        withCredentials: true,
        transports: ['websocket', 'polling'],
        auth: { username: uname },
      });
      socketRef.current = socket;
    } catch (e) {
      console.error('socket.io connect failed', e);
      return undefined;
    }

    socket.on('connect', () => {
      socket.emit('join', { username: uname });
    });

    socket.on('dm:new', (payload) => {
      if (!payload?.messageId) return;
      const me = (usernameRef.current || '').toLowerCase();
      const from = (payload.fromUsername || '').toLowerCase();
      const isMe = !!(from && me && from === me);
      const newMsg = {
        id: String(payload.messageId),
        sender: payload.fromUsername || 'User',
        isMe,
        text: payload.text || '',
        time: payload.created
          ? new Date(payload.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : 'Just now',
      };

      setConversations((prev) => {
        let matched = false;
        const next = prev.map((c) => {
          const threadMatch = payload.threadId && String(c.threadId) === String(payload.threadId);
          const nameMatch = !threadMatch && from && (c.recipient || '').toLowerCase() === from;
          if (!threadMatch && !nameMatch) return c;
          matched = true;
          const exists = (c.msgs || []).some((m) => String(m.id) === String(newMsg.id));
          const msgs = exists ? c.msgs : [...(c.msgs || []), newMsg];
          return {
            ...c,
            threadId: c.threadId || payload.threadId || null,
            msgs,
            lastMessage: newMsg.text,
            time: 'Now',
            lastTs: Date.now(),
          };
        });
        if (!matched && !isMe && from) {
          next.unshift({
            id: 'conv-pending-' + from,
            threadId: payload.threadId || null,
            recipient: payload.fromUsername,
            recipientId: null,
            role: 'Member',
            avatar: null,
            unread: 1,
            online: true,
            msgs: [newMsg],
            lastMessage: newMsg.text,
            time: 'Now',
            lastTs: Date.now(),
          });
        }
        return [...next].sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0));
      });

      const activeId = activeConvIdRef.current;
      if (!activeId) return;
      const openConv = (conversationsRef.current || []).find((c) => c.id === activeId);
      const threadMatch = payload.threadId && openConv && String(openConv.threadId) === String(payload.threadId);
      const nameMatch = from && openConv && (openConv.recipient || '').toLowerCase() === from;
      if (!threadMatch && !nameMatch) return;
      setMessages((prev) => {
        if (prev.some((m) => String(m.id) === String(newMsg.id))) return prev;
        return [...prev, newMsg];
      });
    });

    return () => {
      try { socket.disconnect(); } catch (_) { /* ignore */ }
      socketRef.current = null;
    };
  }, [myUuid]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    activeConvIdRef.current = activeConvId;
    const sock = socketRef.current;
    const conv = conversationsRef.current.find((c) => c.id === activeConvId);
    if (sock && conv?.threadId) {
      sock.emit('join_thread', conv.threadId);
    }
  }, [activeConvId]);

  useEffect(() => {
    myUuidRef.current = myUuid;
  }, [myUuid]);

  const openConversation = (conv) => {
    setActiveConvId(conv.id);
    setMessages(conv.msgs || []);
    setViewChat(true);
    setConversations((prev) =>
      prev.map((c) => (c.id === conv.id ? { ...c, unread: 0 } : c))
    );
  };

  const markMessageNotificationsSeen = useCallback(async () => {
    try {
      await fetch(`${getApiUrl()}/notification_proxy.php`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ action: 'mark_seen', type: 'private_message' }),
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('btl:message-notifs-seen'));
      }
    } catch (e) {
      console.error('mark message notifications seen failed', e);
    }
  }, []);

  useEffect(() => {
    if (!currentUser?.name) return;
    markMessageNotificationsSeen();
  }, [currentUser?.name, markMessageNotificationsSeen]);

  useEffect(() => {
    if (!activeConvId) return;
    markMessageNotificationsSeen();
  }, [activeConvId, markMessageNotificationsSeen]);

  const refreshFollowing = useCallback(async () => {
    try {
      const base = getApiUrl();
      const followRes = await fetch(`${base}/follow_proxy.php`, {
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!followRes.ok) return;
      const fJson = await followRes.json().catch(() => null);
      const fMeUid = String(fJson?.current_user?.uid || currentUser.uid || '');
      const fMeUuid = String(fJson?.current_user?.uuid || myUuidRef.current || '').toLowerCase();
      const fMeName = String(fJson?.current_user?.name || currentUser.name || '').toLowerCase();
      const nextIds = new Set();
      const nextNames = new Set();
      (fJson?.data || []).forEach((row) => {
        const isMine =
          (fMeUid && String(row.follower_uid || '') === fMeUid) ||
          (fMeUuid && String(row.follower_uuid || '').toLowerCase() === fMeUuid) ||
          (fMeName && String(row.follower_name || '').toLowerCase() === fMeName);
        if (!isMine) return;
        if (row.target_uid) nextIds.add(String(row.target_uid));
        if (row.target_uuid) nextIds.add(String(row.target_uuid).toLowerCase());
        if (row.target_name) nextNames.add(String(row.target_name).trim().toLowerCase());
      });
      setFollowingIds(nextIds);
      setFollowingNames(nextNames);
    } catch (_) { /* ignore */ }
  }, [currentUser.uid, currentUser.name]);

  const startConversation = (person) => {
    const existing = conversations.find((c) => c.recipientId === person.id)
      || conversations.find((c) =>
        (c.recipient || '').toLowerCase() === (person.name || '').toLowerCase() ||
        (person.username && (c.recipient || '').toLowerCase() === person.username.toLowerCase())
      );
    if (existing) {
      openConversation(existing);
      setPeopleSearch('');
      setShowNewChat(false);
      return;
    }
    const conv = {
      id: 'conv-' + person.id,
      threadId: null,
      recipient: person.name,
      recipientId: person.id,
      role: person.role,
      avatar: person.avatar,
      lastMessage: 'New conversation — say hi',
      time: 'Now',
      unread: 0,
      online: true,
      msgs: []
    };
    setConversations((prev) => [conv, ...prev]);
    setActiveConvId(conv.id);
    setMessages([]);
    setPeopleSearch('');
    setShowNewChat(false);
    setViewChat(true);
    showToast(`Chat opened with ${person.name}`);
  };

  /* ---------- Deep link ?chat=username + auto-select first thread ---------- */
  useEffect(() => {
    if (loading) return;

    const q = chatQuery.toLowerCase();
    if (q) {
      if (deepLinkHandledRef.current === q) return;
      const byName = (name) => (name || '').toLowerCase() === q;
      const existing = conversations.find(
        (c) => byName(c.recipient) || String(c.recipientId || '').toLowerCase() === q
      );
      if (existing) {
        deepLinkHandledRef.current = q;
        autoSelectedRef.current = true;
        openConversation(existing);
        return;
      }
      const person = allPeople.find(
        (p) =>
          byName(p.name) ||
          byName(p.username) ||
          String(p.id || '').toLowerCase() === q
      );
      if (person) {
        deepLinkHandledRef.current = q;
        autoSelectedRef.current = true;
        startConversation(person);
      }
      return;
    }

    if (!autoSelectedRef.current && !activeConvId && conversations.length > 0) {
      autoSelectedRef.current = true;
      openConversation(conversations[0]);
    }
  }, [loading, chatQuery, conversations, allPeople, activeConvId]);

  /* ---------- Send message ---------- */
  const handleSendMessage = async (e) => {
    e?.preventDefault();
    const text = newMessageText.trim();
    if (!text) return;
    const conv = conversations.find((c) => c.id === activeConvId);
    if (!conv) return;
    if (!myUuid) { showToast(`Could not detect your user — login at ${getApiUrl()} first`); return; }

    try {
      let threadId = conv.threadId;

      if (!threadId) {
        const t = await apiProxyWrite('?action=create_thread', {
          data: {
            type: 'private_message--private_message_thread',
            relationships: {
              members: { data: [{ type: 'user--user', id: myUuid }, { type: 'user--user', id: conv.recipientId }] }
            }
          }
        });
        threadId = t.data.id;
      }

      const m = await apiProxyWrite('?action=create_message', {
        data: {
          type: 'private_message--private_message',
          attributes: { message: { value: text } },
          relationships: { owner: { data: { type: 'user--user', id: myUuid } } }
        }
      });
      const msgId = m.data.id;

      await apiProxyWrite(`?action=add_message_to_thread&thread_id=${threadId}`, {
        data: [{ type: 'private_message--private_message', id: msgId }]
      });

      const newMsg = { id: msgId, sender: currentUser.name, isMe: true, text, time: 'Just now' };
      const nowTs = Date.now();
      setMessages((prev) => [...prev, newMsg]);
      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === activeConvId
              ? { ...c, threadId, msgs: [...(c.msgs || []), newMsg], lastMessage: text, time: 'Now', lastTs: nowTs }
              : c
          )
          .sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0))
      );
      setNewMessageText('');
      showToast('Message saved to database!');
    } catch (err) {
      console.error(err);
      const msg = err.message || 'Unknown error';
      if (/Failed to fetch|NetworkError|Could not reach/i.test(msg)) {
        showToast(`Chat request failed: ${msg}`);
      } else {
        showToast(`Message error: ${msg}`);
      }
    }
  };

  const handleDeleteConversation = (conv, e) => {
    e?.stopPropagation?.();
    if (!conv || deletingConvId) return;
    setPendingConfirm({ type: 'conversation', conv });
  };

  const executeDeleteConversation = async (conv) => {
    if (!conv || deletingConvId) return;

    const prevConvs = conversations;
    const prevMessages = messages;
    const prevActive = activeConvId;
    setDeletingConvId(conv.id);

    setConversations((prev) => prev.filter((c) => c.id !== conv.id));
    if (activeConvId === conv.id) {
      setActiveConvId('');
      setMessages([]);
      setViewChat(false);
    }

    if (!conv.threadId && (!conv.threadIds || conv.threadIds.length === 0)) {
      setDeletingConvId(null);
      showToast('Conversation removed');
      return;
    }

    try {
      await apiProxyWrite(`?action=delete_thread&thread_id=${encodeURIComponent(conv.threadId || '')}`, {
        thread_id: conv.threadId || null,
        thread_ids: conv.threadIds || (conv.threadId ? [conv.threadId] : []),
        recipient_id: conv.recipientId || null,
      });
      showToast('Conversation deleted');
    } catch (err) {
      setConversations(prevConvs);
      if (prevActive === conv.id) {
        setActiveConvId(prevActive);
        setMessages(prevMessages);
      }
      const detail = err?.message || 'Could not delete conversation';
      if (/Unknown action/i.test(detail)) {
        showToast('Delete failed: pull open_social/messages_proxy.php on server');
      } else {
        showToast(`Delete error: ${detail}`);
      }
    } finally {
      setDeletingConvId(null);
    }
  };

  const handleStartEditMessage = (msg) => {
    setEditingMsgId(msg.id);
    setEditingMsgText(asText(msg.text, ''));
  };

  const handleSaveEditMessage = async (e, msg) => {
    e?.preventDefault();
    const nextText = editingMsgText.trim();
    if (!nextText || !msg?.id || msgActionBusy) return;
    const prevMessages = messages;
    const prevConvs = conversations;
    setMsgActionBusy(msg.id);

    setMessages((prev) => prev.map((m) => (String(m.id) === String(msg.id) ? { ...m, text: nextText } : m)));
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== activeConvId) return c;
        const nextMsgs = (c.msgs || []).map((m) => (String(m.id) === String(msg.id) ? { ...m, text: nextText } : m));
        return {
          ...c,
          msgs: nextMsgs,
          lastMessage: nextMsgs.length ? nextMsgs[nextMsgs.length - 1].text : c.lastMessage,
        };
      })
    );
    setEditingMsgId(null);

    try {
      await apiProxyWrite(`?action=edit_message&id=${encodeURIComponent(msg.id)}`, {
        id: msg.id,
        text: nextText,
      });
      showToast('Message updated');
    } catch (err) {
      setMessages(prevMessages);
      setConversations(prevConvs);
      const detail = err?.message || 'Could not update message';
      if (/Unknown action/i.test(detail)) {
        showToast('Edit failed: pull open_social/messages_proxy.php on server');
      } else {
        showToast(`Edit error: ${detail}`);
      }
    } finally {
      setMsgActionBusy(null);
    }
  };

  const handleDeleteMessage = (msg) => {
    if (!msg?.id || msgActionBusy) return;
    setPendingConfirm({ type: 'message', msg });
  };

  const executeDeleteMessage = async (msg) => {
    if (!msg?.id || msgActionBusy) return;
    const conv = conversations.find((c) => c.id === activeConvId);
    const prevMessages = messages;
    const prevConvs = conversations;
    setMsgActionBusy(msg.id);

    setMessages((prev) => prev.filter((m) => String(m.id) !== String(msg.id)));
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== activeConvId) return c;
        const nextMsgs = (c.msgs || []).filter((m) => String(m.id) !== String(msg.id));
        return {
          ...c,
          msgs: nextMsgs,
          lastMessage: nextMsgs.length ? nextMsgs[nextMsgs.length - 1].text : 'No messages yet',
          time: nextMsgs.length ? nextMsgs[nextMsgs.length - 1].time : 'Now',
        };
      })
    );
    if (String(editingMsgId) === String(msg.id)) {
      setEditingMsgId(null);
      setEditingMsgText('');
    }

    try {
      await apiProxyWrite(`?action=delete_message&id=${encodeURIComponent(msg.id)}`, {
        id: msg.id,
        thread_id: conv?.threadId || null,
      });
      showToast('Message deleted');
    } catch (err) {
      setMessages(prevMessages);
      setConversations(prevConvs);
      const detail = err?.message || 'Could not delete message';
      if (/Unknown action/i.test(detail)) {
        showToast('Delete failed: pull open_social/messages_proxy.php on server');
      } else {
        showToast(`Delete error: ${detail}`);
      }
    } finally {
      setMsgActionBusy(null);
    }
  };

  const handleConfirmDelete = async () => {
    const item = pendingConfirm;
    if (!item) return;
    setPendingConfirm(null);
    if (item.type === 'conversation') {
      await executeDeleteConversation(item.conv);
    } else if (item.type === 'message') {
      await executeDeleteMessage(item.msg);
    }
  };

  const isSelfPerson = (p) =>
    (myUuid && String(p.id || '').toLowerCase() === String(myUuid).toLowerCase()) ||
    (currentUser.uid != null && p.uid != null && String(p.uid) === String(currentUser.uid));

  const isFollowedPerson = (p) =>
    (p.uid != null && followingIds.has(String(p.uid))) ||
    (p.id && followingIds.has(String(p.id).toLowerCase())) ||
    (p.name && followingNames.has(String(p.name).trim().toLowerCase())) ||
    (p.username && followingNames.has(String(p.username).trim().toLowerCase()));

  const searchablePeople = allPeople.filter((p) => !isSelfPerson(p));
  const followedPeople = searchablePeople.filter(isFollowedPerson);
  const nonFollowedPeople = searchablePeople.filter((p) => !isFollowedPerson(p));

  const matchesPeopleSearch = (p) => {
    const q = peopleSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.username || '').toLowerCase().includes(q) ||
      String(p.email || '').toLowerCase().includes(q)
    );
  };

  const peopleResults = peopleSearch.trim()
    ? [...followedPeople.filter(matchesPeopleSearch), ...nonFollowedPeople.filter(matchesPeopleSearch)]
    : [];

  const newChatFollowed = followedPeople.filter(matchesPeopleSearch);
  const newChatOthers = nonFollowedPeople.filter(matchesPeopleSearch);

  const renderPickerRow = (p, showFollowingBadge) => (
    <button
      key={`${showFollowingBadge ? 'f' : 'o'}-${p.id}`}
      type="button"
      onClick={() => startConversation(p)}
      className="conv-item"
      style={{
        display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 18px',
        border: 'none', borderBottom: `1px solid ${C.borderLight}`,
        backgroundColor: 'transparent', textAlign: 'left', width: '100%', cursor: 'pointer',
      }}
    >
      <Avatar src={p.avatar} name={p.name} size={42} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '14px', fontWeight: 700, color: C.heading, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
        <div style={{ fontSize: '12px', color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {p.username ? `@${p.username}` : (p.email || 'Colleague')}
        </div>
      </div>
      {showFollowingBadge && (
        <span style={{ fontSize: '10px', fontWeight: 700, color: C.primary, background: C.primarySoft, padding: '3px 8px', borderRadius: '999px', flexShrink: 0 }}>Following</span>
      )}
    </button>
  );

  const activeConv = conversations.find((c) => c.id === activeConvId);

  return (
    <AppShell>
      <style>{`
        .conv-item {
          transition: all 0.2s ease;
        }
        .conv-item:hover {
          background-color: ${C.bg} !important;
        }
        .msg-input:focus {
          background-color: #ffffff !important;
          border-color: ${C.primary} !important;
          box-shadow: 0 0 0 3px ${C.primarySoft} !important;
        }
        .msg-search-input:focus {
          background-color: #ffffff !important;
          border-color: ${C.primary} !important;
          box-shadow: 0 0 0 3px ${C.primarySoft} !important;
        }
        .msg-send-btn:hover {
          transform: scale(1.05);
        }
        .header-icon-btn {
          color: ${C.muted};
          transition: all 0.2s;
        }
        .header-icon-btn:hover {
          background-color: ${C.bg} !important;
          color: ${C.primary} !important;
        }
      `}</style>

      {toastMsg && (
        <div style={{ position: 'fixed', bottom: '24px', right: '24px', backgroundColor: '#262626', color: '#fff', padding: '14px 24px', borderRadius: '12px', fontWeight: 700, fontSize: '14px', zIndex: 9999, boxShadow: '0 8px 24px rgba(0,0,0,0.12)' }}>
          {toastMsg}
        </div>
      )}

      <div style={{
        backgroundColor: '#fff',
        border: `1px solid ${C.border}`,
        borderRadius: isMobile ? '14px' : '12px',
        display: 'grid',
        gridTemplateColumns: isMobile ? '1fr' : '350px 1fr',
        overflow: 'hidden',
        height: isMobile ? 'calc(100dvh - 156px)' : '720px',
        minHeight: isMobile ? '360px' : '720px',
        marginBottom: 0,
        boxShadow: S.card,
      }}>

        {/* LEFT (Conversations List Sidebar) */}
        {(!isMobile || !viewChat) && (
          <div style={{ borderRight: isMobile ? 'none' : `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', backgroundColor: '#fff', position: 'relative', minHeight: 0, overflow: 'hidden' }}>
            <div style={{ padding: isMobile ? '14px 14px 12px' : '20px 20px 16px 20px', borderBottom: `1px solid ${C.borderLight}` }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  {showNewChat && (
                    <button
                      type="button"
                      onClick={() => { setShowNewChat(false); setPeopleSearch(''); }}
                      aria-label="Back to chats"
                      style={{ border: 'none', background: C.bg, width: '32px', height: '32px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: C.heading, flexShrink: 0 }}
                    >
                      <ArrowLeft size={16} />
                    </button>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <h2 style={{ fontSize: isMobile ? '18px' : '20px', fontWeight: 800, color: C.heading, margin: '0 0 2px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <MessageCircle size={isMobile ? 20 : 22} style={{ color: C.primary, flexShrink: 0 }} />
                      {showNewChat ? 'New Chat' : 'Direct Messages'}
                    </h2>
                    <span style={{ fontSize: '11px', color: C.muted }}>
                      {showNewChat
                        ? `${followedPeople.length} following · Pick someone to message`
                        : 'Connect with colleagues in real-time'}
                    </span>
                  </div>
                </div>
                {!showNewChat && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewChat(true);
                      setPeopleSearch('');
                      refreshFollowing();
                    }}
                    title="New chat (Following)"
                    aria-label="New chat"
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      border: 'none',
                      background: G.brand,
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                      boxShadow: '0 4px 12px rgba(79, 70, 229, 0.28)',
                    }}
                  >
                    <Plus size={18} />
                  </button>
                )}
              </div>

              <div style={{ marginTop: '14px', position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: C.faint }} />
                <input
                  type="text"
                  value={peopleSearch}
                  onChange={(e) => setPeopleSearch(e.target.value)}
                  placeholder={showNewChat ? 'Search following or colleagues...' : 'Search people to message...'}
                  style={{ width: '100%', backgroundColor: C.bg, border: `1px solid ${C.border}`, borderRadius: '20px', padding: '10px 16px 10px 40px', fontSize: '13px', color: C.text, outline: 'none', boxSizing: 'border-box', transition: 'all 0.2s' }}
                  className="msg-search-input"
                />
                {!showNewChat && peopleSearch.trim() && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: '8px', border: `1px solid ${C.border}`, borderRadius: '12px', backgroundColor: '#fff', maxHeight: '230px', overflowY: 'auto', boxShadow: '0 12px 24px rgba(0,0,0,0.08)', zIndex: 10 }}>
                    {peopleResults.length === 0 && (
                      <div style={{ padding: '12px 14px', fontSize: '12px', color: C.faint }}>No people found for “{peopleSearch}”</div>
                    )}
                    {peopleResults.map((p) => (
                      <button key={p.id} onClick={() => startConversation(p)}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '10px 12px', border: 'none', backgroundColor: 'transparent', cursor: 'pointer', textAlign: 'left' }}>
                        <Avatar src={p.avatar} name={p.name} size={34} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 700, color: C.heading, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
                          <div style={{ fontSize: '11px', color: C.muted }}>{p.email || p.role}</div>
                        </div>
                        {isFollowedPerson(p) && (
                          <span style={{ fontSize: '10px', fontWeight: 700, color: C.primary, background: C.primarySoft, padding: '2px 8px', borderRadius: '999px' }}>Following</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {showNewChat ? (
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                <div style={{ padding: '10px 18px 6px', fontSize: '11px', fontWeight: 800, color: C.primary, textTransform: 'uppercase', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Users size={13} /> Following ({newChatFollowed.length})
                </div>
                {newChatFollowed.length === 0 ? (
                  <div style={{ padding: '14px 18px', fontSize: '12px', color: C.muted, borderBottom: `1px solid ${C.borderLight}` }}>
                    {peopleSearch.trim()
                      ? `No followed users match "${peopleSearch}".`
                      : 'You are not following anyone yet. Follow colleagues to pin them here.'}
                  </div>
                ) : (
                  newChatFollowed.map((p) => renderPickerRow(p, true))
                )}

                {newChatOthers.length > 0 && (
                  <>
                    <div style={{ padding: '12px 18px 6px', fontSize: '11px', fontWeight: 800, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      All Colleagues ({newChatOthers.length})
                    </div>
                    {newChatOthers.map((p) => renderPickerRow(p, false))}
                  </>
                )}
              </div>
            ) : (
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
              {loading && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', color: C.primary, fontSize: '13px', fontWeight: 600, padding: '24px 0' }}>
                  <Spinner size={15} />
                  <span>Loading conversations…</span>
                </div>
              )}
              {!loading && conversations.length === 0 && (
                <div style={{ textAlign: 'center', color: C.muted, fontSize: '13px', padding: '40px 20px', fontWeight: 500 }}>
                  No conversations yet.<br />
                  <span style={{ fontSize: '12px', color: C.faint, marginTop: '4px', display: 'block' }}>Click + above to message someone you follow.</span>
                </div>
              )}
              {conversations.map((conv) => {
                const isSelected = activeConvId === conv.id;
                const isDeletingConv = deletingConvId === conv.id;
                return (
                  <div
                    key={conv.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openConversation(conv)}
                    onKeyDown={(e) => { if (e.key === 'Enter') openConversation(conv); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '12px', padding: isMobile ? '12px 14px' : '16px 20px',
                      border: 'none', borderBottom: `1px solid ${C.borderLight}`,
                      backgroundColor: isSelected ? C.primarySoft : 'transparent',
                      borderLeft: isSelected ? `4px solid ${C.primary}` : '4px solid transparent',
                      textAlign: 'left', cursor: 'pointer'
                    }}
                    className="conv-item"
                  >
                    <Avatar src={conv.avatar} name={conv.recipient} online={conv.online} />
                    <div style={{ flex: 1, overflow: 'hidden' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '6px' }}>
                        <span style={{ fontWeight: 700, fontSize: '14px', color: C.heading, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{conv.recipient}</span>
                        <span style={{ fontSize: '11px', color: C.muted, flexShrink: 0 }}>{conv.time}</span>
                      </div>
                      <p style={{ fontSize: '12px', color: C.muted, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{conv.lastMessage}</p>
                    </div>
                    {conv.unread > 0 && (
                      <span style={{ backgroundColor: C.primary, color: '#fff', fontSize: '10px', fontWeight: 800, borderRadius: '50%', width: '18px', height: '18px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{conv.unread}</span>
                    )}
                    <button
                      type="button"
                      title={`Delete conversation with ${conv.recipient}`}
                      aria-label={`Delete conversation with ${conv.recipient}`}
                      disabled={isDeletingConv}
                      onClick={(e) => handleDeleteConversation(conv, e)}
                      style={{
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: C.danger || '#dc2626',
                        padding: '6px',
                        borderRadius: '8px',
                        cursor: isDeletingConv ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        opacity: isDeletingConv ? 0.5 : 0.85,
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
            )}
          </div>
        )}

        {/* RIGHT (Active Chat Window) */}
        {(!isMobile || viewChat) && (
          <div style={{ display: 'flex', flexDirection: 'column', backgroundColor: '#f8fafc', height: '100%', minHeight: 0, overflow: 'hidden' }}>
            {!activeConv ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '12px', color: C.muted, padding: '20px' }}>
                <div style={{ backgroundColor: C.primarySoft, padding: '16px', borderRadius: '50%', color: C.primary }}>
                  <MessageCircle size={36} />
                </div>
                <div style={{ fontSize: '16px', fontWeight: 800, color: C.heading }}>Your Messages</div>
                <div style={{ fontSize: '13px', textAlign: 'center', maxWidth: '300px', lineHeight: 1.5 }}>Select a chat from the sidebar or start a new conversation to begin.</div>
              </div>
            ) : (
              <>
                {/* Chat Header */}
                <div style={{ padding: isMobile ? '10px 12px' : '16px 24px', backgroundColor: '#fff', borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: isMobile ? 'nowrap' : 'wrap', gap: '8px', flexShrink: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '8px' : '12px', flex: 1, minWidth: 0 }}>
                    {isMobile && (
                      <button
                        type="button"
                        aria-label="Back to conversations"
                        onClick={() => setViewChat(false)}
                        style={{
                          border: 'none',
                          color: C.primary,
                          cursor: 'pointer',
                          width: '34px',
                          height: '34px',
                          marginRight: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: '50%',
                          backgroundColor: C.bg,
                          flexShrink: 0,
                        }}
                      >
                        <ArrowLeft size={17} />
                      </button>
                    )}
                    <Avatar src={activeConv.avatar} name={activeConv.recipient} online={activeConv.online} size={isMobile ? 36 : 40} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h3 style={{ fontSize: isMobile ? '15px' : '16px', fontWeight: 800, color: C.heading, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{activeConv.recipient}</h3>
                      <span style={{ fontSize: '11px', color: C.muted, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        <span style={{ width: '6px', height: '6px', backgroundColor: '#10b981', borderRadius: '50%', display: 'inline-block', flexShrink: 0 }} />
                        Active Now ({activeConv.role})
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: isMobile ? '2px' : '8px', flexShrink: 0 }}>
                    <button
                      type="button"
                      aria-label="Call"
                      style={{ backgroundColor: 'transparent', border: 'none', borderRadius: '50%', width: isMobile ? '34px' : '40px', height: isMobile ? '34px' : '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: C.heading }}
                      className="header-icon-btn"
                    >
                      <Phone size={isMobile ? 16 : 18} />
                    </button>
                    <button
                      type="button"
                      aria-label="Conversation settings"
                      style={{ backgroundColor: 'transparent', border: 'none', borderRadius: '50%', width: isMobile ? '34px' : '40px', height: isMobile ? '34px' : '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: C.heading }}
                      className="header-icon-btn"
                    >
                      <Settings size={isMobile ? 16 : 18} />
                    </button>
                  </div>
                </div>

                {/* Messages Panel */}
                <div style={{ flex: 1, minHeight: 0, padding: isMobile ? '14px 12px' : '24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: isMobile ? '12px' : '16px', backgroundColor: '#f8fafc' }}>
                  {messages.length === 0 && (
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: C.faint, gap: '8px' }}>
                      <MessageCircle size={36} style={{ color: C.faint }} />
                      <span style={{ fontSize: '14px', fontWeight: 600 }}>No messages yet</span>
                      <span style={{ fontSize: '12px' }}>Start the conversation by typing below.</span>
                    </div>
                  )}
                  {messages.map((msg) => {
                    const isEditing = String(editingMsgId) === String(msg.id);
                    const isBusy = String(msgActionBusy) === String(msg.id);
                    return (
                      <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', alignItems: msg.isMe ? 'flex-end' : 'flex-start' }}>
                        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', maxWidth: isMobile ? '84%' : '70%', flexDirection: msg.isMe ? 'row-reverse' : 'row' }}>
                          {!msg.isMe && <Avatar name={activeConv.recipient} size={28} />}
                          {isEditing ? (
                            <form
                              onSubmit={(e) => handleSaveEditMessage(e, msg)}
                              style={{ display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: '#ffffff', border: `1px solid ${C.primary}`, borderRadius: '14px', padding: '6px 10px', boxShadow: S.card, minWidth: isMobile ? '200px' : '260px' }}
                            >
                              <input
                                type="text"
                                value={editingMsgText}
                                onChange={(e) => setEditingMsgText(e.target.value)}
                                autoFocus
                                style={{ border: 'none', outline: 'none', fontSize: isMobile ? '16px' : '13px', color: C.heading, background: 'transparent', flex: 1, minWidth: 0 }}
                              />
                              <button
                                type="submit"
                                title="Save"
                                disabled={isBusy || !editingMsgText.trim()}
                                style={{ border: 'none', backgroundColor: C.primary, color: '#fff', borderRadius: '8px', width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                              >
                                <Check size={14} />
                              </button>
                              <button
                                type="button"
                                title="Cancel"
                                onClick={() => { setEditingMsgId(null); setEditingMsgText(''); }}
                                style={{ border: 'none', backgroundColor: C.bg, color: C.muted, borderRadius: '8px', width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                              >
                                <X size={14} />
                              </button>
                            </form>
                          ) : (
                            <div style={{
                              padding: isMobile ? '10px 14px' : '12px 16px',
                              borderRadius: msg.isMe ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                              background: msg.isMe ? G.brand : '#ffffff',
                              color: msg.isMe ? '#ffffff' : C.text,
                              fontSize: '14px',
                              lineHeight: 1.5,
                              boxShadow: msg.isMe ? S.card : '0 2px 6px rgba(0,0,0,0.03)',
                              border: msg.isMe ? 'none' : `1px solid ${C.borderLight}`,
                              wordBreak: 'break-word'
                            }}>
                              {asText(msg.text)}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', marginLeft: msg.isMe ? 0 : '36px', marginRight: msg.isMe ? '4px' : 0 }}>
                          <span style={{ fontSize: '10px', color: C.muted }}>
                            {msg.time}
                          </span>
                          {msg.isMe && !isEditing && (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <button
                                type="button"
                                title="Edit message"
                                disabled={isBusy}
                                onClick={() => handleStartEditMessage(msg)}
                                style={{ border: 'none', background: 'transparent', color: C.muted, padding: '2px 4px', cursor: isBusy ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', borderRadius: '4px' }}
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                title="Delete message"
                                disabled={isBusy}
                                onClick={() => handleDeleteMessage(msg)}
                                style={{ border: 'none', background: 'transparent', color: C.danger || '#dc2626', padding: '2px 4px', cursor: isBusy ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', borderRadius: '4px' }}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Form Input Footer */}
                <form onSubmit={handleSendMessage} style={{ padding: isMobile ? '10px 12px' : '16px 24px', backgroundColor: '#ffffff', borderTop: `1px solid ${C.borderLight}`, display: 'flex', gap: isMobile ? '8px' : '12px', alignItems: 'center', flexShrink: 0 }}>
                  <input
                    type="text"
                    placeholder={`Type a message to ${activeConv.recipient}...`}
                    value={newMessageText}
                    onChange={(e) => setNewMessageText(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      backgroundColor: '#f1f5f9',
                      border: '1px solid transparent',
                      borderRadius: isMobile ? '20px' : '12px',
                      padding: isMobile ? '10px 14px' : '12px 20px',
                      fontSize: isMobile ? '16px' : '14px',
                      color: C.text,
                      outline: 'none',
                      transition: 'all 0.2s'
                    }}
                    className="msg-input"
                  />
                  <button
                    type="submit"
                    style={{
                      backgroundColor: C.primary,
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '50%',
                      width: isMobile ? '40px' : '44px',
                      height: isMobile ? '40px' : '44px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                      boxShadow: S.card,
                      transition: 'transform 0.15s ease'
                    }}
                    className="msg-send-btn"
                  >
                    <Send size={18} style={{ marginLeft: '2px' }} />
                  </button>
                </form>
              </>
            )}
          </div>
        )}
      </div>

      {pendingConfirm && (
        <div
          onClick={() => setPendingConfirm(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.48)',
            backdropFilter: 'blur(4px)',
            zIndex: 10000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="msg-confirm-title"
            style={{
              width: '100%',
              maxWidth: '400px',
              backgroundColor: '#ffffff',
              borderRadius: '20px',
              padding: '24px',
              boxShadow: '0 24px 48px rgba(15, 23, 42, 0.22)',
              border: `1px solid ${C.border}`,
              textAlign: 'center',
            }}
          >
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '14px',
                backgroundColor: '#fef2f2',
                color: '#dc2626',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 14px',
              }}
            >
              <Trash2 size={22} />
            </div>
            <h3
              id="msg-confirm-title"
              style={{
                margin: '0 0 8px',
                fontSize: '18px',
                fontWeight: 800,
                color: C.heading,
              }}
            >
              {pendingConfirm.type === 'conversation' ? 'Delete Conversation?' : 'Delete Message?'}
            </h3>
            <p
              style={{
                margin: '0 0 16px',
                fontSize: '13px',
                color: C.muted,
                lineHeight: 1.5,
              }}
            >
              {pendingConfirm.type === 'conversation'
                ? `All messages with "${pendingConfirm.conv?.recipient}" will be permanently removed.`
                : 'This message will be permanently removed from the conversation.'}
            </p>
            {pendingConfirm.type === 'message' && pendingConfirm.msg?.text && (
              <div
                style={{
                  marginBottom: '18px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: '#f8fafc',
                  border: `1px solid ${C.borderLight}`,
                  fontSize: '13px',
                  color: C.text,
                  maxHeight: '72px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  wordBreak: 'break-word',
                }}
              >
                &ldquo;{asText(pendingConfirm.msg.text)}&rdquo;
              </div>
            )}
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                style={{
                  flex: 1,
                  padding: '10px 16px',
                  borderRadius: '12px',
                  border: `1px solid ${C.border}`,
                  backgroundColor: '#ffffff',
                  color: C.heading,
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                style={{
                  flex: 1,
                  padding: '10px 16px',
                  borderRadius: '12px',
                  border: 'none',
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 6px 14px rgba(220, 38, 38, 0.25)',
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}