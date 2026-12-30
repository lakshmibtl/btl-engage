'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import AppShell from '../../components/Appshell';
import { BarChart3, X, Plus, Pencil, Rocket, Lock, Check, Vote, Users, ShieldAlert, Trash2 } from 'lucide-react';
import { C, G, S } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import { toast } from '../../lib/toast';
import { fetchCurrentSessionUser } from '../../lib/session';
import { isAdminPortalRole } from '../../lib/authRole';
import { notifyFollowers } from '../../lib/notifications';
import { notifyMentionedUsers, renderMentionText } from '../../lib/mentions';
import MentionInput from '../../components/MentionInput';
import PageLoader, { Spinner } from '../../components/PageLoader';

const getApiBase = getApiUrl;
const POLL_ENDPOINT = '/jsonapi/node/page';
const POLLS_PAGE_SIZE = 25;

function normalizePoll(poll) {
  if (!poll || !poll.id || !poll.question || !Array.isArray(poll.options) || poll.options.length === 0) {
    return null;
  }
  return {
    ...poll,
    question: String(poll.question),
    options: poll.options.map((opt, index) => ({
      id: opt?.id || `opt-${poll.id}-${index}`,
      text: opt?.text || `Option ${index + 1}`,
      votes: Number(opt?.votes || 0),
    })),
    userVotes: poll.userVotes && typeof poll.userVotes === 'object' ? poll.userVotes : {},
    totalVotes: Number(poll.totalVotes || 0),
    status: poll.status || 'Active',
  };
}

// ---------- JSON:API HELPERS ----------
async function getCsrfToken() {
  try {
    const res = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
    return await res.text();
  } catch (e) { return ''; }
}

async function jsonApiFetch(endpoint, method = 'GET', body = null) {
  const headers = { 'Accept': 'application/vnd.api+json' };
  const options = { method, headers, credentials: 'include' };

  if (method !== 'GET') {
    headers['Content-Type'] = 'application/vnd.api+json';
    headers['X-CSRF-Token'] = await getCsrfToken();
    options.body = JSON.stringify(body);
  }

  const res = await fetch(`${getApiUrl()}${endpoint}`, options);
  if (!res.ok) {
    try {
      const errData = await res.json();
      console.error('Drupal API Error Details:', JSON.stringify(errData, null, 2));
    } catch (e) {}
    throw new Error(`API error: ${res.status}`);
  }
  return res.json().catch(() => ({}));
}

function recordActivityLog(message) {
  // Poll creation activity — no specific recipient
}

