'use client';

import React, { useState, useEffect, useMemo } from 'react';
import AppShell from '../../components/Appshell';
import { Users, UserPlus, UserCheck, Trash2, X, LayoutGrid, List, Search, Edit, Building2, Eye, EyeOff } from 'lucide-react';
import useResponsive from '../../lib/useResponsive';
import { C, G, S as STheme, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import { toast } from '../../lib/toast';
import { followUser } from '../../lib/drupalFollow';
import { fetchCurrentSessionUser, avatarProxyUrl } from '../../lib/session';
import { isAdminPortalRole } from '../../lib/authRole';
import HrmsImportModal from '../../components/HrmsImportModal';

function mapUserRecord(u) {
  const uid = u.attributes?.drupal_internal__uid ?? u.attributes?.drupal_internal_uid ?? null;
  const roles = u.attributes?.roles || [];
  return {
    id: u.id,
    uid,
    name: u.attributes?.name || u.attributes?.display_name || u.attributes?.username || 'Unknown User',
    displayName: u.attributes?.display_name || u.attributes?.name || u.attributes?.username || 'Unknown User',
    email: u.attributes?.mail || `${u.attributes?.name || 'user'}@unknown`,
    role: roles.includes('administrator') || roles.includes('sitemanager') ? 'Administrator' : 'Employee',
    status: u.attributes?.status !== false ? 'Active' : 'Blocked',
    created: u.attributes?.created || '',
    avatar: uid ? avatarProxyUrl({ uid }) : 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
    isFollowing: false,
  };
}

async function getCsrfToken() {
  const apiUrl = getApiUrl();
  const res = await fetch(`${apiUrl}/session/token`, { credentials: 'include' });
  if (!res.ok) throw new Error('Could not get CSRF token - login to Drupal first');
  return (await res.text()).trim();
}

export default function UsersDirectoryPage() {
  const { isMobile } = useResponsive();
  const [currentUser, setCurrentUser] = useState({ name: '', role: 'Member', initials: '?' });
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showHrmsModal, setShowHrmsModal] = useState(false);
  const [hrmsEmployees, setHrmsEmployees] = useState([]);
  const [hrmsLoading, setHrmsLoading] = useState(false);
  const [hrmsSearch, setHrmsSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null);
  const [viewMode, setViewMode] = useState('cards');
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const [selectedUser, setSelectedUser] = useState(null);
  const [drawerMode, setDrawerMode] = useState('view');
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editStatus, setEditStatus] = useState(true);
  const [editSaving, setEditSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [followFilter, setFollowFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');

  const isAdmin = profileLoaded && isAdminPortalRole(currentUser.role, currentUser.name);

  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        if (me?.authenticated && me.name) {
          setCurrentUser({
            name: me.name,
            role: me.role || 'Employee',
            initials: me.initials || me.name.substring(0, 2).toUpperCase(),
          });
        }
      })
      .catch(() => {})
      .finally(() => setProfileLoaded(true));
  }, []);

  async function loadApiUsers() {
      setLoading(true);
      setLoadError(null);
      const apiUrl = getApiUrl();
      try {
        const res = await fetch(`${apiUrl}/users_proxy.php`, {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          credentials: 'include',
        });
        if (!res.ok) throw new Error(`Server returned status ${res.status}`);
        const json = await res.json();
        const parsed = (json.data || [])
          .filter((u) => (u.attributes?.drupal_internal__uid ?? u.attributes?.drupal_internal_uid ?? 0) > 0)
          .map(mapUserRecord);

        try {
          const fRes = await fetch(`${apiUrl}/follow_proxy.php`, {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
          });
          if (fRes.ok) {
            const fJson = await fRes.json();
            const follows = Array.isArray(fJson.data) ? fJson.data : (Array.isArray(fJson) ? fJson : []);
            const meUid = fJson.current_user?.uid != null ? String(fJson.current_user.uid) : null;
            const meUuid = fJson.current_user?.uuid ? String(fJson.current_user.uuid) : null;
            const meName = fJson.current_user?.name ? String(fJson.current_user.name).toLowerCase() : null;
            const mine = follows.filter((f) => {
              if (meUid && String(f.follower_uid) === meUid) return true;
              if (meUuid && String(f.follower_uuid) === meUuid) return true;
              if (meName && String(f.follower_name || '').toLowerCase() === meName) return true;
              return false;
            });
            const byUuid = new Set();
            const byUid = new Set();
            const byName = new Set();
            mine.forEach((f) => {
              if (f.target_uuid) byUuid.add(String(f.target_uuid));
              if (f.target_uid != null && f.target_uid !== '') byUid.add(String(f.target_uid));
              if (f.target_name) byName.add(String(f.target_name).toLowerCase());
            });
            parsed.forEach((u) => {
              u.isFollowing =
                byUuid.has(String(u.id)) ||
                (u.uid != null && byUid.has(String(u.uid))) ||
                byName.has(String(u.name).toLowerCase());
            });
          }
        } catch (_) { /* ignore */ }

        setUsers(parsed);
      } catch (err) {
        console.error('Failed to load users from database:', err);
        setLoadError('Could not load users from the database. Check your connection and try again.');
        setUsers([]);
      } finally {
        setLoading(false);
      }
    }

  useEffect(() => {
    loadApiUsers();
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('engage_users_view');
      if (saved === 'cards' || saved === 'list') setViewMode(saved);
    }
  }, []);

  useEffect(() => {
    if (!showCreateForm || hrmsEmployees.length > 0 || hrmsLoading) return;
    setHrmsLoading(true);
    fetch('/api/hrms-employees', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setHrmsEmployees(Array.isArray(j?.data) ? j.data : []))
      .catch(() => {})
      .finally(() => setHrmsLoading(false));
  }, [showCreateForm]);

  const filteredUsers = useMemo(() => {
    let list = [...users];
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((u) =>
        [u.name, u.displayName, u.email, String(u.uid ?? '')].some((v) =>
          String(v).toLowerCase().includes(q)
        )
      );
    }
    if (roleFilter !== 'all') list = list.filter((u) => u.role === roleFilter);
    if (statusFilter !== 'all') list = list.filter((u) => u.status === statusFilter);
    if (followFilter === 'following') list = list.filter((u) => u.isFollowing);
    if (followFilter === 'not_following') list = list.filter((u) => !u.isFollowing);

    list.sort((a, b) => {
      if (sortBy === 'uid') return (a.uid ?? 0) - (b.uid ?? 0);
      if (sortBy === 'created') {
        const ta = a.created ? new Date(a.created).getTime() : 0;
        const tb = b.created ? new Date(b.created).getTime() : 0;
        return tb - ta;
      }
      return (a.displayName || a.name).localeCompare(b.displayName || b.name);
    });
    return list;
  }, [users, searchQuery, roleFilter, statusFilter, followFilter, sortBy]);

  const showToast = (msg) => {
    if (/fail|error|reject/i.test(msg)) toast.error(msg);
    else toast.success(msg);
  };

  async function recordActivityLog(user, action, target) {
    try {
      const token = await getCsrfToken();
      await fetch(`${getApiUrl()}/jsonapi/activity/activity`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          Accept: 'application/vnd.api+json',
          'X-CSRF-Token': token,
        },
        body: JSON.stringify({
          data: {
            type: 'activity--activity',
            attributes: {
              field_activity_message: `${user} ${action} "${target}"`,
              field_activity_output: `${user} ${action} "${target}"`,
            },
          },
        }),
      });
    } catch (err) {
      console.error('Failed to post activity to Drupal:', err);
    }
  }

  const openUserDrawer = (usr) => {
    setSelectedUser(usr);
    setDrawerMode('view');
    setEditName(usr.name);
    setEditEmail(usr.email);
    setEditPassword('');
    setEditStatus(usr.status === 'Active');
  };

  const closeUserDrawer = () => {
    setSelectedUser(null);
    setDrawerMode('view');
  };

  const updateUserInState = (userId, patch) => {
    const apply = (u) => (u.id === userId ? { ...u, ...patch } : u);
    setUsers((prev) => prev.map(apply));
    setSelectedUser((prev) => (prev?.id === userId ? { ...prev, ...patch } : prev));
  };

  const handleSaveUserEdit = async (e) => {
    e.preventDefault();
    if (!selectedUser || !isAdmin) return;
    if (editPassword && editPassword.length < 8) {
      showToast('Password must be at least 8 characters');
      return;
    }
    setEditSaving(true);
    try {
      const token = await getCsrfToken();
      const attributes = {
        name: editName.trim(),
        mail: editEmail.trim(),
        status: editStatus ? 1 : 0,
      };
      if (editPassword.trim()) {
        attributes.pass = editPassword;
      }
      const res = await fetch(`${getApiUrl()}/users_proxy.php`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-Token': token,
        },
        body: JSON.stringify({
          data: {
            type: 'user--user',
            id: selectedUser.id,
            attributes,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || json?.message || `HTTP ${res.status}`);

      const updated = mapUserRecord(json.data);
      updated.isFollowing = selectedUser.isFollowing;
      const passwordWasReset = !!editPassword.trim();
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSelectedUser(updated);
      setEditPassword('');
      setDrawerMode('view');
      showToast(
        passwordWasReset
          ? `Updated "${updated.name}" and reset password`
          : `Updated "${updated.name}" successfully`
      );
      recordActivityLog(currentUser.name, 'updated user:', updated.name);
    } catch (err) {
      showToast(`Save failed: ${err.message}`);
    } finally {
      setEditSaving(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUsername.trim()) return;
    if (!newRole) {
      showToast('Please select a role (Administrator or Employee) before creating the user.');
      return;
    }

    const username = newUsername.trim();
    const email = newEmail.trim() || `${username.toLowerCase().replace(/\s+/g, '')}@example.com`;
    const password = newPassword || '123456789';

    try {
      const res = await fetch(`${getApiUrl()}/signup_proxy.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: username,
          email,
          pass: password,
          display_name: newDisplayName.trim() || username,
          role: newRole === 'administrator' ? 'administrator' : 'employee',
        }),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result?.error || result?.message || 'Signup rejected the request');

      const newUser = {
        id: result.uuid || `user-${result.uid}`,
        uid: result.uid ? Number(result.uid) : null,
        name: result.name || username,
        displayName: result.name || username,
        email: result.email || email,
        role: newRole === 'administrator' ? 'Administrator' : 'Employee',
        status: 'Active',
        created: new Date().toISOString(),
        avatar: result.uid ? avatarProxyUrl({ uid: result.uid }) : 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
        isFollowing: false,
      };

      setUsers((prev) => [newUser, ...prev]);
      setNewUsername('');
      setNewDisplayName('');
      setNewEmail('');
      setNewPassword('');
      setHrmsSearch('');
      setShowCreateForm(false);
      showToast(`Created "${newUser.name}" in database!`);
      recordActivityLog(currentUser.name, 'created a new user:', newUser.name);
    } catch (err) {
      showToast(`DB Error: ${err.message}`);
    }
  };

  const handleToggleFollow = async (targetUserId, targetUserName) => {
    const target = users.find((u) => u.id === targetUserId);
    const isCurrentlyFollowing = !!target?.isFollowing;
    const nextState = !isCurrentlyFollowing;

    updateUserInState(targetUserId, { isFollowing: nextState });

    try {
      const res = await followUser({
        targetUuid: targetUserId,
        targetUid: target?.uid,
        targetName: targetUserName,
        follow: nextState,
      });
      if (!res.ok) {
        updateUserInState(targetUserId, { isFollowing: isCurrentlyFollowing });
        showToast(`Action failed (HTTP ${res.status})`);
        return;
      }
      showToast(nextState ? `Now following ${targetUserName}!` : `Unfollowed ${targetUserName}`);
      recordActivityLog(currentUser.name, nextState ? 'started following' : 'unfollowed', targetUserName);
    } catch (err) {
      updateUserInState(targetUserId, { isFollowing: isCurrentlyFollowing });
      showToast(`Action failed: ${err.message}`);
    }
  };

  const requestDeleteUser = (userId, userName) => {
    if (!userId) {
      showToast('Delete failed: User ID is missing');
      return;
    }
    if (userName === currentUser.name) {
      showToast('You cannot delete the currently logged-in user');
      return;
    }
    setPendingDelete({ id: userId, name: userName });
  };

  const cancelDeleteUser = () => setPendingDelete(null);

  const confirmDeleteUser = async () => {
    if (!pendingDelete) return;
    const { id: userId, name: userName } = pendingDelete;
    setPendingDelete(null);

    try {
      const token = await getCsrfToken();
      const res = await fetch(`${getApiUrl()}/delete_user_proxy.php?uuid=${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { Accept: 'application/json', 'X-CSRF-Token': token },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.message || `Server returned status ${res.status}`);

      setUsers((prev) => prev.filter((u) => u.id !== userId));
      if (selectedUser?.id === userId) closeUserDrawer();
      showToast(`User "${userName}" permanently deleted!`);
      recordActivityLog(currentUser.name, 'deleted user:', userName);
    } catch (err) {
      showToast(`Delete failed: ${err.message}`);
    }
  };

  const setUsersViewMode = (mode) => {
    setViewMode(mode);
    if (typeof window !== 'undefined') window.localStorage.setItem('engage_users_view', mode);
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const ids = filteredUsers.map((u) => u.id);
    const all = ids.length > 0 && ids.every((id) => selectedIds.has(id));
    setSelectedIds(all ? new Set() : new Set(ids));
  };

  const handleBulkAction = async (action) => {
    const uuids = Array.from(selectedIds);
    if (uuids.length === 0) return;
    if (action === 'delete' && !confirm(`Permanently delete ${uuids.length} user(s)?`)) return;
    try {
      const token = await getCsrfToken();
      const res = await fetch(`${getApiUrl()}/users_bulk_proxy.php`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-Token': token,
        },
        body: JSON.stringify({ action, uuids }),
      });
      const json = await res.json().catch(() => ({}));
      const processed = json.processed || [];
      const failed = json.failed || [];
      if (action === 'delete') {
        const removed = new Set(processed.map((p) => p.uuid));
        setUsers((prev) => prev.filter((u) => !removed.has(u.id)));
        if (selectedUser && removed.has(selectedUser.id)) closeUserDrawer();
      } else {
        const updated = new Set(processed.map((p) => p.uuid));
        setUsers((prev) =>
          prev.map((u) =>
            updated.has(u.id) ? { ...u, status: action === 'activate' ? 'Active' : 'Blocked' } : u
          )
        );
      }
      setSelectedIds(new Set());
      showToast(
        failed.length
          ? `${action}: ${processed.length} ok, ${failed.length} failed`
          : `${action}: ${processed.length} user(s) updated`
      );
    } catch (err) {
      showToast(`Bulk ${action} failed: ${err.message}`);
    }
  };

  const drawerOpen = showCreateForm || !!selectedUser;

  return (
    <AppShell>
      {/* Create User drawer */}
      <div
        onClick={() => setShowCreateForm(false)}
        style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.4)', backdropFilter: 'blur(4px)', zIndex: 9999,
          opacity: showCreateForm ? 1 : 0, pointerEvents: showCreateForm ? 'auto' : 'none',
          transition: 'opacity 0.3s ease',
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute', top: 0, right: 0, width: isMobile ? '100%' : '440px', height: '100%',
            backgroundColor: '#ffffff', boxShadow: '-8px 0 32px rgba(15, 23, 42, 0.15)',
            display: 'flex', flexDirection: 'column',
            transform: showCreateForm ? 'translateX(0)' : 'translateX(100%)',
            transition: 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
            padding: '40px 32px', boxSizing: 'border-box', overflowY: 'auto',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '32px' }}>
            <div>
              <h3 style={{ margin: '0 0 8px 0', fontSize: '20px', fontWeight: '800', color: C.heading, display: 'flex', alignItems: 'center', gap: '10px' }}>
                <UserPlus size={22} style={{ color: C.primary }} /> Create New User
              </h3>
              <p style={{ margin: 0, fontSize: '13px', color: C.muted, lineHeight: 1.5 }}>
                Fill in the credentials to register a new user in the database.
              </p>
            </div>
            <button onClick={() => setShowCreateForm(false)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', padding: '8px', display: 'flex', borderRadius: '50%', backgroundColor: C.bg }}>
              <X size={18} />
            </button>
          </div>
          <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: '20px', flex: 1 }}>
            <div style={{ padding: '12px', borderRadius: '12px', background: '#f8fafc', border: `1px solid ${C.border}` }}>
              <label style={{ ...S.label, marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Building2 size={14} color={C.primary} /> Pick Employee from HRMS (Optional)
              </label>
              <input
                type="text"
                placeholder={hrmsLoading ? 'Loading HRMS employees…' : 'Search HRMS employee by name or email…'}
                value={hrmsSearch}
                onChange={(e) => setHrmsSearch(e.target.value)}
                style={{ ...S.input, marginBottom: hrmsSearch.trim() || hrmsEmployees.length ? '8px' : 0, background: '#fff' }}
              />
              {!hrmsLoading && hrmsEmployees.length > 0 && (
                <div style={{ maxHeight: '140px', overflowY: 'auto', borderRadius: '8px', border: `1px solid ${C.border}`, background: '#fff' }}>
                  {hrmsEmployees
                    .filter((emp) => {
                      const q = hrmsSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        emp.name.toLowerCase().includes(q) ||
                        emp.email.toLowerCase().includes(q) ||
                        emp.department.toLowerCase().includes(q) ||
                        String(emp.empId ?? '').includes(q)
                      );
                    })
                    .slice(0, 30)
                    .map((emp) => (
                      <div
                        key={`${emp.empId}:${emp.username}`}
                        onClick={() => {
                          setNewUsername(emp.username);
                          setNewDisplayName(emp.name);
                          setNewEmail(emp.email);
                          if (!newPassword) setNewPassword('123456789');
                          if (!newRole) setNewRole('employee');
                          setHrmsSearch('');
                        }}
                        style={{
                          padding: '8px 10px',
                          cursor: 'pointer',
                          borderBottom: `1px solid ${C.border}`,
                          fontSize: '12px',
                        }}
                      >
                        <div style={{ fontWeight: 700, color: C.heading }}>{emp.name} {emp.empId != null ? `(#${emp.empId})` : ''}</div>
                        <div style={{ color: C.muted, fontSize: '11px' }}>{emp.email}{emp.department ? ` · ${emp.department}` : ''}</div>
                      </div>
                    ))}
                </div>
              )}
            </div>
            <div>
              <label style={S.label}>Username</label>
              <input type="text" required placeholder="e.g. john_doe" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Email Address</label>
              <input type="email" placeholder="john@example.com" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  style={{ ...S.input, paddingRight: '42px' }}
                />
                <button
                  type="button"
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowNewPassword((v) => !v)}
                  style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'none', cursor: 'pointer', color: C.muted, display: 'flex', padding: 0 }}
                >
                  {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            <div>
              <label style={S.label}>Assign Role</label>
              <select value={newRole} onChange={(e) => setNewRole(e.target.value)} style={S.input} required>
                <option value="">Select a role…</option>
                <option value="administrator">Administrator</option>
                <option value="employee">Employee (User)</option>
              </select>
            </div>
            <button type="submit" disabled={!newRole || !newUsername.trim()} style={{ ...S.submitBtn, opacity: (!newRole || !newUsername.trim()) ? 0.5 : 1 }}>
              Save User
            </button>
          </form>
        </div>
      </div>

      {/* User detail drawer */}
      <div
        onClick={closeUserDrawer}
        style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.4)', backdropFilter: 'blur(4px)', zIndex: 9998,
          opacity: selectedUser ? 1 : 0, pointerEvents: selectedUser ? 'auto' : 'none',
          transition: 'opacity 0.3s ease',
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute', top: 0, right: 0, width: isMobile ? '100%' : '440px', height: '100%',
            backgroundColor: '#ffffff', boxShadow: '-8px 0 32px rgba(15, 23, 42, 0.15)',
            display: 'flex', flexDirection: 'column',
            transform: selectedUser ? 'translateX(0)' : 'translateX(100%)',
            transition: 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
            padding: '40px 32px', boxSizing: 'border-box', overflowY: 'auto',
          }}
        >
          {selectedUser && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
                <div>
                  <h3 style={{ margin: '0 0 8px 0', fontSize: '20px', fontWeight: '800', color: C.heading }}>
                    User Details
                  </h3>
                  <p style={{ margin: 0, fontSize: '13px', color: C.muted }}>View and manage profile information</p>
                </div>
                <button onClick={closeUserDrawer} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', padding: '8px', borderRadius: '50%', backgroundColor: C.bg }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '24px' }}>
                <div style={S.avatarWrap}>
                  <img src={selectedUser.avatar} alt={selectedUser.name} style={S.avatar} />
                </div>
                <strong style={{ ...S.userName, marginTop: '16px', textAlign: 'center' }}>{selectedUser.displayName || selectedUser.name}</strong>
                <span style={S.userEmail}>{selectedUser.email}</span>
                {selectedUser.uid != null && <span style={S.userMeta}>Employee ID: #{selectedUser.uid}</span>}
              </div>

              {drawerMode === 'view' ? (
                <>
                  <div style={styles.detailsGrid}>
                    <div style={styles.detailRow}>
                      <span style={styles.detailLabel}>Username</span>
                      <span style={styles.detailValue}>{selectedUser.name}</span>
                    </div>
                    <div style={styles.detailRow}>
                      <span style={styles.detailLabel}>Role</span>
                      <span style={S.roleBadge}>{selectedUser.role}</span>
                    </div>
                    <div style={styles.detailRow}>
                      <span style={styles.detailLabel}>Status</span>
                      <span style={{ ...styles.statusPill, ...(selectedUser.status === 'Active' ? styles.statusActive : styles.statusBlocked) }}>
                        {selectedUser.status}
                      </span>
                    </div>
                    {selectedUser.created && (
                      <div style={styles.detailRow}>
                        <span style={styles.detailLabel}>Joined</span>
                        <span style={styles.detailValue}>{new Date(selectedUser.created).toLocaleDateString()}</span>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: 'auto', paddingTop: '20px' }}>
                    <button
                      type="button"
                      onClick={() => handleToggleFollow(selectedUser.id, selectedUser.name)}
                      style={selectedUser.isFollowing ? S.btnFollowing : S.btnFollow}
                    >
                      {selectedUser.isFollowing ? <><UserCheck size={14} /> Following</> : '+ Follow'}
                    </button>
                    {isAdmin && (
                      <div style={{ display: 'flex', gap: '10px' }}>
                        <button
                          type="button"
                          onClick={() => { setEditPassword(''); setDrawerMode('edit'); }}
                          style={{ ...P.btnGhost, flex: 1, padding: '10px', borderRadius: '12px', fontSize: '13px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                        >
                          <Edit size={14} /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteUser(selectedUser.id, selectedUser.name)}
                          style={{ ...P.btnGhost, flex: 1, padding: '10px', borderRadius: '12px', fontSize: '13px', fontWeight: 700, color: C.danger, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <form onSubmit={handleSaveUserEdit} style={{ display: 'flex', flexDirection: 'column', gap: '20px', flex: 1 }}>
                  <div>
                    <label style={S.label}>Username</label>
                    <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} style={S.input} />
                  </div>
                  <div>
                    <label style={S.label}>Email</label>
                    <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} style={S.input} />
                  </div>
                  <div>
                    <label style={S.label}>Status</label>
                    <select value={editStatus ? 'active' : 'blocked'} onChange={(e) => setEditStatus(e.target.value === 'active')} style={S.input}>
                      <option value="active">Active</option>
                      <option value="blocked">Blocked</option>
                    </select>
                    <p style={{ margin: '8px 0 0', fontSize: '12px', color: C.muted }}>Blocked users cannot log in.</p>
                  </div>
                  <div>
                    <label style={S.label}>New Password</label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={showEditPassword ? 'text' : 'password'}
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        placeholder="Leave blank to keep current password"
                        style={{ ...S.input, paddingRight: '42px' }}
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        aria-label={showEditPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowEditPassword((v) => !v)}
                        style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'none', cursor: 'pointer', color: C.muted, display: 'flex', padding: 0 }}
                      >
                        {showEditPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                    <p style={{ margin: '8px 0 0', fontSize: '12px', color: C.muted }}>
                      Admin reset only — min 8 characters. User can sign in with this password immediately.
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '10px', marginTop: 'auto', paddingTop: '12px' }}>
                    <button type="button" onClick={() => setDrawerMode('view')} style={{ ...P.btnGhost, flex: 1, padding: '12px', borderRadius: '12px', fontWeight: 700 }}>
                      Cancel
                    </button>
                    <button type="submit" disabled={editSaving} style={{ ...S.submitBtn, flex: 1, opacity: editSaving ? 0.6 : 1 }}>
                      {editSaving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', paddingBottom: '40px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h1 style={{ fontSize: '28px', fontWeight: 800, color: C.heading, margin: '0 0 8px', letterSpacing: '-0.5px' }}>
              <Users size={24} style={{ verticalAlign: 'text-bottom', marginRight: '10px', color: C.primary }} />Users
            </h1>
            <p style={{ color: C.muted, fontSize: '15px', margin: 0, fontWeight: 500 }}>
              Discover and connect with professionals across the network.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', borderRadius: '12px', overflow: 'hidden', border: `1px solid ${C.border}` }}>
              <button type="button" onClick={() => setUsersViewMode('cards')} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', border: 'none', background: viewMode === 'cards' ? C.primary : '#fff', color: viewMode === 'cards' ? '#fff' : C.text, fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                <LayoutGrid size={14} /> Cards
              </button>
              <button type="button" onClick={() => setUsersViewMode('list')} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', border: 'none', background: viewMode === 'list' ? C.primary : '#fff', color: viewMode === 'list' ? '#fff' : C.text, fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                <List size={14} /> List
              </button>
            </div>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => { closeUserDrawer(); setShowHrmsModal(true); }}
                  style={{ ...P.btnGhost, padding: '10px 16px', borderRadius: '12px', fontSize: '13px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Building2 size={15} /> Import API
                </button>
                <button onClick={() => { closeUserDrawer(); setShowCreateForm(true); }} style={S.createBtn}>+ Create New User</button>
              </>
            )}
          </div>
        </div>

        {!loading && !loadError && users.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px', background: '#fff', borderRadius: '16px', border: `1px solid ${C.border}` }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: '1 1 220px', minWidth: '200px' }}>
                <Search size={16} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: C.muted }} />
                <input
                  type="text"
                  placeholder="Search by name, email, or ID…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{ ...S.input, paddingLeft: '40px', margin: 0 }}
                />
                {searchQuery && (
                  <button type="button" onClick={() => setSearchQuery('')} style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: C.muted, padding: '4px' }}>
                    <X size={14} />
                  </button>
                )}
              </div>
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} style={{ ...S.input, width: 'auto', minWidth: '140px', flex: '0 0 auto' }}>
                <option value="all">All roles</option>
                <option value="Administrator">Administrator</option>
                <option value="Employee">Employee</option>
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ ...S.input, width: 'auto', minWidth: '130px', flex: '0 0 auto' }}>
                <option value="all">All status</option>
                <option value="Active">Active</option>
                <option value="Blocked">Blocked</option>
              </select>
              <select value={followFilter} onChange={(e) => setFollowFilter(e.target.value)} style={{ ...S.input, width: 'auto', minWidth: '150px', flex: '0 0 auto' }}>
                <option value="all">All users</option>
                <option value="following">Following</option>
                <option value="not_following">Not following</option>
              </select>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{ ...S.input, width: 'auto', minWidth: '130px', flex: '0 0 auto' }}>
                <option value="name">Name A–Z</option>
                <option value="uid">UID</option>
                <option value="created">Newest</option>
              </select>
            </div>
            <div style={{ fontSize: '13px', color: C.muted, fontWeight: 600 }}>
              Showing {filteredUsers.length} of {users.length} users
            </div>
          </div>
        )}

        {isAdmin && selectedIds.size > 0 && (
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '12px 16px', backgroundColor: C.primarySoft, borderRadius: '12px', border: `1px solid ${C.border}` }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: C.primary }}>{selectedIds.size} selected</span>
            <button type="button" onClick={() => handleBulkAction('activate')} style={{ ...P.btnGhost, padding: '8px 14px', fontSize: '12px' }}>Activate</button>
            <button type="button" onClick={() => handleBulkAction('block')} style={{ ...P.btnGhost, padding: '8px 14px', fontSize: '12px' }}>Block</button>
            <button type="button" onClick={() => handleBulkAction('delete')} style={{ ...P.btnGhost, padding: '8px 14px', fontSize: '12px', color: C.danger }}>Delete</button>
          </div>
        )}

        <main style={S.main}>
          {loading && (
            <div style={{ padding: '48px', textAlign: 'center', color: C.muted, fontWeight: 600 }}>
              Loading users from the database...
            </div>
          )}

          {!loading && loadError && (
            <div style={{ padding: '24px', borderRadius: '16px', backgroundColor: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', fontWeight: 600 }}>
              {loadError}
            </div>
          )}

          {!loading && !loadError && users.length === 0 && (
            <div style={{ padding: '48px', textAlign: 'center', color: C.muted, fontWeight: 600 }}>
              No users found in the database yet.
            </div>
          )}

          {!loading && !loadError && users.length > 0 && filteredUsers.length === 0 && (
            <div style={{ padding: '48px', textAlign: 'center', color: C.muted, fontWeight: 600 }}>
              No users match your search or filters.
            </div>
          )}

          {!loading && !loadError && filteredUsers.length > 0 && viewMode === 'list' && (
            <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: '16px', background: '#fff' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: `1px solid ${C.border}`, background: C.bg }}>
                    {isAdmin && (
                      <th style={{ padding: '12px 16px', width: 40 }}>
                        <input type="checkbox" checked={filteredUsers.length > 0 && filteredUsers.every((u) => selectedIds.has(u.id))} onChange={toggleSelectAll} />
                      </th>
                    )}
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 800, color: C.muted }}>User</th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 800, color: C.muted }}>Email</th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 800, color: C.muted }}>Role</th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 800, color: C.muted }}>Status</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right', fontSize: '12px', fontWeight: 800, color: C.muted }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((usr) => (
                    <tr
                      key={usr.id}
                      style={{ borderBottom: `1px solid ${C.border}`, cursor: 'pointer' }}
                      onClick={() => openUserDrawer(usr)}
                    >
                      {isAdmin && (
                        <td style={{ padding: '12px 16px' }} onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={selectedIds.has(usr.id)} onChange={() => toggleSelect(usr.id)} />
                        </td>
                      )}
                      <td style={{ padding: '12px 16px', fontWeight: 700 }}>{usr.displayName || usr.name}</td>
                      <td style={{ padding: '12px 16px', color: C.muted, fontSize: '13px' }}>{usr.email}</td>
                      <td style={{ padding: '12px 16px' }}><span style={S.roleBadge}>{usr.role}</span></td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ ...styles.statusPill, ...(usr.status === 'Active' ? styles.statusActive : styles.statusBlocked) }}>{usr.status}</span>
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => handleToggleFollow(usr.id, usr.name)} style={usr.isFollowing ? S.btnFollowing : S.btnFollow}>
                          {usr.isFollowing ? 'Following' : '+ Follow'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && !loadError && filteredUsers.length > 0 && viewMode === 'cards' && (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(280px, 1fr))', gap: '24px' }}>
              {filteredUsers.map((usr) => (
                <div
                  key={usr.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openUserDrawer(usr)}
                  onKeyDown={(e) => { if (e.key === 'Enter') openUserDrawer(usr); }}
                  style={{ ...S.userCard, cursor: 'pointer' }}
                >
                  <div style={S.cardHeader}>
                    <div style={S.avatarWrap}>
                      <img src={usr.avatar} alt={usr.name} style={S.avatar} />
                    </div>
                    <div style={{ textAlign: 'center', marginTop: '16px' }}>
                      <strong style={S.userName}>{usr.displayName || usr.name}</strong>
                      <span style={S.userEmail}>{usr.email}</span>
                      {usr.uid != null && <span style={S.userMeta}>Employee ID: #{usr.uid}</span>}
                    </div>
                  </div>
                  <div style={styles.detailsGrid}>
                    <div style={styles.detailRow}>
                      <span style={styles.detailLabel}>Role</span>
                      <span style={S.roleBadge}>{usr.role}</span>
                    </div>
                    <div style={styles.detailRow}>
                      <span style={styles.detailLabel}>Status</span>
                      <span style={{ ...styles.statusPill, ...(usr.status === 'Active' ? styles.statusActive : styles.statusBlocked) }}>
                        {usr.status}
                      </span>
                    </div>
                  </div>
                  <div style={{ ...S.cardActions, borderTop: 'none', paddingTop: '8px' }} onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => handleToggleFollow(usr.id, usr.name)} style={usr.isFollowing ? S.btnFollowing : S.btnFollow}>
                      {usr.isFollowing ? <><UserCheck size={14} /> Following</> : '+ Follow'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>

      {pendingDelete && (
        <div onClick={cancelDeleteUser} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.4)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '420px', backgroundColor: '#ffffff', borderRadius: '20px', padding: '28px 24px', boxShadow: STheme.cardHover, textAlign: 'center' }}>
            <div style={{ fontSize: '20px', fontWeight: '800', color: C.heading, marginBottom: '10px' }}>Delete User</div>
            <p style={{ margin: '0 0 24px', fontSize: '14px', color: C.muted, lineHeight: 1.6 }}>
              Are you sure you want to permanently delete <strong style={{ color: C.text }}>&quot;{pendingDelete.name}&quot;</strong>? This cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <button onClick={cancelDeleteUser} style={{ ...P.btnGhost, padding: '10px 20px', borderRadius: '12px', fontSize: '14px', fontWeight: 700, border: `1px solid ${C.border}`, cursor: 'pointer' }}>Cancel</button>
              <button onClick={confirmDeleteUser} style={{ ...P.btn, padding: '10px 20px', borderRadius: '12px', fontSize: '14px', fontWeight: 700, backgroundColor: C.danger, color: '#ffffff', cursor: 'pointer' }}>Delete</button>
            </div>
          </div>
        </div>
      )}
      <HrmsImportModal
        open={showHrmsModal}
        onClose={() => setShowHrmsModal(false)}
        existingUsers={users}
        onImported={() => loadApiUsers()}
      />
    </AppShell>
  );
}

