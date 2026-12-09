'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import AppShell from '../../components/Appshell';
import { C, G, S } from '../../lib/theme';
import { Search, User, UsersRound } from 'lucide-react';
import { getApiUrl } from '../../lib/config';
import { followUser, matchesFollowRow } from '../../lib/drupalFollow';
import { fetchCurrentSessionUser, avatarProxyUrl } from '../../lib/session';

function mapSearchUser(u) {
  const uid = u.attributes?.drupal_internal__uid ?? u.attributes?.drupal_internal_uid ?? null;
  const roles = u.attributes?.roles || [];
  const role = roles.includes('administrator') || roles.includes('sitemanager') ? 'Administrator' : 'Employee';
  const username = u.attributes?.name || u.attributes?.username || '';
  const displayName = u.attributes?.display_name || username;
  return {
    id: u.id,
    uid,
    name: username,
    displayName,
    role,
    avatar: uid ? avatarProxyUrl({ uid }) : null,
  };
}

function mapSearchGroup(g) {
  const id = g.id || g.attributes?.drupal_internal__id;
  const label = g.attributes?.label || g.attributes?.title || g.label || 'Community';
  const members = g.attributes?.members_count ?? g.attributes?.member_count;
  return {
    id,
    label,
    members,
    href: id ? `/communities/${id}` : '/communities',
  };
}

function SearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = (searchParams.get('q') || '').trim();
  const tabParam = (searchParams.get('tab') || 'people').toLowerCase();
  const activeTab = tabParam === 'communities' ? 'communities' : 'people';

  const [currentUser, setCurrentUser] = useState({ name: '' });
  const [matchedUsers, setMatchedUsers] = useState([]);
  const [matchedGroups, setMatchedGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 2800);
  };

  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        if (me?.authenticated) setCurrentUser(me);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!query) {
      setMatchedUsers([]);
      setMatchedGroups([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    const q = query.toLowerCase();

    (async () => {
      try {
        const apiUrl = getApiUrl();
        const [usersRes, groupsRes] = await Promise.all([
          fetch(`${apiUrl}/users_proxy.php?q=${encodeURIComponent(query)}&limit=40`, {
            credentials: 'include',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
          }),
          fetch(`${apiUrl}/groups_proxy.php`, {
            credentials: 'include',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
          }),
        ]);

        const usersJson = usersRes.ok ? await usersRes.json() : { data: [] };
        const apiUsers = (usersJson.data || [])
          .map(mapSearchUser)
          .filter((u) => u.name && u.name.toLowerCase() !== 'anonymous');

        let follows = [];
        let requestsSent = [];
        let me = { uid: currentUser.uid, uuid: currentUser.uuid, name: currentUser.name };
        try {
          const fRes = await fetch(`${getApiUrl()}/follow_proxy.php`, { credentials: 'include', cache: 'no-store' });
          if (fRes.ok) {
            const fJson = await fRes.json();
            follows = fJson.data || [];
            requestsSent = Array.isArray(fJson.requests_sent) ? fJson.requests_sent : [];
            if (fJson.current_user) {
              me = fJson.current_user;
            }
          }
        } catch (e) { /* ignore */ }
        const mine = follows.filter((r) => matchesFollowRow(r, 'follower', me));

        const users = apiUsers.map((u) => {
          const isFollowing = mine.some((r) => matchesFollowRow(r, 'target', { uid: u.uid, uuid: u.id, name: u.displayName, accountName: u.name }));
          const isRequested = !isFollowing && requestsSent.some((r) => matchesFollowRow(r, 'target', { uid: u.uid, uuid: u.id, name: u.displayName, accountName: u.name }));
          return { ...u, isFollowing, isRequested };
        });

        const groupsJson = groupsRes.ok ? await groupsRes.json() : { data: [] };
        const groups = (groupsJson.data || [])
          .map(mapSearchGroup)
          .filter((g) => (g.label || '').toLowerCase().includes(q));

        if (!cancelled) {
          setMatchedUsers(users);
          setMatchedGroups(groups);
        }
      } catch (e) {
        console.error('Search error:', e);
        if (!cancelled) {
          setMatchedUsers([]);
          setMatchedGroups([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [query]);

  useEffect(() => {
    const syncSearchFollows = async () => {
      try {
        const fRes = await fetch(`${getApiUrl()}/follow_proxy.php`, { credentials: 'include', cache: 'no-store' });
        if (!fRes.ok) return;
        const fJson = await fRes.json();
        const follows = fJson.data || [];
        const requestsSent = Array.isArray(fJson.requests_sent) ? fJson.requests_sent : [];
        const me = fJson.current_user || { uid: currentUser.uid, uuid: currentUser.uuid, name: currentUser.name };
        const mine = follows.filter((r) => matchesFollowRow(r, 'follower', me));
        setMatchedUsers((prev) => prev.map((u) => {
          const isFollowing = mine.some((r) => matchesFollowRow(r, 'target', { uid: u.uid, uuid: u.id, name: u.displayName, accountName: u.name }));
          const isRequested = !isFollowing && requestsSent.some((r) => matchesFollowRow(r, 'target', { uid: u.uid, uuid: u.id, name: u.displayName, accountName: u.name }));
          return { ...u, isFollowing, isRequested };
        }));
      } catch (_) { /* ignore */ }
    };
    window.addEventListener('btl:follow-updated', syncSearchFollows);
    return () => window.removeEventListener('btl:follow-updated', syncSearchFollows);
  }, [currentUser.uid, currentUser.uuid, currentUser.name]);

  const handleToggleFollow = async (targetUser, e) => {
    e.stopPropagation();
    const wasFollowing = !!targetUser.isFollowing;
    const wasRequested = !!targetUser.isRequested;
    const action = wasFollowing ? 'unfollow' : wasRequested ? 'cancel_request' : 'follow';
    const optimistic = action === 'follow'
      ? { isFollowing: false, isRequested: true }
      : { isFollowing: false, isRequested: false };
    const targetUuid = targetUser.id;
    const label = targetUser.displayName || targetUser.name;

    setMatchedUsers((prev) =>
      prev.map((u) => (u.name === targetUser.name ? { ...u, ...optimistic } : u))
    );

    if (targetUuid) {
      try {
        const res = await followUser({
          targetUuid,
          targetUid: targetUser.uid,
          targetName: targetUser.name,
          action,
        });
        if (!res.ok) {
          setMatchedUsers((prev) =>
            prev.map((u) => (u.name === targetUser.name ? { ...u, isFollowing: wasFollowing, isRequested: wasRequested } : u))
          );
          showToast('Could not update follow request');
          return;
        }
        const json = await res.json().catch(() => ({}));
        const status = json?.follow_status;
        if (status === 'following') {
          setMatchedUsers((prev) => prev.map((u) => (u.name === targetUser.name ? { ...u, isFollowing: true, isRequested: false } : u)));
        } else if (status === 'requested') {
          setMatchedUsers((prev) => prev.map((u) => (u.name === targetUser.name ? { ...u, isFollowing: false, isRequested: true } : u)));
        } else if (status === 'none') {
          setMatchedUsers((prev) => prev.map((u) => (u.name === targetUser.name ? { ...u, isFollowing: false, isRequested: false } : u)));
        }
        showToast(
          action === 'follow' && status !== 'following'
            ? `Follow request sent to ${label}`
            : action === 'cancel_request'
              ? `Cancelled follow request to ${label}`
              : `Unfollowed ${label}`
        );
      } catch (err) {
        setMatchedUsers((prev) =>
          prev.map((u) => (u.name === targetUser.name ? { ...u, isFollowing: wasFollowing, isRequested: wasRequested } : u))
        );
        console.error('Drupal follow sync failed:', err);
      }
    }
  };

  const setTab = (tab) => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (tab !== 'people') params.set('tab', tab);
    router.replace(`/search?${params.toString()}`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '640px', margin: '0 auto', padding: '10px' }}>
      {toastMsg && (
        <div style={{ position: 'fixed', bottom: '24px', right: '24px', background: G.brand, color: '#fff', padding: '12px 22px', borderRadius: '12px', fontWeight: 600, fontSize: '13px', zIndex: 9999, boxShadow: S.card }}>
          {toastMsg}
        </div>
      )}

      <div style={{ padding: '10px 0', borderBottom: `1px solid ${C.border}` }}>
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0, color: C.heading }}>Search</h1>
        <p style={{ margin: '4px 0 0', fontSize: '14px', color: C.muted }}>
          {query
            ? `Results for “${query}”`
            : 'Search for people and communities from the header'}
        </p>
      </div>

      {!query ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: C.muted, fontSize: '14px', background: '#fff', borderRadius: '12px', border: `1px solid ${C.border}`, boxShadow: S.card }}>
          <div style={{ marginBottom: '12px' }}><Search size={36} color={C.faint} /></div>
          <div>Type in the header search to find people and communities.</div>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: '8px' }}>
            {[
              { id: 'people', label: `People (${matchedUsers.length})` },
              { id: 'communities', label: `Communities (${matchedGroups.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '999px',
                  border: activeTab === t.id ? 'none' : `1px solid ${C.border}`,
                  background: activeTab === t.id ? G.brand : '#fff',
                  color: activeTab === t.id ? '#fff' : C.heading,
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: C.muted, fontSize: '14px', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
              <Search size={16} /> Searching...
            </div>
          ) : activeTab === 'people' ? (
            matchedUsers.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px 20px', color: C.muted, fontSize: '14px', background: '#fff', borderRadius: '12px', border: `1px solid ${C.border}`, boxShadow: S.card }}>
                <div style={{ marginBottom: '12px' }}><User size={36} color={C.faint} /></div>
                <div>No people found for “{query}”</div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {matchedUsers.map((usr) => (
                  <div
                    key={usr.id || usr.name}
                    onClick={() => router.push(`/profile?username=${encodeURIComponent(usr.name)}`)}
                    style={{
                      background: '#fff',
                      border: `1px solid ${C.border}`,
                      borderRadius: '12px',
                      padding: '14px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '8px',
                      cursor: 'pointer',
                      boxShadow: S.card,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div style={{ width: '48px', height: '48px', borderRadius: '50%', overflow: 'hidden', flexShrink: 0, border: `1.5px solid ${C.border}` }}>
                        {usr.avatar ? (
                          <img
                            src={usr.avatar}
                            alt={usr.displayName}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            onError={(e) => { e.currentTarget.style.display = 'none'; if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = 'flex'; }}
                          />
                        ) : null}
                        <div style={{ width: '100%', height: '100%', background: G.brand, color: '#fff', display: usr.avatar ? 'none' : 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px', fontWeight: 800 }}>
                          {(usr.displayName || usr.name || '?').charAt(0).toUpperCase()}
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '14px', fontWeight: 700, color: C.heading }}>{usr.displayName || usr.name}</span>
                        <span style={{ fontSize: '12px', color: C.muted, marginTop: '2px' }}>@{usr.name?.toLowerCase()} • {usr.role || 'Member'}</span>
                      </div>
                    </div>

                    {usr.name?.toLowerCase() !== currentUser.name?.toLowerCase() && (
                      <button
                        onClick={(e) => handleToggleFollow(usr, e)}
                        style={{
                          padding: '6px 16px',
                          borderRadius: '8px',
                          border: (usr.isFollowing || usr.isRequested) ? `1.5px solid ${C.border}` : 'none',
                          background: (usr.isFollowing || usr.isRequested) ? 'transparent' : G.brand,
                          color: (usr.isFollowing || usr.isRequested) ? C.heading : '#fff',
                          fontSize: '13px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {usr.isFollowing ? 'Following' : usr.isRequested ? 'Requested' : 'Follow'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : matchedGroups.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: C.muted, fontSize: '14px', background: '#fff', borderRadius: '12px', border: `1px solid ${C.border}`, boxShadow: S.card }}>
              <div style={{ marginBottom: '12px' }}><UsersRound size={36} color={C.faint} /></div>
              <div>No communities found for “{query}”</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {matchedGroups.map((g) => (
                <div
                  key={g.id || g.label}
                  onClick={() => router.push(g.href)}
                  style={{
                    background: '#fff',
                    border: `1px solid ${C.border}`,
                    borderRadius: '12px',
                    padding: '14px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    cursor: 'pointer',
                    boxShadow: S.card,
                  }}
                >
                  <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: 'linear-gradient(135deg,#10b981,#0ea5e9)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <UsersRound size={20} />
                  </div>
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: C.heading }}>{g.label}</div>
                    <div style={{ fontSize: '12px', color: C.muted, marginTop: '2px' }}>
                      {g.members != null ? `${g.members} members` : 'Community'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <AppShell>
      <Suspense fallback={
        <div style={{ textAlign: 'center', padding: '80px 0', color: C.muted, fontSize: '14px', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
          <Search size={16} /> Loading search results...
        </div>
      }>
        <SearchContent />
      </Suspense>
    </AppShell>
  );
}