export default function PollsPage() {
  const [polls, setPolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createSaving, setCreateSaving] = useState(false);
  const [activeFilter, setActiveFilter] = useState('all');
  const [toastMsg, setToastMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // New Poll Form State
  const [newQuestion, setNewQuestion] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newOptions, setNewOptions] = useState(['', '']);   // ✅ OPTIONS ARE BACK
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [currentUser, setCurrentUser] = useState({
    uid: null,
    username: '',
    name: '',
    role: 'Employee',
    initials: '??',
    avatar: null
  });

  const [viewingPollVoters, setViewingPollVoters] = useState(null);
  const [allUsers, setAllUsers] = useState([]);
  const [newPollStatus, setNewPollStatus] = useState('Active');
  const [formErrors, setFormErrors] = useState({});
  const [visibleCount, setVisibleCount] = useState(POLLS_PAGE_SIZE);

  // Edit Poll State
  const [editingPollId, setEditingPollId] = useState(null);
  const [editQuestion, setEditQuestion] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editOptions, setEditOptions] = useState([]);
  const [editErrors, setEditErrors] = useState({});
  const [editSaving, setEditSaving] = useState(false);

  // ---------- LOAD POLLS + VOTE RESULTS FROM BACKEND ----------
  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        if (me?.authenticated && me.name) {
          setCurrentUser({
            uid: me.uid ?? null,
            username: me.username || me.name,
            name: me.name,
            role: me.role || 'Employee',
            initials: me.initials || me.name.substring(0, 2).toUpperCase(),
            avatar: me.avatar || null
          });
          fetch(`${getApiUrl()}/users_proxy.php`, {
            credentials: 'include',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          })
            .then(async (r) => {
              if (r.ok) return r.json();
              const fb = await fetch(`${getApiUrl()}/jsonapi/user/user?page[limit]=200`, {
                credentials: 'include',
                cache: 'no-store',
                headers: { Accept: 'application/vnd.api+json' }
              });
              return fb.ok ? fb.json() : { data: [] };
            })
            .then((json) => {
              const list = (json.data || [])
                .map((u) => {
                  const attrs = u.attributes || u || {};
                  const username = String(attrs.username || attrs.name || '').trim();
                  const displayName = String(attrs.display_name || attrs.name || username || '').trim();
                  const active = attrs.status !== false && attrs.status !== 0 && attrs.status !== '0';
                  return { name: displayName || username, username, active };
                })
                .filter((u) => u.active && u.name && u.name.toLowerCase() !== 'anonymous');
              setAllUsers(list);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});

    fetch(`${getApiUrl()}/polls_proxy.php`, { credentials: 'include' })
      .then(r => r.ok ? r.json() : [])
      .then(data => {
        const list = Array.isArray(data) ? data : [];
        setPolls(list.map(normalizePoll).filter(Boolean));
      })
      .catch(err => console.error('Error fetching polls:', err))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setVisibleCount(POLLS_PAGE_SIZE);
  }, [activeFilter, searchQuery]);

  const showToast = (msg) => {
    if (/fail|error/i.test(msg)) toast.error(msg);
    else toast.success(msg);
  };

  // ---------- VOTE (saves to backend /jsonapi/vote/vote) ----------
  const handleVote = async (pollId, optionId) => {
    const poll = polls.find(p => p.id === pollId);
    if (!poll) return;
    if (poll.status === 'Closed' || poll.status === 'Inactive') {
      showToast('This poll is closed and no longer accepts votes');
      return;
    }
    const previousVotedId = poll?.userVotes?.[currentUser.name] || null;
    const isToggleOff = previousVotedId === optionId;

    // Find the index of the selected option
    const optionIndex = poll ? poll.options.findIndex(opt => opt.id === optionId) : 0;

    // Update UI instantly
    const updatedPolls = polls.map(p => {
      if (p.id !== pollId) return p;
      const updatedOptions = p.options.map(opt => {
        if (opt.id === optionId) return { ...opt, votes: isToggleOff ? Math.max(0, opt.votes - 1) : opt.votes + 1 };
        if (previousVotedId && opt.id === previousVotedId && !isToggleOff) return { ...opt, votes: Math.max(0, opt.votes - 1) };
        return opt;
      });
      const userVotes = { ...(p.userVotes || {}) };
      if (isToggleOff) delete userVotes[currentUser.name];
      else userVotes[currentUser.name] = optionId;

      return {
        ...p,
        options: updatedOptions,
        userVotes,
        totalVotes: updatedOptions.reduce((s, o) => s + o.votes, 0)
      };
    });

    setPolls(updatedPolls);
    showToast(isToggleOff ? 'Removed vote' : 'Vote recorded successfully!');

    // Save vote in backend database using the proxy
    try {
      const updatedPoll = updatedPolls.find(p => p.id === pollId);
      const res = await fetch(`${getApiUrl()}/polls_proxy.php`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedPoll),
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Proxy PATCH failed');
    } catch (err) {
      console.error('Error saving vote:', err);
      showToast('Failed to save vote to backend');
    }
  };

  // ---------- OPTION INPUT HANDLERS ----------
  const handleAddOptionInput = () => {
    if (newOptions.length >= 6) { showToast('Maximum 6 options allowed per poll.'); return; }
    setNewOptions([...newOptions, '']);
  };

  const handleRemoveOptionInput = (index) => {
    if (newOptions.length <= 2) { showToast('Polls require at least 2 options.'); return; }
    setNewOptions(newOptions.filter((_, i) => i !== index));
  };

  const handleOptionTextChange = (index, value) => {
    const updated = [...newOptions];
    updated[index] = value;
    setNewOptions(updated);
    setFormErrors(prev => ({
      ...prev,
      [`option_${index}`]: undefined,
      duplicate: undefined,
      options: undefined,
    }));
  };

  // ---------- VALIDATE POLL FORM ----------
  const validatePollFields = (rawQuestion, rawCategory, rawOptions) => {
    const errors = {};

    const question = String(rawQuestion || '').trim();
    if (!question) {
      errors.question = 'Poll Question is required.';
    } else if (question.length < 5) {
      errors.question = 'Poll Question must be at least 5 characters.';
    } else if (question.length > 200) {
      errors.question = 'Poll Question must be 200 characters or less.';
    }

    const category = String(rawCategory || '').trim();
    if (!category) {
      errors.category = 'Category is required.';
    } else if (category.length > 60) {
      errors.category = 'Category must be 60 characters or less.';
    }

    const validOptions = (rawOptions || []).map(o => String(o || '').trim());
    validOptions.forEach((opt, idx) => {
      const key = `option_${idx}`;
      if (!opt) {
        errors[key] = `Option ${idx + 1} is required.`;
      } else if (opt.length > 120) {
        errors[key] = `Option ${idx + 1} must be 120 characters or less.`;
      }
    });

    const filledOptions = validOptions.filter(Boolean);
    if (filledOptions.length < 2) {
      errors.options = 'Please fill at least 2 options.';
    } else {
      const seen = {};
      filledOptions.forEach((opt) => {
        const lower = opt.toLowerCase();
        if (seen[lower]) errors.duplicate = `Duplicate option: "${opt}". Please use unique options.`;
        seen[lower] = true;
      });
    }

    return errors;
  };

  const validatePollForm = () => validatePollFields(newQuestion, newCategory, newOptions);

  const startEditPoll = (poll) => {
    setEditingPollId(poll.id);
    setEditQuestion(poll.question || '');
    setEditCategory(poll.category || '');
    setEditOptions(
      (poll.options || []).map((opt, idx) => ({
        id: opt.id || `opt-${poll.id}-${idx}`,
        text: opt.text || '',
        votes: Number(opt.votes || 0),
      }))
    );
    setEditErrors({});
  };

  const cancelEditPoll = () => {
    if (editSaving) return;
    setEditingPollId(null);
    setEditQuestion('');
    setEditCategory('');
    setEditOptions([]);
    setEditErrors({});
  };

  const handleSaveEditPoll = async (e, poll) => {
    e.preventDefault();
    if (editSaving) return;

    const errors = validatePollFields(
      editQuestion,
      editCategory,
      editOptions.map((o) => o.text)
    );
    setEditErrors(errors);
    if (Object.keys(errors).length > 0) {
      showToast(Object.values(errors)[0]);
      return;
    }

    const updatedOptions = editOptions.map((opt, idx) => ({
      id: opt.id || `opt-${poll.id}-${Date.now()}-${idx}`,
      text: opt.text.trim(),
      votes: Number(opt.votes || 0),
    }));
    const validOptionIds = new Set(updatedOptions.map((o) => o.id));
    const filteredUserVotes = {};
    Object.entries(poll.userVotes || {}).forEach(([voter, optId]) => {
      if (validOptionIds.has(optId)) filteredUserVotes[voter] = optId;
    });
    const totalVotes = updatedOptions.reduce((sum, o) => sum + Number(o.votes || 0), 0);

    const payload = {
      id: poll.id,
      question: editQuestion.trim(),
      category: editCategory.trim(),
      options: updatedOptions,
      userVotes: filteredUserVotes,
      totalVotes,
    };

    setEditSaving(true);
    try {
      const res = await fetch(`${getApiUrl()}/polls_proxy.php`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Proxy PATCH failed');

      setPolls((prev) =>
        prev.map((p) => (p.id === poll.id ? { ...p, ...payload } : p))
      );
      setEditingPollId(null);
      setEditErrors({});
      showToast('Poll updated successfully!');
    } catch (err) {
      console.error('Error updating poll:', err);
      showToast('Failed to update poll');
    } finally {
      setEditSaving(false);
    }
  };

  // ---------- CREATE POLL (saves to backend) ----------
  const handleCreatePollSubmit = async (e) => {
    e.preventDefault();

    const errors = validatePollForm();
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      const first = Object.values(errors)[0];
      showToast(first);
      return;
    }

    const validOptions = newOptions.map(o => o.trim()).filter(Boolean);
    const tempId = 'poll-' + Date.now();
    const createdPoll = {
      id: tempId,
      question: newQuestion.trim(),
      category: newCategory,
      authorUid: currentUser.uid ?? null,
      authorUsername: currentUser.username || currentUser.name,
      author: currentUser.name,
      role: currentUser.role,
      avatar: currentUser.avatar,
      status: isAdminPortalRole(currentUser.role, currentUser.name) ? newPollStatus : 'Active',
      totalVotes: 0,
      userVotes: {},
      options: validOptions.map((t, i) => ({ id: `opt-${tempId}-${i}`, text: t, votes: 0 }))
    };

    // Save poll to backend database proxy
    if (createSaving) return;
    setCreateSaving(true);
    try {
      const res = await fetch(`${getApiUrl()}/polls_proxy.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createdPoll),
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Proxy POST failed');

      const updatedPolls = [createdPoll, ...polls];
      setPolls(updatedPolls);
      showToast('New Poll published!');
      recordActivityLog(`poll New poll created: "${createdPoll.question}"`);
      notifyFollowers(
        'create_poll',
        `${currentUser.name} created a new poll: "${createdPoll.question.length > 40 ? createdPoll.question.substring(0, 40) + '...' : createdPoll.question}"`
      );
      notifyMentionedUsers({
        text: createdPoll.question,
        actorName: currentUser.name,
        actorUid: currentUser.uid,
        contextLabel: 'a poll',
      });
    } catch (err) {
      console.error('Error creating poll:', err);
      showToast('Failed to save poll to backend');
      return;
    } finally {
      setCreateSaving(false);
    }

    setNewQuestion('');
    setNewCategory('');
    setNewOptions(['', '']);
    setNewPollStatus('Active');
    setFormErrors({});
    setShowCreateModal(false);
  };

  const pollsList = Array.isArray(polls) ? polls : [];

  // ---------- CLOSE POLL (admin only) ----------
  const handleClosePoll = async (pollId) => {
    const poll = polls.find(p => p.id === pollId);
    if (!poll) return;
    const updated = { ...poll, status: 'Closed' };
    try {
      const res = await fetch(`${getApiUrl()}/polls_proxy.php`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
        credentials: 'include'
      });
      if (res.ok) {
        setPolls(prev => prev.map(p => p.id === pollId ? { ...p, status: 'Closed' } : p));
        showToast('Poll closed successfully.');
      } else {
        showToast('Failed to close poll.');
      }
    } catch (err) {
      showToast('Failed to close poll.');
    }
  };

  // ---------- DELETE POLL (admin only) ----------
  const handleDeletePoll = async (pollId) => {
    const poll = polls.find(p => p.id === pollId);
    if (!poll) return;
    if (!window.confirm(`Delete poll "${poll.question}"? This cannot be undone.`)) return;

    try {
      const res = await fetch(`${getApiUrl()}/polls_proxy.php?id=${encodeURIComponent(pollId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include'
      });

      if (res.ok) {
        setPolls(prev => prev.filter(p => p.id !== pollId));
        showToast('Poll deleted successfully.');
      } else {
        // Fallback: remove locally even if backend delete is a no-op
        setPolls(prev => prev.filter(p => p.id !== pollId));
        showToast('Poll deleted.');
      }
    } catch (err) {
      console.error('Delete poll error:', err);
      setPolls(prev => prev.filter(p => p.id !== pollId));
      showToast('Poll deleted.');
    }
  };

  const canManagePoll = (poll) => {
    if (!poll) return false;
    if (isAdminPortalRole(currentUser.role, currentUser.name)) return true;
    const myUid = currentUser.uid != null ? String(currentUser.uid) : '';
    const myName = String(currentUser.name || '').trim().toLowerCase();
    const myUsername = String(currentUser.username || '').trim().toLowerCase();
    const pUid = poll.authorUid != null ? String(poll.authorUid) : '';
    const pAuthor = String(poll.author || '').trim().toLowerCase();
    const pUsername = String(poll.authorUsername || '').trim().toLowerCase();
    if (myUid && pUid && myUid === pUid) return true;
    if (pAuthor && ((myName && pAuthor === myName) || (myUsername && pAuthor === myUsername))) return true;
    if (pUsername && ((myName && pUsername === myName) || (myUsername && pUsername === myUsername))) return true;
    return false;
  };

  // ---------- OPEN VOTERS MODAL ----------
  const openPollVoters = (poll) => {
    const userVotes = poll.userVotes || {};
    const voters = Object.keys(userVotes);
    const voterSet = new Set(voters.map(n => String(n).trim().toLowerCase()));
    const nonVoters = allUsers
      .filter((u) => {
        const label = typeof u === 'string' ? u : u.name;
        const uname = typeof u === 'string' ? u : u.username;
        return !voterSet.has(String(label || '').trim().toLowerCase()) &&
          !voterSet.has(String(uname || '').trim().toLowerCase());
      })
      .map((u) => (typeof u === 'string' ? u : u.name));
    const optionLabel = (optId) => {
      const opt = (poll.options || []).find(o => o.id === optId);
      return opt?.text || optId;
    };
    const optionBreakdown = (poll.options || []).map((opt) => {
      const optionVoters = voters.filter((name) => userVotes[name] === opt.id);
      const count = optionVoters.length || Number(opt.votes || 0);
      const total = Number(poll.totalVotes || voters.length || 0);
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      return {
        id: opt.id,
        text: opt.text,
        count,
        pct,
        voters: optionVoters,
      };
    });
    setViewingPollVoters({
      question: poll.question,
      author: poll.author || 'Unknown',
      totalVotes: Number(poll.totalVotes || voters.length || 0),
      optionBreakdown,
      voters: voters.map(name => ({ name, option: optionLabel(userVotes[name]) })),
      nonVoters
    });
  };
  const filteredPolls = pollsList.filter((poll) => {
    const question = String(poll.question || '');
    if (searchQuery && !question.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (activeFilter === 'active') return poll.status === 'Active';
    if (activeFilter === 'closed') return poll.status === 'Closed' || poll.status === 'Inactive';
    if (activeFilter === 'my_votes') return Boolean((poll.userVotes || {})[currentUser.name]);
    return true;
  });
  const visiblePolls = filteredPolls.slice(0, visibleCount);
  const hasMorePolls = visiblePolls.length < filteredPolls.length;

  return (
    <AppShell>
      <main style={{ display: 'flex', flexDirection: 'column', gap: '20px', minWidth: 0, width: '100%', boxSizing: 'border-box' }}>

        {/* Hero Banner */}
        <div style={{ background: G.hero, borderRadius: '16px', padding: '24px 28px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', boxShadow: S.card }}>
          <div>
            <h1 style={{ fontSize: '22px', fontWeight: '800', color: '#fff', margin: '0 0 6px 0' }}><BarChart3 size={20} style={{ verticalAlign: 'middle', marginRight: '8px' }} />Community Polls & Feedback Center</h1>
            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.85)', margin: 0 }}>Vote on feature requests, design options, and team initiatives in real-time.</p>
          </div>
          <button onClick={() => setShowCreateModal(!showCreateModal)} style={{ backgroundColor: '#fff', color: C.primaryText, border: 'none', borderRadius: '20px', padding: '10px 22px', fontWeight: '700', fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            {showCreateModal ? <><X size={14} /> Close Form</> : <><Plus size={16} /> Create New Poll</>}
          </button>
        </div>

        {/* ✅ FULL Create Poll Form (Question + Category + Options) */}
        {showCreateModal && (
          <form onSubmit={handleCreatePollSubmit} style={{ backgroundColor: '#ffffff', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '20px', boxShadow: S.card }}>
            <h2 style={{ fontSize: '18px', fontWeight: '800', marginBottom: '16px', color: C.heading }}><Pencil size={16} style={{ verticalAlign: 'middle', marginRight: '6px' }} />Create a New Community Poll</h2>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#5b5394', marginBottom: '6px' }}>Poll Question</label>
              <MentionInput type="text" placeholder="e.g. Which feature should we build next? (@ to mention)" value={newQuestion} onChange={(e) => { setNewQuestion(e.target.value); setFormErrors(prev => ({ ...prev, question: undefined })); }} style={{ width: '100%', backgroundColor: '#ffffff', border: `1px solid ${formErrors.question ? '#ef4444' : C.faint}`, borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }} required />
              {formErrors.question && <div style={{ marginTop: '6px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{formErrors.question}</div>}
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#5b5394', marginBottom: '6px' }}>Category</label>
              <input
                type="text"
                placeholder="e.g. Feature Request, Design & UX, Community Events…"
                value={newCategory}
                onChange={(e) => { setNewCategory(e.target.value); setFormErrors(prev => ({ ...prev, category: undefined })); }}
                style={{ width: '100%', backgroundColor: '#ffffff', border: `1px solid ${formErrors.category ? '#ef4444' : C.faint}`, borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }}
              />
              {formErrors.category && <div style={{ marginTop: '6px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{formErrors.category}</div>}
            </div>

            {currentUser.role === 'Administrator' && (
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#5b5394', marginBottom: '6px' }}>Poll Status</label>
                <select
                  value={newPollStatus}
                  onChange={(e) => setNewPollStatus(e.target.value)}
                  style={{ width: '100%', backgroundColor: '#ffffff', border: `1px solid ${C.faint}`, borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box', cursor: 'pointer' }}
                >
                  <option value="Active">Active</option>
                  <option value="Closed">Closed</option>
                </select>
              </div>
            )}

            {/* ✅ OPTIONS SECTION (this was missing) */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#5b5394', marginBottom: '6px' }}>Poll Options</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {newOptions.map((opt, idx) => {
                  const optErr = formErrors[`option_${idx}`];
                  return (
                    <div key={idx}>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input type="text" placeholder={`Option ${idx + 1}...`} value={opt} onChange={(e) => handleOptionTextChange(idx, e.target.value)} style={{ width: '100%', backgroundColor: '#ffffff', border: `1px solid ${optErr ? '#ef4444' : C.faint}`, borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }} required />
                        {newOptions.length > 2 && (
                          <button type="button" onClick={() => handleRemoveOptionInput(idx)} style={{ backgroundColor: '#fee2e2', color: '#991b1b', border: 'none', borderRadius: '8px', padding: '0 12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><X size={16} /></button>
                        )}
                      </div>
                      {optErr && <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{optErr}</div>}
                    </div>
                  );
                })}
              </div>
              {formErrors.options && <div style={{ marginTop: '6px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{formErrors.options}</div>}
              {formErrors.duplicate && <div style={{ marginTop: '6px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{formErrors.duplicate}</div>}
              {newOptions.length < 6 && (
                <button type="button" onClick={handleAddOptionInput} style={{ backgroundColor: '#f0ebff', color: '#6d28d9', border: 'none', borderRadius: '8px', padding: '6px 14px', fontSize: '12px', fontWeight: '700', marginTop: '8px', cursor: 'pointer' }}>+ Add Option</button>
              )}
            </div>

            <button type="submit" disabled={createSaving} style={{ backgroundColor: '#059669', color: '#ffffff', border: 'none', borderRadius: '20px', padding: '10px 24px', fontWeight: '700', fontSize: '13px', cursor: createSaving ? 'wait' : 'pointer', opacity: createSaving ? 0.7 : 1, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              {createSaving ? <Spinner size={14} /> : <Rocket size={14} />}
              {createSaving ? 'Publishing…' : 'Publish Poll'}
            </button>
          </form>
        )}

        {/* Filter Row */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {[{ id: 'all', label: 'All Polls' }, { id: 'active', label: 'Active', dot: true }, { id: 'closed', label: 'Closed', lock: true }, { id: 'my_votes', label: 'My Votes', check: true }].map((f) => (
            <button key={f.id} type="button" onClick={() => setActiveFilter(f.id)} style={{ backgroundColor: activeFilter === f.id ? C.primarySoft : '#ffffff', color: activeFilter === f.id ? C.primary : C.muted, border: activeFilter === f.id ? `1px solid ${C.primary}` : `1px solid ${C.border}`, borderRadius: '20px', padding: '6px 16px', fontSize: '12px', fontWeight: activeFilter === f.id ? '700' : '600', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              {f.dot && <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#10b981', display: 'inline-block', marginRight: '6px' }} />}
              {f.lock && <Lock size={12} style={{ marginRight: '6px' }} />}
              {f.check && <Check size={12} style={{ marginRight: '6px' }} />}
              {f.label}
            </button>
          ))}
        </div>

        {/* Poll Cards */}
        {loading ? (
          <PageLoader label="Loading polls…" rows={3} variant="cards" />
        ) : filteredPolls.length === 0 ? (
          <div style={{ backgroundColor: '#ffffff', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '40px', textAlign: 'center', boxShadow: S.card }}>
            <div style={{ marginBottom: '12px' }}><BarChart3 size={40} color={C.faint} /></div>
            <h3 style={{ fontSize: '18px', fontWeight: '800', color: C.heading, marginBottom: '6px' }}>No Polls Available</h3>
            <p style={{ fontSize: '14px', color: C.muted }}>Click "+ Create New Poll" above to add community polls.</p>
          </div>
        ) : (
          visiblePolls.map((poll) => (
            <div key={poll.id} style={{ backgroundColor: '#ffffff', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '18px', boxShadow: S.card, minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '10px', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  {poll.avatar ? (
                    <img src={poll.avatar} alt={poll.author || 'Author'} style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: C.primarySoft, color: C.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 800, flexShrink: 0 }}>
                      {(poll.author || '?').substring(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <span style={{ fontWeight: '800', fontSize: '14px', color: C.heading, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{poll.author || 'Unknown'}</span>
                    <span style={{ fontSize: '11px', color: C.muted, marginLeft: '6px' }}>{poll.role || 'Employee'}</span>
                  </div>
                </div>
                <span style={{ backgroundColor: C.primarySoft, color: C.primary, fontSize: '11px', fontWeight: '700', padding: '4px 10px', borderRadius: '6px', maxWidth: '100%', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{poll.category || 'General'}</span>
                {(poll.status === 'Closed' || poll.status === 'Inactive') && (
                  <span style={{ backgroundColor: '#fef3c7', color: '#b45309', fontSize: '11px', fontWeight: '700', padding: '4px 10px', borderRadius: '6px' }}>{poll.status}</span>
                )}
                <div style={{ display: 'flex', gap: '6px', marginLeft: 'auto', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => openPollVoters(poll)}
                    style={{ border: 'none', background: C.primarySoft, color: C.primary, cursor: 'pointer', padding: '5px 10px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700 }}
                    title="View poll details & who voted"
                  >
                    <Users size={13} /> Voters ({Object.keys(poll.userVotes || {}).length})
                  </button>
                  {canManagePoll(poll) && (
                    <>
                      <button
                        type="button"
                        onClick={() => editingPollId === poll.id ? cancelEditPoll() : startEditPoll(poll)}
                        style={{ border: 'none', background: '#f1f5f9', color: '#334155', cursor: 'pointer', padding: '5px 10px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700 }}
                        title="Edit poll"
                      >
                        <Pencil size={13} /> {editingPollId === poll.id ? 'Cancel' : 'Edit'}
                      </button>
                      {poll.status === 'Active' && (
                        <button
                          type="button"
                          onClick={() => handleClosePoll(poll.id)}
                          style={{ border: 'none', background: '#fef3c7', color: '#b45309', cursor: 'pointer', padding: '5px 10px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700 }}
                          title="Close poll"
                        >
                          <ShieldAlert size={13} /> Close
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeletePoll(poll.id)}
                        style={{ border: 'none', background: '#fee2e2', color: '#b91c1c', cursor: 'pointer', padding: '5px 10px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700 }}
                        title="Delete poll"
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>

              {editingPollId === poll.id ? (
                <form onSubmit={(e) => handleSaveEditPoll(e, poll)} style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px', padding: '14px', backgroundColor: '#faf8ff', borderRadius: '12px', border: `1px solid ${C.border}` }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '5px' }}>Poll Question</label>
                    <MentionInput
                      type="text"
                      value={editQuestion}
                      onChange={(e) => { setEditQuestion(e.target.value); setEditErrors(prev => ({ ...prev, question: undefined })); }}
                      disabled={editSaving}
                      style={{ width: '100%', backgroundColor: '#ffffff', border: `1px solid ${editErrors.question ? '#ef4444' : C.faint}`, borderRadius: '10px', padding: '9px 12px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }}
                    />
                    {editErrors.question && <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{editErrors.question}</div>}
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '5px' }}>Category</label>
                    <input
                      type="text"
                      value={editCategory}
                      onChange={(e) => { setEditCategory(e.target.value); setEditErrors(prev => ({ ...prev, category: undefined })); }}
                      disabled={editSaving}
                      style={{ width: '100%', backgroundColor: '#ffffff', border: `1px solid ${editErrors.category ? '#ef4444' : C.faint}`, borderRadius: '10px', padding: '9px 12px', fontSize: '13px', color: C.heading, outline: 'none', boxSizing: 'border-box' }}
                    />
                    {editErrors.category && <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{editErrors.category}</div>}
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#5b5394', marginBottom: '5px' }}>Poll Options</label>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {editOptions.map((opt, idx) => (
                        <div key={opt.id || idx}>
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <input
                              type="text"
                              value={opt.text}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditOptions(prev => prev.map((o, i) => i === idx ? { ...o, text: val } : o));
                                setEditErrors(prev => ({ ...prev, [`option_${idx}`]: undefined, duplicate: undefined, options: undefined }));
                              }}
                              placeholder={`Option ${idx + 1}`}
                              disabled={editSaving}
                              style={{ flex: 1, backgroundColor: '#ffffff', border: `1px solid ${editErrors[`option_${idx}`] ? '#ef4444' : C.faint}`, borderRadius: '10px', padding: '9px 12px', fontSize: '13px', color: C.heading, outline: 'none' }}
                            />
                            {editOptions.length > 2 && (
                              <button
                                type="button"
                                onClick={() => setEditOptions(prev => prev.filter((_, i) => i !== idx))}
                                disabled={editSaving}
                                style={{ backgroundColor: '#fef2f2', color: '#ef4444', border: 'none', borderRadius: '8px', padding: '8px 10px', fontWeight: 700, cursor: 'pointer' }}
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                          {editErrors[`option_${idx}`] && <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{editErrors[`option_${idx}`]}</div>}
                        </div>
                      ))}
                    </div>
                    {editErrors.options && <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{editErrors.options}</div>}
                    {editErrors.duplicate && <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>{editErrors.duplicate}</div>}
                    {editOptions.length < 6 && (
                      <button
                        type="button"
                        onClick={() => setEditOptions(prev => [...prev, { id: `opt-${poll.id}-${Date.now()}-${prev.length}`, text: '', votes: 0 }])}
                        disabled={editSaving}
                        style={{ backgroundColor: '#f0ebff', color: '#6d28d9', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, marginTop: '8px', cursor: 'pointer' }}
                      >
                        + Add Option
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="submit"
                      disabled={editSaving}
                      style={{ backgroundColor: C.primary, color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 16px', fontSize: '13px', fontWeight: 700, cursor: editSaving ? 'not-allowed' : 'pointer', opacity: editSaving ? 0.7 : 1 }}
                    >
                      {editSaving ? 'Saving...' : 'Save Changes'}
                    </button>
                    <button
                      type="button"
                      onClick={cancelEditPoll}
                      disabled={editSaving}
                      style={{ backgroundColor: '#fff', color: '#475569', border: `1px solid ${C.border}`, borderRadius: '10px', padding: '8px 16px', fontSize: '13px', fontWeight: 700, cursor: editSaving ? 'not-allowed' : 'pointer' }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <h3 style={{ fontSize: '16px', fontWeight: '800', color: C.heading, marginBottom: '14px', overflowWrap: 'anywhere', wordBreak: 'break-word', lineHeight: 1.4 }}>{renderMentionText(poll.question)}</h3>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px', minWidth: 0 }}>
                    {(poll.options || []).map((opt) => {
                      const userVotes = poll.userVotes || {};
                      const hasVoted = Boolean(userVotes[currentUser.name]);
                      const isSelected = userVotes[currentUser.name] === opt.id;
                      const pct = poll.totalVotes > 0 ? Math.round((opt.votes / poll.totalVotes) * 100) : 0;
                      const locked = poll.status === 'Closed' || poll.status === 'Inactive';

                      return (
                        <button key={opt.id} type="button" disabled={locked} onClick={() => handleVote(poll.id, opt.id)} style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', borderRadius: '12px', border: isSelected ? `1px solid ${C.primary}` : `1px solid ${C.border}`, backgroundColor: isSelected ? C.primarySoft : '#faf8ff', padding: '12px 14px', textAlign: 'left', cursor: locked ? 'not-allowed' : 'pointer', opacity: locked ? 0.75 : 1 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: hasVoted ? '6px' : '0', fontSize: '13px', fontWeight: '700', color: C.heading, flexWrap: 'wrap', gap: '6px', minWidth: 0 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', wordBreak: 'break-word', whiteSpace: 'normal' }}>{isSelected ? <Check size={14} color={C.primary} style={{ flexShrink: 0 }} /> : null}{opt.text}</span>
                            {hasVoted && <span style={{ color: C.primary }}>{pct}% ({opt.votes} votes)</span>}
                          </div>
                          {hasVoted && (
                            <div style={{ height: '6px', backgroundColor: C.border, borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{ height: '100%', background: G.brand, borderRadius: '3px', width: `${pct}%`, transition: 'width 0.4s ease' }} />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <div style={{ paddingTop: '12px', borderTop: `1px solid ${C.borderLight}`, fontSize: '12px', color: C.muted, fontWeight: '600', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <span><Vote size={14} style={{ verticalAlign: 'middle', marginRight: '6px' }} /> {poll.totalVotes} Total Votes Submitted</span>
                <button
                  type="button"
                  onClick={() => openPollVoters(poll)}
                  style={{ border: 'none', background: 'transparent', color: C.primary, fontSize: '12px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                >
                  View Poll Details
                </button>
              </div>
            </div>
          ))
        )}

        {filteredPolls.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', fontSize: '13px', color: C.muted }}>
            <span>Showing {visiblePolls.length} of {filteredPolls.length} poll{filteredPolls.length === 1 ? '' : 's'}</span>
            {hasMorePolls && (
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + POLLS_PAGE_SIZE)}
                style={{ backgroundColor: '#ffffff', color: C.primary, border: `1px solid ${C.primary}`, borderRadius: '20px', padding: '8px 18px', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
              >
                Load more polls
              </button>
            )}
          </div>
        )}
      </main>

      {/* Poll Details & Voters Modal */}
      {viewingPollVoters && (() => {
        const votersModalNode = (
        <div
          onClick={() => setViewingPollVoters(null)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 10000, padding: '12px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#fff', borderRadius: '16px', border: `1px solid ${C.border}`,
              width: '100%', maxWidth: '620px', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15)',
              overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: 'calc(100dvh - 24px)'
            }}
          >
            <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: C.heading }}>Poll Details & Voters</h3>
                <div style={{ fontSize: '13px', color: C.heading, fontWeight: 600, marginTop: 4, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{viewingPollVoters.question}</div>
                <div style={{ fontSize: '11px', color: C.muted, marginTop: 2 }}>
                  Created by {viewingPollVoters.author} · {viewingPollVoters.totalVotes} total votes
                </div>
              </div>
              <button onClick={() => setViewingPollVoters(null)} style={{ border: 'none', background: '#f1f5f9', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: C.muted, flexShrink: 0 }}><X size={16} /></button>
            </div>
            <div style={{ padding: '16px 18px', overflowY: 'auto', WebkitOverflowScrolling: 'touch', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 800, color: C.heading, marginBottom: 10 }}>Votes by Option</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {(viewingPollVoters.optionBreakdown || []).map((opt) => (
                    <div key={opt.id} style={{ padding: '12px 14px', borderRadius: '12px', border: `1px solid ${C.border}`, background: '#faf8ff' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 13, fontWeight: 700, color: C.heading, marginBottom: 6 }}>
                        <span style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{opt.text}</span>
                        <span style={{ color: C.primary }}>{opt.pct}% ({opt.count})</span>
                      </div>
                      <div style={{ height: '5px', backgroundColor: C.border, borderRadius: '3px', overflow: 'hidden', marginBottom: 8 }}>
                        <div style={{ height: '100%', background: G.brand, width: `${opt.pct}%` }} />
                      </div>
                      {opt.voters.length === 0 ? (
                        <div style={{ fontSize: 12, color: C.muted }}>No votes for this option yet.</div>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {opt.voters.map((name) => (
                            <span key={name} style={{ fontSize: 11, fontWeight: 700, background: '#fff', color: C.primaryText, border: `1px solid ${C.border}`, borderRadius: '999px', padding: '3px 10px' }}>
                              {name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', paddingTop: 6, borderTop: `1px solid ${C.borderLight}` }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#059669', marginBottom: 8 }}>Voted ({viewingPollVoters.voters.length})</div>
                  {viewingPollVoters.voters.length === 0 ? (
                    <div style={{ fontSize: 13, color: C.muted }}>No votes yet.</div>
                  ) : (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: C.text }}>
                      {viewingPollVoters.voters.map((v) => (
                        <li key={v.name} style={{ marginBottom: 6 }}><strong>{v.name}</strong> — {v.option}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#b45309', marginBottom: 8 }}>Not voted ({viewingPollVoters.nonVoters.length})</div>
                  {viewingPollVoters.nonVoters.length === 0 ? (
                    <div style={{ fontSize: 13, color: C.muted }}>Everyone has voted.</div>
                  ) : (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: C.text }}>
                      {viewingPollVoters.nonVoters.map((n) => (
                        <li key={n} style={{ marginBottom: 6 }}>{n}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        );
        return typeof document !== 'undefined' ? createPortal(votersModalNode, document.body) : votersModalNode;
      })()}
    </AppShell>
  );
}