const S = {
  main: { width: '100%' },
  createBtn: { ...P.btn, padding: '10px 20px', fontSize: '14px', borderRadius: '12px' },
  label: { display: 'block', fontSize: '13px', fontWeight: '700', color: C.text, marginBottom: '8px' },
  input: { width: '100%', backgroundColor: C.bg, border: `1px solid ${C.border}`, borderRadius: '12px', padding: '12px 16px', fontSize: '14px', color: C.text, outline: 'none', boxSizing: 'border-box' },
  submitBtn: { ...P.btnBlue, padding: '12px 28px', borderRadius: '12px', fontSize: '14px', width: '100%' },
  userCard: { backgroundColor: C.card, border: `1px solid ${C.borderLight}`, borderRadius: '12px', padding: '24px', boxShadow: STheme.card, transition: 'transform 0.2s ease, box-shadow 0.2s ease', display: 'flex', flexDirection: 'column' },
  cardHeader: { display: 'flex', flexDirection: 'column', alignItems: 'center' },
  avatarWrap: { width: '80px', height: '80px', borderRadius: '50%', padding: '3px', background: G.brand, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  avatar: { width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', border: `3px solid ${C.card}` },
  userName: { fontSize: '18px', fontWeight: '800', color: C.heading, display: 'block', marginBottom: '4px' },
  userEmail: { fontSize: '13px', color: C.muted },
  roleBadge: { fontSize: '12px', fontWeight: '700', color: C.primary, backgroundColor: C.primarySoft, padding: '6px 14px', borderRadius: '20px', display: 'inline-block' },
  cardActions: { display: 'flex', justifyContent: 'center', gap: '8px', marginTop: 'auto', paddingTop: '16px', borderTop: `1px solid ${C.borderLight}` },
  btnFollow: { ...P.btnBlue, padding: '8px 24px', borderRadius: '20px', fontSize: '13px', flex: 1, display: 'flex', justifyContent: 'center', gap: '6px', alignItems: 'center' },
  btnFollowing: { ...P.btnGhost, padding: '8px 24px', borderRadius: '20px', fontSize: '13px', flex: 1, display: 'flex', justifyContent: 'center', gap: '6px', alignItems: 'center', border: `1px solid ${C.border}` },
  userMeta: { fontSize: '12px', color: C.faint, display: 'block', marginTop: '2px', fontVariantNumeric: 'tabular-nums' },
};

const styles = {
  detailsGrid: {
    display: 'flex', flexDirection: 'column', gap: '10px', margin: '16px 0', padding: '14px',
    backgroundColor: C.bg, borderRadius: '14px', border: `1px solid ${C.borderLight}`,
  },
  detailRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' },
  detailLabel: { fontSize: '12px', fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: '0.03em' },
  detailValue: { fontSize: '13px', fontWeight: '600', color: C.text, textAlign: 'right', wordBreak: 'break-all' },
  statusPill: { fontSize: '11px', fontWeight: '700', padding: '3px 10px', borderRadius: '20px' },
  statusActive: { color: '#065f46', backgroundColor: '#d1fae5' },
  statusBlocked: { color: '#991b1b', backgroundColor: '#fee2e2' },
};
