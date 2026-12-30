'use client';

import React, { useState, useEffect } from 'react';
import AppShell from '../../components/Appshell';
import { Trophy, Award, Zap, Search, CalendarDays, Heart, Rocket, X, ImagePlus, Pencil, Trash2 } from 'lucide-react';
import useResponsive from '../../lib/useResponsive';
import { C, G, P, S } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import { toast, apiErrorMessage } from '../../lib/toast';
import { fetchCurrentSessionUser } from '../../lib/session';
import { isAdminPortalRole } from '../../lib/authRole';
import { notifyMentionedUsers, renderMentionText } from '../../lib/mentions';
import MentionInput from '../../components/MentionInput';
import PageLoader, { Spinner } from '../../components/PageLoader';

export default function RecognitionPage() {
  const { isMobile } = useResponsive();
  const [recognitions, setRecognitions] = useState([]);
  const [expertiseTags, setExpertiseTags] = useState([]);
  const [users, setUsers] = useState([]);
  const [badges, setBadges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createSaving, setCreateSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [likingIds, setLikingIds] = useState({});

const [showCreateModal, setShowCreateModal] = useState(false);
  // Form State

  const [recipient, setRecipient] = useState('');
  const [badgeType, setBadgeType] = useState('Star Contributor');
  const [message, setMessage] = useState('');
  const [imagePreview, setImagePreview] = useState(''); // base64 preview, also what we send
  const [imageFileName, setImageFileName] = useState('');

  const [errors, setErrors] = useState({});

  // Edit state
  const [editingRecId, setEditingRecId] = useState(null);
  const [editRecipient, setEditRecipient] = useState('');
  const [editBadge, setEditBadge] = useState('Star Contributor');
  const [editMessage, setEditMessage] = useState('');
  const [editImagePreview, setEditImagePreview] = useState('');
  const [editImageFileName, setEditImageFileName] = useState('');
  const [editErrors, setEditErrors] = useState({});
  const [editSaving, setEditSaving] = useState(false);

  const [currentUser, setCurrentUser] = useState({ uid: null, username: '', name: '', role: 'Employee' });

  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        if (me?.authenticated) {
          setCurrentUser({
            uid: me.uid ?? null,
            username: me.username || me.name || '',
            name: me.name || '',
            role: me.role || 'Employee',
          });
        }
      })
      .catch(() => {});
  }, []);

  const MENTIONS_API = `${getApiUrl()}/jsonapi/mentions/mentions`;
  const EXPERTISE_API = `${getApiUrl()}/jsonapi/taxonomy_term/expertise`;
  const RECOGNITION_API = `${getApiUrl()}/recognition_proxy.php`;

  const showToast = (msg, type = 'info') => {
    if (type === 'error') toast.error(msg);
    else if (type === 'success') toast.success(msg);
    else toast.info(msg);
  };

  const fetchData = async () => {
    setLoading(true);

    // Fetch Users for Dropdown
    try {
      let res = await fetch(`${getApiUrl()}/users_proxy.php`, { credentials: 'include', cache: 'no-store' }).catch(() => null);
      if (!res?.ok) {
        res = await fetch(`${getApiUrl()}/jsonapi/user/user?page[limit]=500`, { credentials: 'include' });
      }
      if (res.ok) {
        const json = await res.json();
        if (json.data && Array.isArray(json.data)) {
          const names = json.data
            .map((u) => {
              const attrs = u.attributes || u || {};
              const active = attrs.status !== false && attrs.status !== 0 && attrs.status !== '0';
              if (!active) return '';
              return String(attrs.display_name || attrs.name || attrs.username || '').trim();
            })
            .filter((n) => n && n.toLowerCase() !== 'anonymous');
          if (names.length > 0) setUsers(Array.from(new Set(names)).sort((a, b) => a.localeCompare(b)));
        }
      }
    } catch (e) {
      console.error('Failed to load users:', e);
    }

    // Fetch Expertise Tags
    try {
      const res = await fetch(EXPERTISE_API, { credentials: 'include' });
      if (res.ok) {
        const json = await res.json();
        if (json.data && Array.isArray(json.data)) {
          setExpertiseTags(json.data.map((item) => item.attributes?.name || 'Expertise Tag'));
        }
      }
    } catch (e) {
      console.error('Failed to load expertise tags:', e);
    }

    // Fetch Badge Categories
    try {
      const res = await fetch(`${getApiUrl()}/jsonapi/taxonomy_term/tags`, { credentials: 'include' });
      if (res.ok) {
        const json = await res.json();
        if (json.data && Array.isArray(json.data)) {
          const dbBadges = json.data.map((item) => item.attributes?.name).filter(Boolean);
          if (dbBadges.length > 0) setBadges(dbBadges);
        }
      }
    } catch (e) {
      console.error('Failed to load badges:', e);
    }

    // Fetch Recognitions from the Drupal proxy — API only, no localStorage fallback.
    try {
      const res = await fetch(RECOGNITION_API, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }
      const json = await res.json();
      const list = Array.isArray(json) ? json : json.data || [];
      setRecognitions(Array.isArray(list) ? list : []);
    } catch (e) {
      console.error('Failed to load recognitions:', e);
      toast.error('Could not load recognitions');
      setRecognitions([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // No localStorage. React state only — the backend/database is the source of truth.
  const saveRecognitionsState = (updatedList) => {
    setRecognitions(updatedList);
  };

  const readImageFile = (file, onLoaded) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      onLoaded(uploadEvent.target.result);
      showToast(`✓ Image "${file.name}" selected — will upload on save`);
    };
    reader.readAsDataURL(file);
  };

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFileName(file.name);
    readImageFile(file, (result) => setImagePreview(result));
  };

  const clearImage = () => {
    setImagePreview('');
    setImageFileName('');
  };

  const validateRecognitionFields = ({ recRecipient, recBadge, recMessage, recFileName, recPreview }) => {
    const nextErrors = {};
    if (!String(recRecipient || '').trim()) nextErrors.recipient = 'Please select a team member to recognize.';
    if (!String(recBadge || '').trim()) nextErrors.badgeType = 'Please choose a badge category.';
    const trimmedMsg = String(recMessage || '').trim();
    if (!trimmedMsg) nextErrors.message = 'Please enter a recognition message.';
    else if (trimmedMsg.length < 5) nextErrors.message = 'Recognition message must be at least 5 characters.';
    else if (trimmedMsg.length > 500) nextErrors.message = 'Recognition message must be 500 characters or fewer.';
    if (recFileName && !recPreview) nextErrors.image = 'Please wait for the photo to finish loading before saving.';
    return nextErrors;
  };

  const validateForm = () => {
    const nextErrors = validateRecognitionFields({
      recRecipient: recipient,
      recBadge: badgeType,
      recMessage: message,
      recFileName: imageFileName,
      recPreview: imagePreview,
    });
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const clearError = (field) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSendRecognition = async (e) => {
    e.preventDefault();
    if (!validateForm()) {
      toast.error('Please fix the highlighted fields to award the badge.');
      return;
    }

    const createdRec = {
      id: 'rec-' + Date.now(),
      senderUid: currentUser.uid ?? null,
      senderUsername: currentUser.username || currentUser.name,
      sender: currentUser.name,
      recipient: recipient.trim(),
      badge: badgeType,
      message: message.trim(),
      date: new Date().toLocaleDateString(),
     likes: 0,
liked_by: [],
      // Sent as base64 so the PHP proxy can decode + store it without needing
      // multipart/form-data parsing. The proxy's backend needs to:
      //   1. Decode this base64 string
      //   2. Save it as a file (e.g. to Drupal's file system / public://)
      //   3. Store the resulting file URL/path in the database record
      // If recognition_proxy.php doesn't yet support an `image` field, this
      // will just be ignored by the backend until that's added server-side.
      image: imagePreview || '',
      imageFileName: imageFileName || '',
    };

    if (createSaving) return;
    setCreateSaving(true);
    try {
      const res = await fetch(RECOGNITION_API, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(createdRec),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(apiErrorMessage(json, `Server returned ${res.status}`));
      }
      const saved = json?.data || createdRec;
      saveRecognitionsState([saved, ...recognitions]);
      toast.success('Recognition saved');
      notifyMentionedUsers({
        text: message.trim(),
        actorName: currentUser.name,
        actorUid: currentUser.uid,
        contextLabel: 'a recognition badge',
      });
    } catch (err) {
      console.error('Send recognition error:', err);
      toast.error(err.message || 'Could not save recognition');
      return;
    } finally {
      setCreateSaving(false);
    }

    setRecipient('');
    setMessage('');
    clearImage();
    setErrors({});
    setShowCreateModal(false);
  };

  const getUserLikeTokens = (user) => {
    const tokens = [];
    if (user?.uid != null && user.uid !== '') {
      tokens.push(`uid:${user.uid}`);
      tokens.push(String(user.uid));
    }
    if (user?.username) tokens.push(String(user.username).trim().toLowerCase());
    if (user?.name) tokens.push(String(user.name).trim().toLowerCase());
    return tokens.filter(Boolean);
  };

  const hasUserAppreciated = (rec) => {
    if (!rec) return false;
    const myTokens = getUserLikeTokens(currentUser);
    const likedBy = Array.isArray(rec.liked_by) ? rec.liked_by.map((v) => String(v).trim().toLowerCase()) : [];
    if (myTokens.length > 0 && likedBy.some((entry) => myTokens.includes(entry))) {
      return true;
    }
    return Boolean(rec.appreciated_by_me);
  };

  const handleLikeRecognition = async (recId) => {
    if (likingIds[recId]) return;

    const current = recognitions.find((item) => item.id === recId);
    if (!current) {
      toast.error('Recognition not found');
      return;
    }

    const myTokens = getUserLikeTokens(currentUser);
    if (myTokens.length === 0) {
      toast.error('Please sign in to appreciate recognitions');
      return;
    }

    const currentlyLiked = hasUserAppreciated(current);
    const existingLikedBy = Array.isArray(current.liked_by)
      ? current.liked_by.map((v) => String(v).trim().toLowerCase()).filter(Boolean)
      : [];
    const cleanedLikedBy = existingLikedBy.filter((entry) => !myTokens.includes(entry));
    const canonicalToken = currentUser.uid != null ? `uid:${currentUser.uid}` : myTokens[0];
    const nextLikedBy = currentlyLiked ? cleanedLikedBy : [...cleanedLikedBy, canonicalToken];
    const currentLikes = Math.max(0, Number(current.likes) || 0);
    const nextLikes = currentlyLiked
      ? Math.max(nextLikedBy.length, currentLikes - 1)
      : Math.max(nextLikedBy.length, currentLikes + 1);

    const optimisticRec = {
      ...current,
      likes: nextLikes,
      liked_by: nextLikedBy,
      appreciated_by_me: !currentlyLiked,
    };

    setLikingIds((prev) => ({ ...prev, [recId]: true }));
    setRecognitions((prev) => prev.map((item) => (item.id === recId ? optimisticRec : item)));

    try {
      const res = await fetch(
        `${RECOGNITION_API}?id=${encodeURIComponent(recId)}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            id: recId,
            action: 'toggle_appreciate',
            liked_by: nextLikedBy,
            likes: nextLikes,
          }),
        }
      );

      if (!res.ok) {
        const errorText = await res.text();
        console.error('PATCH ERROR:', res.status, errorText);
        throw new Error(`Appreciate failed: ${res.status} ${errorText}`);
      }

      const json = await res.json().catch(() => null);
      if (json?.data) {
        setRecognitions((prev) => prev.map((item) => (item.id === recId ? json.data : item)));
      }
      toast.success(currentlyLiked ? 'Removed appreciation' : 'Appreciated!');
    } catch (err) {
      setRecognitions((prev) => prev.map((item) => (item.id === recId ? current : item)));
      console.error('Like recognition error:', err);
      toast.error(err.message || 'Could not save appreciation');
    } finally {
      setLikingIds((prev) => {
        const next = { ...prev };
        delete next[recId];
        return next;
      });
    }
  };
  const canManageRecognition = (rec) => {
    if (!rec) return false;
    if (isAdminPortalRole(currentUser.role, currentUser.name)) return true;
    const myUid = currentUser.uid != null ? String(currentUser.uid) : '';
    const myName = String(currentUser.name || '').trim().toLowerCase();
    const myUsername = String(currentUser.username || '').trim().toLowerCase();
    const sUid = rec.senderUid != null ? String(rec.senderUid) : '';
    const sName = String(rec.sender || '').trim().toLowerCase();
    const sUsername = String(rec.senderUsername || '').trim().toLowerCase();
    if (myUid && sUid && myUid === sUid) return true;
    if (sName && ((myName && sName === myName) || (myUsername && sName === myUsername))) return true;
    if (sUsername && ((myName && sUsername === myName) || (myUsername && sUsername === myUsername))) return true;
    return false;
  };

  const startEditRecognition = (rec) => {
    setEditingRecId(rec.id);
    setEditRecipient(rec.recipient || '');
    setEditBadge(rec.badge || 'Star Contributor');
    setEditMessage(rec.message || '');
    setEditImagePreview(rec.image || '');
    setEditImageFileName(rec.imageFileName || '');
    setEditErrors({});
  };

  const cancelEditRecognition = () => {
    if (editSaving) return;
    setEditingRecId(null);
    setEditRecipient('');
    setEditBadge('Star Contributor');
    setEditMessage('');
    setEditImagePreview('');
    setEditImageFileName('');
    setEditErrors({});
  };

  const handleSaveEditRecognition = async (e, rec) => {
    e.preventDefault();
    if (editSaving) return;

    const nextErrors = validateRecognitionFields({
      recRecipient: editRecipient,
      recBadge: editBadge,
      recMessage: editMessage,
      recFileName: editImageFileName,
      recPreview: editImagePreview,
    });
    setEditErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast.error('Please fix the highlighted fields before saving.');
      return;
    }

    const updatedRec = {
      ...rec,
      recipient: editRecipient.trim(),
      badge: editBadge,
      message: editMessage.trim(),
      image: editImagePreview || '',
      imageFileName: editImagePreview ? (editImageFileName || rec.imageFileName || '') : '',
    };

    setEditSaving(true);
    try {
      const res = await fetch(`${RECOGNITION_API}?id=${encodeURIComponent(rec.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(updatedRec),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(apiErrorMessage(json, `Update failed (${res.status})`));
      }
      const saved = json?.data || updatedRec;
      setRecognitions((prev) => prev.map((item) => (item.id === rec.id ? saved : item)));
      setEditingRecId(null);
      setEditErrors({});
      toast.success('Recognition updated');
    } catch (err) {
      console.error('Update recognition error:', err);
      toast.error(err.message || 'Could not update recognition');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteRecognition = async (rec) => {
    if (!window.confirm(`Delete recognition for ${rec.recipient || 'this colleague'}?`)) return;
    try {
      const res = await fetch(`${RECOGNITION_API}?id=${encodeURIComponent(rec.id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(apiErrorMessage(json, `Delete failed (${res.status})`));
      }
      setRecognitions((prev) => prev.filter((item) => item.id !== rec.id));
      if (editingRecId === rec.id) setEditingRecId(null);
      toast.success('Recognition deleted');
    } catch (err) {
      console.error('Delete recognition error:', err);
      toast.error(err.message || 'Could not delete recognition');
    }
  };

  const filteredRecognitions = recognitions.filter(
    (item) =>
      String(item.recipient || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(item.sender || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(item.message || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <AppShell>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

        {/* Hero Header Banner */}
        <div style={{ background: G.hero, borderRadius: '16px', padding: '24px 28px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', flexWrap: 'wrap', boxShadow: S.card }}>
          <div>
            <h1 style={{ fontSize: '22px', fontWeight: 800, color: '#fff', margin: '0 0 6px 0' }}><Trophy size={20} style={{ verticalAlign: 'middle', marginRight: '8px' }} />Peer & Social Recognition Center</h1>
            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.85)', margin: 0 }}>
              Celebrate teammates and award peer recognition badges.
            </p>
          </div>
          <button
            onClick={() => setShowCreateModal(!showCreateModal)}
            style={{ ...P.btn, borderRadius: '20px', padding: '10px 22px', fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            {showCreateModal ? <><X size={14} /> Close Form</> : <><Award size={16} /> Give Recognition</>}
          </button>
        </div>

        {/* Expertise tags (from taxonomy API) */}
        {expertiseTags.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {expertiseTags.map((tag) => (
              <span key={tag} style={{ backgroundColor: C.primarySoft, color: C.primary, border: `1px solid ${C.border}`, padding: '5px 14px', borderRadius: '20px', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px' }}><Zap size={12} />{tag}</span>
            ))}
          </div>
        )}

        {/* Search toolbar (filters the stream below) */}
        <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <Search size={16} style={{ opacity: 0.5, flexShrink: 0 }} />
          <input
            type="text"
            placeholder="Search recognition & awards..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, backgroundColor: 'transparent', border: 'none', outline: 'none', fontSize: '13px', color: C.heading }}
          />
          <span style={{ fontSize: '12px', color: C.muted, fontWeight: 700, whiteSpace: 'nowrap' }}>
            {loading ? 'Loading…' : `${filteredRecognitions.length} award${filteredRecognitions.length === 1 ? '' : 's'}`}
          </span>
        </div>

        {/* Send Recognition Form Drawer */}
        {showCreateModal && (
          <form onSubmit={handleSendRecognition} style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '20px', boxShadow: S.card }}>
            <h2 style={{ fontSize: '18px', fontWeight: 800, marginBottom: '16px', color: C.heading }}><Award size={16} style={{ verticalAlign: 'middle', marginRight: '6px' }} />Award Peer Recognition Badge</h2>

            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '14px', marginBottom: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '6px' }}>Team Member Name</label>
                <select value={recipient} onChange={(e) => { setRecipient(e.target.value); clearError('recipient'); }}
                  style={{ width: '100%', backgroundColor: '#fff', border: `1px solid ${errors.recipient ? '#dc2626' : C.faint}`, borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }} required>
                  <option value="" disabled>Select an employee...</option>
                  {users.map((u, i) => (
                    <option key={i} value={u}>{u}</option>
                  ))}
                </select>
                {errors.recipient && <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600, marginTop: '4px' }}>{errors.recipient}</span>}
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '6px' }}>Badge Category</label>
                <select value={badgeType} onChange={(e) => { setBadgeType(e.target.value); clearError('badgeType'); }}
                  style={{ width: '100%', backgroundColor: '#fff', border: `1px solid ${errors.badgeType ? '#dc2626' : C.faint}`, borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }}>
                  {(badges.length > 0 ? badges : [
                    'Star Contributor',
                    'Innovator of the Month',
                    'Team Leadership',
                    'Problem Solver',
                    'Great Collaborator'
                  ]).map((b, i) => (
                    <option key={i} value={b}>{b}</option>
                  ))}
                </select>
                {errors.badgeType && <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600, marginTop: '4px' }}>{errors.badgeType}</span>}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '6px' }}>Recognition Message</label>
              <MentionInput multiline placeholder="Describe why you are recognizing this team member... (@ to mention)" value={message} onChange={(e) => { setMessage(e.target.value); clearError('message'); }} rows={3}
                style={{ width: '100%', backgroundColor: '#fff', border: `1px solid ${errors.message ? '#dc2626' : C.faint}`, borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' }} required />
              {errors.message && <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600, marginTop: '4px' }}>{errors.message}</span>}
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '6px' }}>
                <ImagePlus size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} /> Attach a Photo (optional)
              </label>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', backgroundColor: '#faf8ff', padding: '12px', borderRadius: '12px', border: `1px dashed ${C.faint}` }}>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => { handleImageUpload(e); clearError('image'); }}
                  style={{ fontSize: '13px', color: '#0f172a' }}
                />
                {imagePreview && (
                  <>
                    <img src={imagePreview} alt="Preview" style={{ width: '48px', height: '48px', borderRadius: '8px', objectFit: 'cover', border: `1px solid ${C.faint}` }} />
                    <button
                      type="button"
                      onClick={() => { clearImage(); clearError('image'); }}
                      style={{ backgroundColor: '#fee2e2', border: 'none', borderRadius: '10px', padding: '4px 10px', fontSize: '11px', fontWeight: 700, color: '#dc2626', cursor: 'pointer' }}
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
              {errors.image && <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600, marginTop: '4px' }}>{errors.image}</span>}
            </div>

            <button type="submit" disabled={createSaving} style={{ backgroundColor: '#059669', color: '#fff', border: 'none', borderRadius: '20px', padding: '10px 24px', fontWeight: 700, fontSize: '13px', cursor: createSaving ? 'wait' : 'pointer', opacity: createSaving ? 0.7 : 1, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              {createSaving ? <Spinner size={14} /> : <Rocket size={14} />}
              {createSaving ? 'Awarding…' : 'Award Badge via JSON:API'}
            </button>
          </form>
        )}

        {/* Recognition Stream */}
        {loading ? (
          <PageLoader label="Loading recognitions…" rows={3} variant="cards" />
        ) : filteredRecognitions.length === 0 ? (
          <div style={{ backgroundColor: '#fff', border: `1px dashed ${C.border}`, borderRadius: '16px', padding: '50px 20px', textAlign: 'center' }}>
            <div style={{ marginBottom: '12px' }}><Trophy size={40} color={C.faint} /></div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: C.heading, marginBottom: '6px' }}>No Peer Recognition Badges Awarded Yet</h3>
            <p style={{ fontSize: '14px', color: C.muted, margin: 0 }}>Click "Give Recognition" above to award kudos to a team member.</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {filteredRecognitions.map((rec) => (
              <div
                key={rec.id}
                style={{
                  backgroundColor: '#fff',
                  border: `1px solid ${C.border}`,
                  borderRadius: '16px',
                  boxShadow: S.card,
                  display: 'flex',
                  flexDirection: isMobile ? 'column' : 'row',
                  overflow: 'hidden',
                }}
              >
                {/* Left: Content */}
                <div style={{ padding: '20px', flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: G.brand, color: '#fff', fontWeight: 800, fontSize: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {rec.recipient.substring(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '14px', color: C.heading }}>{rec.recipient}</div>
                        <span style={{ fontSize: '11px', color: C.muted }}>Recognized by {rec.sender}</span>
                      </div>
                    </div>
                    <span style={{ backgroundColor: C.primarySoft, color: C.primary, border: `1px solid ${C.border}`, fontSize: '12px', fontWeight: 800, padding: '4px 12px', borderRadius: '20px' }}>{rec.badge}</span>
                  </div>

                  {editingRecId === rec.id ? (
                    <form onSubmit={(e) => handleSaveEditRecognition(e, rec)} style={{ display: 'flex', flexDirection: 'column', gap: '12px', backgroundColor: '#faf8ff', padding: '14px', borderRadius: '12px', border: `1px solid ${C.border}` }}>
                      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '12px' }}>
                        <div>
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '5px' }}>Team Member Name</label>
                          <select
                            value={editRecipient}
                            onChange={(e) => { setEditRecipient(e.target.value); setEditErrors((prev) => ({ ...prev, recipient: undefined })); }}
                            disabled={editSaving}
                            style={{ width: '100%', backgroundColor: '#fff', border: `1px solid ${editErrors.recipient ? '#dc2626' : C.faint}`, borderRadius: '10px', padding: '9px 12px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }}
                          >
                            {editRecipient && !users.includes(editRecipient) && (
                              <option value={editRecipient}>{editRecipient}</option>
                            )}
                            {users.map((u, i) => (
                              <option key={i} value={u}>{u}</option>
                            ))}
                          </select>
                          {editErrors.recipient && <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600, marginTop: '4px' }}>{editErrors.recipient}</span>}
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '5px' }}>Badge Category</label>
                          <select
                            value={editBadge}
                            onChange={(e) => { setEditBadge(e.target.value); setEditErrors((prev) => ({ ...prev, badgeType: undefined })); }}
                            disabled={editSaving}
                            style={{ width: '100%', backgroundColor: '#fff', border: `1px solid ${editErrors.badgeType ? '#dc2626' : C.faint}`, borderRadius: '10px', padding: '9px 12px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }}
                          >
                            {(badges.length > 0 ? badges : [
                              'Star Contributor',
                              'Innovator of the Month',
                              'Team Leadership',
                              'Problem Solver',
                              'Great Collaborator',
                            ]).map((b, i) => (
                              <option key={i} value={b}>{b}</option>
                            ))}
                          </select>
                          {editErrors.badgeType && <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600, marginTop: '4px' }}>{editErrors.badgeType}</span>}
                        </div>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '5px' }}>Recognition Message</label>
                        <MentionInput
                          multiline
                          rows={3}
                          value={editMessage}
                          onChange={(e) => { setEditMessage(e.target.value); setEditErrors((prev) => ({ ...prev, message: undefined })); }}
                          disabled={editSaving}
                          style={{ width: '100%', backgroundColor: '#fff', border: `1px solid ${editErrors.message ? '#dc2626' : C.faint}`, borderRadius: '10px', padding: '9px 12px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' }}
                        />
                        {editErrors.message && <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600, marginTop: '4px' }}>{editErrors.message}</span>}
                      </div>
                      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={editSaving}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            setEditImageFileName(file.name);
                            setEditErrors((prev) => ({ ...prev, image: undefined }));
                            readImageFile(file, (result) => setEditImagePreview(result));
                          }}
                          style={{ fontSize: '12px', color: C.heading }}
                        />
                        {editImagePreview && (
                          <>
                            <img src={editImagePreview} alt="Preview" style={{ width: '40px', height: '40px', borderRadius: '8px', objectFit: 'cover', border: `1px solid ${C.faint}` }} />
                            <button
                              type="button"
                              onClick={() => { setEditImagePreview(''); setEditImageFileName(''); }}
                              disabled={editSaving}
                              style={{ backgroundColor: '#fee2e2', border: 'none', borderRadius: '8px', padding: '4px 10px', fontSize: '11px', fontWeight: 700, color: '#dc2626', cursor: 'pointer' }}
                            >
                              Remove Photo
                            </button>
                          </>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="submit"
                          disabled={editSaving}
                          style={{ backgroundColor: C.primary, color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 16px', fontSize: '12px', fontWeight: 700, cursor: editSaving ? 'not-allowed' : 'pointer', opacity: editSaving ? 0.7 : 1 }}
                        >
                          {editSaving ? 'Saving...' : 'Save Changes'}
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditRecognition}
                          disabled={editSaving}
                          style={{ backgroundColor: '#fff', color: '#475569', border: `1px solid ${C.border}`, borderRadius: '10px', padding: '8px 16px', fontSize: '12px', fontWeight: 700, cursor: editSaving ? 'not-allowed' : 'pointer' }}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <p style={{ fontSize: '14px', color: C.text, lineHeight: 1.6, margin: 0, backgroundColor: '#faf8ff', padding: '14px', borderRadius: '12px', border: `1px solid ${C.borderLight}` }}>
                      &ldquo;{renderMentionText(rec.message)}&rdquo;
                    </p>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: C.muted, flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><CalendarDays size={14} />{rec.date}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      {(() => {
                        const isAppreciated = hasUserAppreciated(rec);
                        const isBusy = !!likingIds[rec.id];
                        return (
                          <button
                            type="button"
                            onClick={() => handleLikeRecognition(rec.id)}
                            disabled={isBusy}
                            style={{
                              backgroundColor: isAppreciated ? C.accent : C.accentSoft,
                              border: 'none',
                              borderRadius: '14px',
                              padding: '6px 14px',
                              fontSize: '12px',
                              fontWeight: 700,
                              color: isAppreciated ? '#fff' : C.accent,
                              cursor: isBusy ? 'wait' : 'pointer',
                              opacity: isBusy ? 0.7 : 1,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            <Heart size={14} fill={isAppreciated ? 'currentColor' : 'none'} />
                            {isAppreciated ? 'Appreciated' : 'Appreciate'} ({Number(rec.likes) || 0})
                          </button>
                        );
                      })()}
                      {canManageRecognition(rec) && (
                        <>
                          <button
                            type="button"
                            onClick={() => editingRecId === rec.id ? cancelEditRecognition() : startEditRecognition(rec)}
                            style={{ backgroundColor: '#f1f5f9', border: 'none', borderRadius: '14px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, color: '#334155', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                          >
                            <Pencil size={12} /> {editingRecId === rec.id ? 'Cancel' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecognition(rec)}
                            style={{ backgroundColor: '#fee2e2', border: 'none', borderRadius: '14px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, color: '#dc2626', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Compact image thumbnail (only if present) */}
                {rec.image && (
                  <div
                    style={{
                      width: isMobile ? '100%' : '160px',
                      height: isMobile ? '140px' : 'auto',
                      flexShrink: 0,
                      borderLeft: isMobile ? 'none' : `1px solid ${C.borderLight}`,
                      borderTop: isMobile ? `1px solid ${C.borderLight}` : 'none',
                      overflow: 'hidden',
                    }}
                  >
                    <img
                      src={rec.image}
                      alt="Recognition attachment"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}