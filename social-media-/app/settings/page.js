'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, KeyRound, Settings, Save, MessageCircle, ThumbsUp, AtSign, Users, Mail, Eye, EyeOff, ArrowRight } from 'lucide-react';
import AppShell from '../../components/Appshell';
import useResponsive from '../../lib/useResponsive';
import { C, G, S as STheme, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import { toast, apiErrorMessage } from '../../lib/toast';
import { logoutDrupalSession } from '../../lib/authRole';
import { fetchCurrentSessionUser } from '../../lib/session';
import { respondToFollowRequest, getFollowRequestInfo, toggleFollowBackFromNotification } from '../../lib/drupalFollow';
import { resolveNotificationHref } from '../../lib/notifications';
import { PASSWORD_POLICY_SUMMARY, validatePasswordStrength } from '../../lib/passwordPolicy';
import PasswordStrengthMeter from '../../components/PasswordStrengthMeter';

// getApiUrl() resolved per request

const TABS = [
  { id: 'notifications', label: 'Notification Settings', icon: Settings },
  { id: 'password', label: 'Password', icon: KeyRound },
  { id: 'all_notifications', label: 'Notifications', icon: Bell },
];

const S = {
  label: {
    display: 'block',
    fontSize: '12px',
    fontWeight: 700,
    color: C.muted,
    marginBottom: '6px',
    letterSpacing: '0.2px',
  },
  input: {
    width: '100%',
    padding: '10px 14px',
    borderRadius: '10px',
    border: `1px solid ${C.border}`,
    fontSize: '13px',
    color: C.text,
    backgroundColor: '#fff',
    boxSizing: 'border-box',
    transition: 'border-color 0.15s, box-shadow 0.15s',
  },
  saveBtn: {
    ...P.btn,
    padding: '10px 24px',
    fontSize: '13px',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
  },
};

export default function SettingsPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState('notifications');
  const [notifFilter, setNotifFilter] = useState('all');
  const [toastMsg, setToastMsg] = useState('');
  const [toastType, setToastType] = useState('success');
  const { isMobile } = useResponsive();

  const showToast = (msg, type = 'success') => {
    if (type === 'error') toast.error(msg);
    else toast.success(msg);
  };

  const normalizePrefs = (data = {}) => ({
    allow_comments: data.allow_comments !== false,
    allow_likes: data.allow_likes !== false,
    email_mentions: data.email_mentions !== false,
    email_group_invites: data.email_group_invites !== false,
    email_messages: data.email_messages !== false,
  });

  const saveNotifPrefs = async (prefs, { quiet = false } = {}) => {
    const res = await fetch(`${getApiUrl()}/prefs_proxy.php`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(prefs),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Could not save preferences');
    }
    const json = await res.json().catch(() => ({}));
    if (json.data) {
      setNotifPrefs(normalizePrefs(json.data));
    }
    if (!quiet) showToast('Preferences saved');
    return json;
  };

  // ── Current User (for password changes) ──
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncTabFromUrl = () => {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam && TABS.some((t) => t.id === tabParam)) {
        setActiveTab(tabParam);
      }
    };
    const onSettingsTabEvent = (e) => {
      const nextTab = e?.detail;
      if (nextTab && TABS.some((t) => t.id === nextTab)) {
        setActiveTab(nextTab);
      }
    };
    syncTabFromUrl();
    window.addEventListener('popstate', syncTabFromUrl);
    window.addEventListener('btl:settings-tab', onSettingsTabEvent);
    return () => {
      window.removeEventListener('popstate', syncTabFromUrl);
      window.removeEventListener('btl:settings-tab', onSettingsTabEvent);
    };
  }, []);

  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        if (me?.authenticated) setCurrentUser(me);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    (async () => {
      try {
        const res = await fetch(`${getApiUrl()}/prefs_proxy.php`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = await res.json();
        setNotifPrefs(normalizePrefs(json.data || {}));
      } catch (_) { /* keep defaults */ }
    })();
  }, [currentUser]);

  // ── Notifications State ──
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [notifLoading, setNotifLoading] = useState(false);
  const [allNotifications, setAllNotifications] = useState([]);
  const [notifPrefs, setNotifPrefs] = useState({
    allow_comments: true,
    allow_likes: true,
    email_mentions: true,
    email_group_invites: true,
    email_messages: true,
  });

  // ── Password State ──
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    if (activeTab !== 'all_notifications') return;
    let cancelled = false;
    const loadAllNotifications = async ({ silent = false } = {}) => {
      if (!silent) setNotifLoading(true);
      try {
        const res = await fetch(`${getApiUrl()}/notification_proxy.php`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!res.ok) {
          if (!cancelled) setAllNotifications([]);
          return;
        }
        const json = await res.json();
        const items = (json.data || [])
          .map((n) => ({
            id: n.id,
            type: n.attributes?.notification_type || n.type,
            text: n.attributes?.text || n.attributes?.field_activity_message || '',
            created: n.attributes?.created,
            unread: !!n.attributes?.unread,
            meta: n.attributes?.meta || null,
            resolved: n.attributes?.resolved || null,
          }))
          .filter((n) => n.text.trim() !== '');
        if (!cancelled) setAllNotifications(items);
      } catch (_) {
        if (!cancelled) setAllNotifications([]);
      } finally {
        if (!cancelled && !silent) setNotifLoading(false);
      }
    };
    loadAllNotifications();
    const onRefresh = () => loadAllNotifications({ silent: true });
    if (typeof window !== 'undefined') {
      window.addEventListener('btl:notifs-refresh', onRefresh);
    }
    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('btl:notifs-refresh', onRefresh);
      }
    };
  }, [activeTab]);

  const handleFollowDecision = async (n, accept) => {
    const { meta } = getFollowRequestInfo(n);
    if (!meta) return;
    const actorName = meta.follower_name || 'User';
    const res = await respondToFollowRequest({
      requestId: meta.request_id,
      followerUid: meta.follower_uid,
      followerUuid: meta.follower_uuid,
      followerName: actorName,
      accept,
    });
    if (!res.ok) {
      showToast('Could not update follow request', 'error');
      return;
    }
    const reverseStatus = res.data?.reverse_status || 'none';
    setAllNotifications((prev) => prev.map((item) => {
      if (item.id !== n.id) return item;
      return {
        ...item,
        unread: false,
        resolved: accept ? 'accepted' : 'declined',
        meta: {
          ...(item.meta || {}),
          status: accept ? 'accepted' : 'declined',
          ...(accept ? { reverse_status: reverseStatus } : {}),
        },
        text: accept
          ? `You accepted ${actorName}'s follow request`
          : `You declined ${actorName}'s follow request`,
      };
    }));
    showToast(accept ? `Accepted ${actorName}'s follow request` : `Declined ${actorName}'s follow request`);
  };

  const handleFollowBackDecision = async (n) => {
    const { meta, reverseStatus } = getFollowRequestInfo(n);
    if (!meta) return;
    const actorName = meta.follower_name || 'User';
    const res = await toggleFollowBackFromNotification(meta, reverseStatus);
    if (!res.ok) {
      showToast('Could not update follow request', 'error');
      return;
    }
    setAllNotifications((prev) => prev.map((item) => {
      if (item.id !== n.id) return item;
      return {
        ...item,
        meta: {
          ...(item.meta || {}),
          reverse_status: res.reverseStatus,
        },
      };
    }));
    showToast(
      res.reverseStatus === 'requested'
        ? `Follow request sent to ${actorName}`
        : res.reverseStatus === 'none'
          ? `Updated follow status for ${actorName}`
          : `Now following ${actorName}`
    );
  };

  const handleMarkSingleRead = async (notifId) => {
    if (!notifId) return;
    setAllNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, unread: false } : n)));
    try {
      await fetch(`${getApiUrl()}/notification_proxy.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action: 'mark_seen', notification_id: notifId }),
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('btl:notifs-refresh'));
      }
    } catch (_) { /* ignore */ }
  };

  const handleNotifAction = async (action) => {
    try {
      const res = await fetch(`${getApiUrl()}/notification_proxy.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error('Could not update notifications');
      if (action === 'mark_seen') {
        setAllNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
        showToast('Marked all notifications as read');
      } else if (action === 'clear_all') {
        setAllNotifications([]);
        showToast('All notifications cleared');
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('btl:notifs-refresh'));
      }
    } catch (err) {
      showToast(err.message || 'Action failed', 'error');
    }
  };

  // ──────────────────────────────────────────────────
  // Change Password via Drupal user endpoint
  // ──────────────────────────────────────────────────
  const handleChangePassword = async e => {
    e.preventDefault();

    if (newPassword !== confirmPassword) {
      showToast('Passwords do not match!', 'error');
      return;
    }

    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      showToast(pwCheck.error, 'error');
      return;
    }

    setPasswordSaving(true);

    try {
      let userUuid = currentUser?.uuid || currentUser?.drupalId || null;

      if (!userUuid) {
        const me = await fetchCurrentSessionUser({ force: true }).catch(() => null);
        userUuid = me?.uuid || me?.drupalId || null;
        if (me?.authenticated) setCurrentUser(me);
      }

      if (!userUuid) {
        try {
          const proxyRes = await fetch(`${getApiUrl()}/current_user_proxy.php`, { credentials: 'include' });
          if (proxyRes.ok) {
            const proxyJson = await proxyRes.json();
            userUuid = proxyJson.uuid || null;
          }
        } catch (_) { /* ignore */ }
      }

      if (!userUuid && currentUser?.uid) {
        const lookup = await fetch(`${getApiUrl()}/jsonapi/user/user?filter[drupal_internal__uid]=${currentUser.uid}`, {
          credentials: 'include',
          headers: { Accept: 'application/vnd.api+json' }
        });
        if (lookup.ok) {
          const json = await lookup.json();
          userUuid = json.data?.[0]?.id;
        }
      }

      if (!userUuid) {
        showToast('Could not identify your Drupal user. Please log in again.', 'error');
        setPasswordSaving(false);
        return;
      }

      const tokenRes = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
      const csrfToken = await tokenRes.text();

      const res = await fetch(`${getApiUrl()}/jsonapi/user/user/${userUuid}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          Accept: 'application/vnd.api+json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          data: {
            type: 'user--user',
            id: userUuid,
            attributes: {
              pass: {
                existing: currentPassword,
                value: newPassword,
              },
            },
          },
        }),
      });

      if (res.ok) {
        showToast('Password changed. Please sign in again with the new password.');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');

        // Destroy Drupal session and confirm anonymous before login redirect.
        const ensureLoggedOut = async () => {
          await logoutDrupalSession();
          for (let i = 0; i < 2; i++) {
            try {
              const statusRes = await fetch(`${getApiUrl()}/user/login_status?_format=json`, {
                credentials: 'include',
                headers: { Accept: 'application/json' },
              });
              if (statusRes.ok) {
                const status = await statusRes.json();
                if (status === 0 || status?.login_status === 0) return true;
              }
            } catch (_) { /* retry */ }
            await logoutDrupalSession();
          }
          return false;
        };

        await ensureLoggedOut();
        window.location.href = '/login';
        return;
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(`${err?.errors?.[0]?.detail || apiErrorMessage(err, 'Failed to change password')}`, 'error');
      }
    } catch (err) {
      showToast('Network error. Please try again.', 'error');
    }

    setPasswordSaving(false);
  };

  return (
    <AppShell>
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .settings-tab:hover {
          background: #f0ebff !important;
        }

        .settings-input:focus {
          border-color: #6d28d9 !important;
          box-shadow: 0 0 0 3px rgba(109,40,217,0.1) !important;
          outline: none;
        }

        .toggle-switch {
          position: relative;
          display: inline-block;
          width: 44px;
          height: 24px;
        }

        .toggle-switch input {
          opacity: 0;
          width: 0;
          height: 0;
        }

        .toggle-slider {
          position: absolute;
          cursor: pointer;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: #a99fd0;
          border-radius: 24px;
          transition: 0.3s;
        }

        .toggle-slider:before {
          position: absolute;
          content: "";
          height: 18px;
          width: 18px;
          left: 3px;
          bottom: 3px;
          background: white;
          border-radius: 50%;
          transition: 0.3s;
        }

        input:checked + .toggle-slider {
          background: #6d28d9;
        }

        input:checked + .toggle-slider:before {
          transform: translateX(20px);
        }

        .save-btn:hover {
          opacity: 0.9;
          transform: translateY(-1px);
        }

        .save-btn {
          transition: all 0.2s;
        }
      `}</style>

      {toastMsg && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            backgroundColor: toastType === 'error' ? '#ef4444' : toastType === 'warn' ? '#f59e0b' : '#10b981',
            color: '#fff',
            padding: '12px 20px',
            borderRadius: '12px',
            fontWeight: 700,
            fontSize: '13px',
            zIndex: 9999,
            boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
            animation: 'fadeIn 0.3s ease',
          }}
        >
          {toastMsg}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
          maxWidth: '900px',
          animation: 'fadeIn 0.3s ease',
        }}
      >
        {/* Header */}
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 800, color: C.heading, margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings size={24} />
            Settings
          </h1>
          <p style={{ fontSize: '13px', color: C.muted, margin: 0 }}>
            Manage your profile, notifications, and password
          </p>
        </div>

        <div style={{ display: 'flex', gap: '24px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* Sidebar Tabs */}
          <div
            style={{
              width: isMobile ? '100%' : '200px',
              flexShrink: 0,
              backgroundColor: C.card,
              borderRadius: '16px',
              border: `1px solid ${C.border}`,
              boxShadow: STheme.card,
              padding: '8px',
              display: 'flex',
              flexDirection: isMobile ? 'row' : 'column',
              flexWrap: 'wrap',
              gap: '4px',
            }}
          >
            {TABS.map(tab => {
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.id}
                  className="settings-tab"
                  onClick={() => setActiveTab(tab.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: activeTab === tab.id ? G.brand : 'transparent',
                    color: activeTab === tab.id ? '#fff' : C.muted,
                    fontWeight: activeTab === tab.id ? 700 : 500,
                    fontSize: '13px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    boxShadow: activeTab === tab.id ? STheme.glow : 'none',
                    transition: 'all 0.15s',
                  }}
                >
                  <span style={{ display: 'inline-flex' }}><TabIcon size={16} /></span>
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Main Panel */}
          <div
            style={{
              flex: 1,
              backgroundColor: C.card,
              borderRadius: '16px',
              border: `1px solid ${C.border}`,
              boxShadow: STheme.card,
              padding: isMobile ? '20px' : '28px',
              animation: 'fadeIn 0.2s ease',
            }}
          >

            {/* ── NOTIFICATIONS TAB ── */}
            {activeTab === 'notifications' && (
              <div>
                <h2 style={{ fontSize: '17px', fontWeight: 800, color: C.heading, margin: '0 0 20px' }}>
                  Notification Settings
                </h2>

                {/* Preferences */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0px',
                    marginBottom: '28px',
                    border: `1px solid ${C.border}`,
                    borderRadius: '12px',
                    boxShadow: STheme.card,
                    overflow: 'hidden',
                  }}
                >
                  {[
                    { key: 'allow_comments', label: 'Allow comments on my posts', icon: MessageCircle },
                    { key: 'allow_likes', label: 'Allow likes on my posts', icon: ThumbsUp },
                    { key: 'email_mentions', label: 'Mentions (@me)', icon: AtSign },
                    { key: 'email_group_invites', label: 'Group invitations', icon: Users },
                    { key: 'email_messages', label: 'Private messages', icon: Mail },
                  ].map((pref, idx) => {
                    const PrefIcon = pref.icon;
                    return (
                      <div
                        key={pref.key}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '14px 18px',
                          borderBottom: idx < 4 ? `1px solid ${C.borderLight}` : 'none',
                          backgroundColor: C.card,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <span style={{ display: 'inline-flex' }}><PrefIcon size={18} /></span>
                          <span style={{ fontSize: '13px', fontWeight: 600, color: C.heading }}>{pref.label}</span>
                        </div>

                        <label className="toggle-switch">
                          <input
                            type="checkbox"
                            checked={!!notifPrefs[pref.key]}
                            onChange={async () => {
                              const prev = notifPrefs;
                              const next = { ...prev, [pref.key]: !prev[pref.key] };
                              setNotifPrefs(next);
                              try {
                                setPrefsSaving(true);
                                await saveNotifPrefs(next, { quiet: true });
                                showToast('Preference saved');
                              } catch (err) {
                                setNotifPrefs(prev);
                                showToast(err.message || 'Could not save preference', 'error');
                              } finally {
                                setPrefsSaving(false);
                              }
                            }}
                            disabled={prefsSaving}
                          />
                          <span className="toggle-slider"></span>
                        </label>
                      </div>
                    );
                  })}
                </div>

                <div style={{ paddingTop: '20px', borderTop: `1px solid ${C.borderLight}`, marginTop: '20px' }}>
                  <button
                    className="save-btn"
                    disabled={prefsSaving}
                    onClick={async () => {
                      try {
                        setPrefsSaving(true);
                        await saveNotifPrefs(notifPrefs);
                      } catch (err) {
                        showToast(err.message || 'Could not save preferences', 'error');
                      } finally {
                        setPrefsSaving(false);
                      }
                    }}
                    style={S.saveBtn}
                  >
                    <Save size={14} /> {prefsSaving ? 'Saving…' : 'Save Preferences'}
                  </button>
                </div>
              </div>
            )}

            {/* ── PASSWORD TAB ── */}
            {activeTab === 'password' && (
              <div>
                <h2 style={{ fontSize: '17px', fontWeight: 800, color: C.heading, margin: '0 0 20px' }}>
                  Change Password
                </h2>

                <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div>
                    <label style={S.label}>Current Password</label>
                    <div style={{ position: 'relative' }}>
                      <input
                        className="settings-input"
                        type={showCurrentPassword ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={e => setCurrentPassword(e.target.value)}
                        placeholder="Enter your current password"
                        style={{ ...S.input, paddingRight: 44 }}
                        required
                      />
                      <button type="button" aria-label={showCurrentPassword ? 'Hide password' : 'Show password'} onClick={() => setShowCurrentPassword(v => !v)}
                        style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'none', cursor: 'pointer', color: C.muted, display: 'flex' }}>
                        {showCurrentPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label style={S.label}>New Password</label>
                    <div style={{ position: 'relative' }}>
                      <input
                        className="settings-input"
                        type={showNewPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={e => setNewPassword(e.target.value)}
                        placeholder="Min 8 chars, upper, lower, number, symbol"
                        style={{ ...S.input, paddingRight: 44 }}
                        required
                      />
                      <button type="button" aria-label={showNewPassword ? 'Hide password' : 'Show password'} onClick={() => setShowNewPassword(v => !v)}
                        style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'none', cursor: 'pointer', color: C.muted, display: 'flex' }}>
                        {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                    <PasswordStrengthMeter password={newPassword} />
                  </div>

                  <div>
                    <label style={S.label}>Confirm New Password</label>
                    <div style={{ position: 'relative' }}>
                      <input
                        className="settings-input"
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={e => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        style={{
                          ...S.input,
                          paddingRight: 44,
                          borderColor: confirmPassword && confirmPassword !== newPassword ? '#ef4444' : '',
                        }}
                        required
                      />
                      <button type="button" aria-label={showConfirmPassword ? 'Hide password' : 'Show password'} onClick={() => setShowConfirmPassword(v => !v)}
                        style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'none', cursor: 'pointer', color: C.muted, display: 'flex' }}>
                        {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>

                    {confirmPassword && confirmPassword !== newPassword && (
                      <p style={{ color: '#ef4444', fontSize: '12px', marginTop: '4px' }}>
                        Passwords do not match
                      </p>
                    )}
                  </div>

                  <div
                    style={{
                      padding: '14px 18px',
                      backgroundColor: '#fffbeb',
                      border: '1px solid #fde68a',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: '#92400e',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <KeyRound size={14} />
                    {PASSWORD_POLICY_SUMMARY}
                  </div>

                  <div style={{ paddingTop: '8px', borderTop: `1px solid ${C.borderLight}` }}>
                    <button
                      type="submit"
                      className="save-btn"
                      disabled={passwordSaving || (confirmPassword && confirmPassword !== newPassword)}
                      style={{ ...S.saveBtn, backgroundColor: '#ef4444' }}
                    >
                      {passwordSaving ? 'Changing...' : <><KeyRound size={14} /> Change Password</>}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ── ALL NOTIFICATIONS TAB ── */}
            {activeTab === 'all_notifications' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '20px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h2 style={{ fontSize: '17px', fontWeight: 800, color: C.heading, margin: 0 }}>
                      Notifications
                    </h2>
                    {allNotifications.some((n) => n.unread) && (
                      <span style={{ backgroundColor: C.primarySoft, color: C.primary, fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px' }}>
                        {allNotifications.filter((n) => n.unread).length} unread
                      </span>
                    )}
                  </div>
                  {allNotifications.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      {allNotifications.some((n) => n.unread) && (
                        <button
                          type="button"
                          onClick={() => handleNotifAction('mark_seen')}
                          style={{ border: 'none', background: 'none', color: C.primary, fontSize: '12px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                        >
                          Mark all as read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleNotifAction('clear_all')}
                        style={{ border: 'none', background: 'none', color: '#ef4444', fontSize: '12px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                      >
                        Clear all
                      </button>
                    </div>
                  )}
                </div>

                {notifLoading ? (
                  <div style={{ color: C.muted, fontSize: '13px', padding: '28px', textAlign: 'center' }}>
                    Loading notifications...
                  </div>
                ) : allNotifications.length === 0 ? (
                  <div style={{ color: C.muted, fontSize: '13px', padding: '32px 20px', textAlign: 'center', backgroundColor: C.bg, borderRadius: '12px', border: `1px solid ${C.borderLight}` }}>
                    No notifications yet.
                  </div>
                ) : (() => {
                  const unreadItems = allNotifications.filter((n) => n.unread);
                  const readItems = allNotifications.filter((n) => !n.unread);
                  const visibleNotifs = notifFilter === 'unread'
                    ? unreadItems
                    : notifFilter === 'read'
                      ? readItems
                      : allNotifications;
                  return (
                  <div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
                      {[
                        { id: 'all', label: `All (${allNotifications.length})` },
                        { id: 'unread', label: `Unread (${unreadItems.length})` },
                        { id: 'read', label: `Read (${readItems.length})` },
                      ].map((tab) => {
                        const active = notifFilter === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setNotifFilter(tab.id)}
                            style={{
                              padding: '6px 14px',
                              borderRadius: '999px',
                              border: active ? 'none' : `1px solid ${C.border}`,
                              backgroundColor: active ? C.primary : '#fff',
                              color: active ? '#fff' : C.muted,
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                    {visibleNotifs.length === 0 ? (
                      <div style={{ color: C.muted, fontSize: '13px', padding: '28px 20px', textAlign: 'center', backgroundColor: C.bg, borderRadius: '12px', border: `1px solid ${C.borderLight}` }}>
                        {notifFilter === 'unread' ? 'No unread notifications.' : 'No read notifications yet.'}
                      </div>
                    ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {visibleNotifs.map((n) => {
                      const { isPending, resolved, reverseStatus } = getFollowRequestInfo(n);
                      const handleViewNotif = async () => {
                        if (n.unread) {
                          await handleMarkSingleRead(n.id);
                        }
                        const { meta } = getFollowRequestInfo(n);
                        router.push(resolveNotificationHref(n, meta));
                      };
                      return (
                      <div
                        key={n.id}
                        onClick={handleViewNotif}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px',
                          padding: '12px 14px',
                          backgroundColor: n.unread ? C.primarySoft : '#fff',
                          borderRadius: '12px',
                          border: `1px solid ${n.unread ? C.primary + '33' : C.borderLight}`,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: C.bg, color: C.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <Bell size={15} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '13px', fontWeight: n.unread ? 700 : 500, color: C.heading, wordBreak: 'break-word' }}>
                            {n.text}
                          </div>
                          <div style={{ fontSize: '11px', color: C.muted, marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span>{n.created ? new Date(n.created).toLocaleString() : 'Recently'}</span>
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              color: n.unread ? C.primary : C.muted,
                              textTransform: 'uppercase',
                            }}>
                              {n.unread ? 'Unread' : 'Read'}
                            </span>
                          </div>
                        </div>
                        {isPending ? (
                          <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleFollowDecision(n, true)}
                              style={{ padding: '6px 12px', borderRadius: '8px', border: 'none', backgroundColor: C.primary, color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFollowDecision(n, false)}
                              style={{ padding: '6px 12px', borderRadius: '8px', border: `1px solid ${C.border}`, backgroundColor: '#fff', color: C.heading, fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                            >
                              Decline
                            </button>
                          </div>
                        ) : resolved ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                            <span style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '3px 9px',
                              borderRadius: '999px',
                              backgroundColor: resolved === 'accepted' ? '#ecfdf5' : '#f1f5f9',
                              color: resolved === 'accepted' ? '#047857' : '#64748b',
                            }}>
                              {resolved === 'accepted' ? 'Accepted' : 'Declined'}
                            </span>
                            {resolved === 'accepted' && (
                              <button
                                type="button"
                                onClick={() => handleFollowBackDecision(n)}
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '8px',
                                  border: reverseStatus === 'none' ? 'none' : `1px solid ${C.border}`,
                                  backgroundColor: reverseStatus === 'none' ? C.primary : '#fff',
                                  color: reverseStatus === 'none' ? '#fff' : C.heading,
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                {reverseStatus === 'following' ? 'Following' : reverseStatus === 'requested' ? 'Requested' : 'Follow Back'}
                              </button>
                            )}
                          </div>
                        ) : null}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                          {n.unread && (
                            <button
                              type="button"
                              title="Mark as read"
                              onClick={() => handleMarkSingleRead(n.id)}
                              style={{ border: 'none', background: 'none', color: C.primary, fontSize: '11px', fontWeight: 700, cursor: 'pointer', padding: '4px 6px' }}
                            >
                              Mark read
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleViewNotif}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '5px 10px',
                              borderRadius: '8px',
                              border: `1px solid ${C.border}`,
                              backgroundColor: '#fff',
                              color: C.heading,
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            View <ArrowRight size={12} />
                          </button>
                        </div>
                      </div>
                      );
                    })}
                    </div>
                    )}
                  </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}