'use client';

import React, { useEffect, useState } from 'react';
import AppShell from '../../components/Appshell';
import { isAdminPortalRole } from '../../lib/authRole';
import { fetchCurrentSessionUser } from '../../lib/session';
import { Lightbulb, Rocket, Search, Sprout, X } from 'lucide-react';
import { C, G, S, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import { toast } from '../../lib/toast';

// getApiUrl() resolved per request
const MAX_IMAGE_MB = 5;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

function validateIdeaForm({ title, description, image }) {
  const trimmedTitle = title.trim();

  if (!trimmedTitle) {
    return 'Please give your proposal a title.';
  }
  if (trimmedTitle.length < 5) {
    return 'Title should be at least 5 characters.';
  }
  if (trimmedTitle.length > 120) {
    return 'Title should be under 120 characters.';
  }
  if (description.trim().length > 0 && description.trim().length < 10) {
    return 'Description is a bit short — add a few more details, or leave it blank.';
  }
  if (description.length > 2000) {
    return 'Description should be under 2000 characters.';
  }
  if (image) {
    if (!ALLOWED_IMAGE_TYPES.includes(image.type)) {
      return 'Image must be a JPEG, PNG, GIF, or WebP file.';
    }
    if (image.size > MAX_IMAGE_MB * 1024 * 1024) {
      return `Image must be smaller than ${MAX_IMAGE_MB}MB.`;
    }
  }
  return '';
}

const Icons = {
  UpArrow: () => <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 4l-8 10h16z"/></svg>,
  MessageCircle: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>,
  Pen: () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>,
  Trash: () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>,
  Send: () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
};

const STATUS_COLORS = {
  'In Progress': { bg: '#e0e7ff', color: '#4338ca', border: '#c7d2fe' },
  'Under Review': { bg: '#fef3c7', color: '#b45309', border: '#fde68a' },
  'Rejected': { bg: '#fee2e2', color: '#b91c1c', border: '#fecaca' },
  'New': { bg: '#f1f5f9', color: '#475569', border: '#e2e8f0' }
};

export default function InnovationIdeasPage() {
  const [ideas, setIdeas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        if (!me?.authenticated) return;
        setCurrentUser(me);
        setIsAdmin(isAdminPortalRole(me.role, me.name));
      })
      .catch((error) => {
        console.error('Could not read logged-in user:', error);
      });
  }, []);

  // Status/likes are held in React state since Drupal's 'topic' content type
  // doesn't have custom fields for them yet. No demo/mock seed data — these
  // start empty and are only ever populated by real API responses/actions.
  const [toastMsg, setToastMsg] = useState('');
  const [ideaStatuses, setIdeaStatuses] = useState({});
  const [likedIdeas, setLikedIdeas] = useState(new Set());
  const [likeCounts, setLikeCounts] = useState({});

  // Discussion state
  const [openDiscussions, setOpenDiscussions] = useState(new Set());
  const [commentsMap, setCommentsMap] = useState({});
  const [commentTexts, setCommentTexts] = useState({});
  const [commentSubmitting, setCommentSubmitting] = useState({});
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newImage, setNewImage] = useState(null);
  const [formError, setFormError] = useState('');
  const [editingIdeaId, setEditingIdeaId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3000);
  };

  async function getCsrfToken() {
    const res = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
    if (!res.ok) throw new Error('Could not fetch CSRF token');
    return res.text();
  }

  function normalizeCommentsPayload(json) {
    const usersById = {};
    (json?.included || []).forEach((inc) => {
      if (inc.type === 'user--user' && inc.id) {
        usersById[inc.id] =
          inc.attributes?.display_name || inc.attributes?.name || 'Member';
      }
    });
    return (json?.data || []).map((c) => {
      const uid = c.relationships?.uid?.data?.id;
      const authorName =
        (uid && usersById[uid]) ||
        c.attributes?.name ||
        'Member';
      const rawBody =
        c.attributes?.field_comment_body?.value ??
        c.attributes?.comment_body?.value ??
        '';
      return {
        ...c,
        authorName,
        bodyText: String(rawBody).replace(/(<([^>]+)>)/gi, '').trim(),
        entityId: c.relationships?.entity_id?.data?.id || null,
      };
    });
  }

  async function fetchAllIdeaComments() {
    try {
      const res = await fetch(
        `${getApiUrl()}/jsonapi/comment/comment?include=uid&sort=created&page[limit]=500`,
        {
          headers: { Accept: 'application/vnd.api+json' },
          credentials: 'include',
          cache: 'no-store',
        }
      );
      if (!res.ok) return;
      const json = await res.json();
      const grouped = {};
      normalizeCommentsPayload(json).forEach((c) => {
        if (!c.entityId) return;
        if (!grouped[c.entityId]) grouped[c.entityId] = [];
        grouped[c.entityId].push(c);
      });
      setCommentsMap((prev) => ({ ...prev, ...grouped }));
    } catch (e) {
      console.error('Failed to preload idea comments:', e);
    }
  }

  async function fetchIdeas() {
    setLoading(true);

    try {
      const res = await fetch(`${getApiUrl()}/ideas_proxy.php`, { credentials: 'include', cache: 'no-store' });

      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }

      const json = await res.json();
      const list = Array.isArray(json) ? json : json.data || [];

      const normalized = list.map((item) =>
        item.attributes
          ? {
              ...item,
              authorUid: item.authorUid ?? item.attributes?.authorUid ?? null,
              authorName: item.authorName || item.author || item.attributes?.authorName || '',
              author: item.author || item.authorName || item.attributes?.authorName || '',
            }
          : {
              id: item.id,
              attributes: { title: item.title, body: { value: item.description || item.body }, authorName: item.authorName || item.author || '' },
              imageUrl: item.imageUrl || null,
              authorUid: item.authorUid ?? null,
              authorName: item.authorName || item.author || '',
              author: item.author || item.authorName || '',
            }
      );

      setIdeas(normalized);

      // Statuses/likes come back from the API if present; default to sensible
      // starting values per idea rather than any hardcoded demo dataset.
      const statuses = {};
      const likes = {};
      normalized.forEach((item) => {
        statuses[item.id] = item.status || 'New';
        likes[item.id] = typeof item.likeCount === 'number' ? item.likeCount : 0;
      });
      setIdeaStatuses(statuses);
      setLikeCounts(likes);
      fetchAllIdeaComments();
    } catch (e) {
      console.error('Failed to load ideas:', e);
      toast.error('Could not load proposals');
      setIdeas([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchIdeas();
  }, []);

  const handleCreateIdeaSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const validationError = validateIdeaForm({
      title: newTitle,
      description: newDescription,
      image: newImage,
    });

    if (validationError) {
      setFormError(validationError);
      return;
    }
    setFormError('');
    setSubmitting(true);

    let imageUrl = null;
    if (newImage) {
      imageUrl = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.readAsDataURL(newImage);
      });
    }

    const newItem = {
      id: 'idea-' + Date.now(),
      attributes: { title: newTitle.trim(), body: { value: newDescription.trim() }, authorName: currentUser?.name || '' },
      imageUrl,
      status: 'New',
      likeCount: 0,
      authorUid: currentUser?.uid ?? null,
      authorName: currentUser?.name || '',
      author: currentUser?.name || '',
      authorRole: currentUser?.role || 'Employee',
    };

    try {
      const res = await fetch(`${getApiUrl()}/ideas_proxy.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newItem),
      });

      if (!res.ok) {
        throw new Error('Failed to save idea');
      }

      toast.success('Idea saved');

      await fetchIdeas();
    } catch (err) {
      console.error('Create idea error:', err);
      toast.error(err.message || 'Could not save idea');
      setSubmitting(false);
      return;
    }

    setNewTitle('');
    setNewDescription('');
    setNewImage(null);
    setFormError('');
    setShowCreateModal(false);
    setSubmitting(false);

    // Best-effort mirror into Drupal's own node/topic content type too.
    try {
      const csrfToken = await getCsrfToken();
      const body = {
        data: {
          type: 'node--topic',
          attributes: { title: newItem.attributes.title, body: { value: newItem.attributes.body.value, format: 'basic_html' } },
        },
      };
      await fetch(`${getApiUrl()}/jsonapi/node/topic`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/vnd.api+json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify(body),
        credentials: 'include',
      });
    } catch (err) {
      console.error('Mirror to node/topic failed:', err);
    }
  };

  const startEditIdea = (idea) => {
    setEditingIdeaId(idea.id);
    setEditTitle(idea.attributes?.title || idea.title || '');
    const rawDesc = idea.attributes?.body?.value ?? idea.description ?? idea.body?.value ?? '';
    setEditDescription(String(rawDesc).replace(/(<([^>]+)>)/gi, ''));
    setEditError('');
  };

  const cancelEditIdea = () => {
    if (editSaving) return;
    setEditingIdeaId(null);
    setEditTitle('');
    setEditDescription('');
    setEditError('');
  };

  async function handleSaveIdeaEdit(e, idea) {
    e.preventDefault();
    if (editSaving) return;

    const validationError = validateIdeaForm({
      title: editTitle,
      description: editDescription,
      image: null,
    });
    if (validationError) {
      setEditError(validationError);
      return;
    }

    const nextTitle = editTitle.trim();
    const nextDesc = editDescription.trim();
    setEditError('');
    setEditSaving(true);

    try {
      const csrfToken = await getCsrfToken();
      let nodeUpdated = false;
      const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(idea.id || ''));

      if (looksLikeUuid) {
        const nodeRes = await fetch(`${getApiUrl()}/jsonapi/node/topic/${encodeURIComponent(idea.id)}`, {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/vnd.api+json',
            Accept: 'application/vnd.api+json',
            'X-CSRF-Token': csrfToken,
          },
          body: JSON.stringify({
            data: {
              type: 'node--topic',
              id: idea.id,
              attributes: {
                title: nextTitle,
                body: { value: nextDesc, format: 'basic_html' },
              },
            },
          }),
        }).catch(() => null);
        nodeUpdated = Boolean(nodeRes?.ok);
      }

      const proxyRes = await fetch(`${getApiUrl()}/ideas_proxy.php/${encodeURIComponent(idea.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          title: nextTitle,
          description: nextDesc,
          body: { value: nextDesc },
          attributes: {
            ...(idea.attributes || {}),
            title: nextTitle,
            body: { value: nextDesc },
          },
        }),
      });

      if (!proxyRes.ok && !nodeUpdated) {
        const errJson = await proxyRes.json().catch(() => ({}));
        throw new Error(errJson?.error || `Could not update proposal (${proxyRes.status})`);
      }

      setIdeas((prev) =>
        prev.map((item) =>
          item.id === idea.id
            ? {
                ...item,
                title: nextTitle,
                description: nextDesc,
                body: { value: nextDesc },
                attributes: {
                  ...(item.attributes || {}),
                  title: nextTitle,
                  body: { value: nextDesc },
                },
              }
            : item
        )
      );
      setEditingIdeaId(null);
      setEditTitle('');
      setEditDescription('');
      showToast('Proposal updated successfully');
    } catch (err) {
      console.error('Edit idea error:', err);
      setEditError(err?.message || 'Could not update proposal');
    } finally {
      setEditSaving(false);
    }
  }

  // Handle Admin Status Update
  async function handleStatusChange(ideaId, newStatus) {
    setIdeaStatuses((prev) => ({ ...prev, [ideaId]: newStatus }));

    try {
      const csrfToken = await getCsrfToken();
      const res = await fetch(`${getApiUrl()}/ideas_proxy.php/${ideaId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ status: newStatus }),
      });

      if (!res.ok) {
        throw new Error('Could not update status');
      }

      showToast(`Status updated to ${newStatus}`);
    } catch (err) {
      console.error('Status update error:', err);
      toast.error(err.message || 'Could not update status');
    }
  }

  async function handleDeleteIdea(ideaId) {
    if (!confirm('Are you sure you want to delete this proposal?')) return;

    try {
      const csrfToken = await getCsrfToken();

      const res = await fetch(
        `${getApiUrl()}/ideas_proxy.php?id=${encodeURIComponent(ideaId)}`,
        {
          method: 'DELETE',
          credentials: 'include',
          headers: {
            'X-CSRF-Token': csrfToken,
            Accept: 'application/json',
          },
        }
      );

      const json = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(
          json?.error || `Delete failed: ${res.status}`
        );
      }

      await fetchIdeas();

      showToast('Proposal deleted successfully');
    } catch (err) {
      console.error('Delete idea error:', err);
      toast.error(err.message || 'Could not delete proposal');
    }
  }

  // Handle Upvotes
  async function handleLike(ideaId) {
    const isCurrentlyLiked = likedIdeas.has(ideaId);

    if (isCurrentlyLiked) {
      setLikedIdeas((prev) => {
        const next = new Set(prev);
        next.delete(ideaId);
        return next;
      });
      setLikeCounts((prev) => ({ ...prev, [ideaId]: Math.max(0, (prev[ideaId] || 1) - 1) }));
    } else {
      setLikedIdeas((prev) => new Set(prev).add(ideaId));
      setLikeCounts((prev) => ({ ...prev, [ideaId]: (prev[ideaId] || 0) + 1 }));
    }

    try {
      const csrfToken = await getCsrfToken();
      if (isCurrentlyLiked) {
        await fetch(`${getApiUrl()}/likes_proxy.php/${ideaId}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: { 'X-CSRF-Token': csrfToken },
        });
      } else {
        const body = { data: { type: 'vote--like', relationships: { entity_id: { data: { type: 'node--topic', id: ideaId } } } } };
        await fetch(`${getApiUrl()}/likes_proxy.php`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/vnd.api+json', 'X-CSRF-Token': csrfToken },
          body: JSON.stringify(body),
        });
      }
    } catch (err) {
      console.error('Like/unlike error:', err);
    }
  }

  // Fetch comments when opening a discussion
  async function toggleDiscussion(ideaId) {
    const newOpen = new Set(openDiscussions);
    if (newOpen.has(ideaId)) {
      newOpen.delete(ideaId);
    } else {
      newOpen.add(ideaId);
      fetchCommentsForIdea(ideaId);
    }
    setOpenDiscussions(newOpen);
  }

  async function fetchCommentsForIdea(ideaId) {
    try {
      const res = await fetch(
        `${getApiUrl()}/jsonapi/comment/comment?filter[entity_id.id]=${encodeURIComponent(ideaId)}&include=uid&sort=created`,
        {
          headers: { Accept: 'application/vnd.api+json' },
          credentials: 'include',
          cache: 'no-store',
        }
      );
      if (res.ok) {
        const json = await res.json();
        setCommentsMap((prev) => ({ ...prev, [ideaId]: normalizeCommentsPayload(json) }));
      }
    } catch (e) {
      console.error('Failed to load comments:', e);
    }
  }

  // Post a new comment
  async function submitComment(e, ideaId) {
    e.preventDefault();
    const rawText = commentTexts[ideaId] || '';
    const text = rawText.trim();
    if (!text || commentSubmitting[ideaId]) return;

    setCommentSubmitting((prev) => ({ ...prev, [ideaId]: true }));
    try {
      const csrfToken = await getCsrfToken();
      const body = {
        data: {
          type: 'comment--comment',
          attributes: {
            field_comment_body: { value: text, format: 'basic_html' },
            entity_type: 'node',
            field_name: 'field_topic_comments',
          },
          relationships: {
            entity_id: { data: { type: 'node--topic', id: ideaId } },
          },
        },
      };

      const res = await fetch(`${getApiUrl()}/jsonapi/comment/comment`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          Accept: 'application/vnd.api+json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        const detail =
          errJson?.errors?.[0]?.detail ||
          errJson?.errors?.[0]?.title ||
          errJson?.message;
        throw new Error(detail || `Could not post comment (${res.status})`);
      }

      const createdJson = await res.json().catch(() => null);
      setCommentTexts((prev) => ({ ...prev, [ideaId]: '' }));
      showToast('Discussion posted!');

      // Reload from the backend so the new comment shows with its real id and author.
      await fetchCommentsForIdea(ideaId);

      // Fallback in case Drupal read cache delays visibility of the just-created comment.
      if (createdJson?.data?.id) {
        setCommentsMap((prev) => {
          const existing = prev[ideaId] || [];
          if (existing.some((c) => c.id === createdJson.data.id)) return prev;
          return {
            ...prev,
            [ideaId]: [
              ...existing,
              {
                ...createdJson.data,
                authorName: currentUser?.name || 'Member',
                bodyText: text,
                entityId: ideaId,
              },
            ],
          };
        });
      }
    } catch (err) {
      console.error('Submit comment error:', err);
      toast.error(err.message || 'Could not post comment');
    } finally {
      setCommentSubmitting((prev) => ({ ...prev, [ideaId]: false }));
    }
  }

  // Styles matching the screenshot exactly
  const styles = {
    header: { marginBottom: '24px' },
    title: { fontSize: '28px', fontWeight: '800', color: '#0f172a', margin: '0 0 8px 0' },
    subtitle: { fontSize: '14px', color: '#64748b', margin: 0 },
    toolbar: { display: 'flex', gap: '12px', marginBottom: '24px', flexWrap: 'wrap' },
    searchInput: { width: '100%', boxSizing: 'border-box', padding: '12px 16px', borderRadius: '12px', border: '1px solid #e2e8f0', outline: 'none', background: '#fff' },
    statusSelect: { padding: '12px 16px', borderRadius: '12px', border: '1px solid #e2e8f0', outline: 'none', background: '#fff', cursor: 'pointer', color: '#475569', flex: '0 1 auto', minWidth: '140px' },
    list: { display: 'flex', flexDirection: 'column', gap: '20px' },
    card: { background: '#fff', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '24px', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' },
    cardTop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' },
    badge: (status) => ({
      background: STATUS_COLORS[status]?.bg || '#f1f5f9',
      color: STATUS_COLORS[status]?.color || '#475569',
      border: `1px solid ${STATUS_COLORS[status]?.border || '#e2e8f0'}`,
      padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: '700'
    }),
    authorRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' },
    authorLeft: { display: 'flex', alignItems: 'center', gap: '12px' },
    avatar: { width: '40px', height: '40px', borderRadius: '50%', background: '#f1f5f9', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', color: '#475569', fontSize: '14px' },
    authorName: { margin: 0, fontSize: '15px', fontWeight: '700', color: '#0f172a' },
    authorMeta: { margin: 0, fontSize: '12px', color: '#94a3b8' },
    adminActionWrap: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#94a3b8' },
    adminSelect: { padding: '4px 8px', borderRadius: '6px', border: '1px solid #e2e8f0', outline: 'none', fontSize: '12px', fontWeight: '600', cursor: 'pointer' },
    ideaTitle: { margin: '0 0 10px 0', fontSize: '20px', fontWeight: '800', color: '#0f172a' },
    ideaDesc: { margin: '0 0 20px 0', fontSize: '14px', color: '#475569', lineHeight: 1.6 },
    tagHash: { background: '#f1f5f9', color: '#64748b', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: '600' },
    bottomBar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #f1f5f9', paddingTop: '20px', flexWrap: 'wrap', gap: '8px' },
    btnGroup: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
    upvoteBtn: (active) => ({
      background: active ? '#2563eb' : '#eff6ff',
      color: active ? '#fff' : '#2563eb',
      border: 'none', padding: '8px 16px', borderRadius: '20px', fontSize: '13px', fontWeight: '700',
      display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', transition: 'all 0.2s'
    }),
    discussBtn: {
      background: '#fff', color: '#64748b', border: '1px solid #e2e8f0', padding: '8px 16px', borderRadius: '20px', fontSize: '13px', fontWeight: '600',
      display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', transition: 'all 0.2s'
    },
    patchBtn: { background: '#fef3c7', color: '#d97706', border: 'none', padding: '8px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' },
    deleteBtn: { background: '#fee2e2', color: '#ef4444', border: 'none', padding: '8px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' },
    toast: { position: 'fixed', bottom: '30px', right: '30px', background: '#1e293b', color: '#fff', padding: '14px 24px', borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.2)', zIndex: 2000, fontWeight: 'bold' },
    commentsArea: { marginTop: '20px', background: '#f8fafc', padding: '20px', borderRadius: '12px', border: '1px solid #e2e8f0' },
    commentItem: { display: 'flex', gap: '12px', marginBottom: '16px' },
    commentBubble: { background: '#fff', padding: '12px 16px', borderRadius: '16px', border: '1px solid #e2e8f0', fontSize: '14px', color: '#334155', flex: 1 },
    commentInputWrap: { display: 'flex', gap: '12px', alignItems: 'center', marginTop: '16px' },
    commentInput: { flex: 1, minWidth: 0, padding: '12px 16px', borderRadius: '20px', border: '1px solid #cbd5e1', outline: 'none', fontSize: '14px' },
    commentSubmit: { background: '#3b82f6', color: '#fff', border: 'none', width: '40px', height: '40px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' },
    formError: { background: '#fee2e2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', fontWeight: '600', marginBottom: '14px' }
  };

  return (
    <AppShell>
      {toastMsg && <div style={styles.toast}>{toastMsg}</div>}

      <div style={styles.header}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h1 style={styles.title}>Innovation Hub</h1>
            <p style={styles.subtitle}>Propose, upvote, and collaborate on pioneering initiatives to shape our company culture and technology.</p>
          </div>
          <button
            onClick={() => {
              setFormError('');
              setShowCreateModal(!showCreateModal);
            }}
            style={{
              backgroundColor: C.primary, color: '#ffffff', border: 'none', borderRadius: '12px', padding: '10px 20px',
              fontWeight: '700', fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px',
              boxShadow: '0 4px 14px rgba(99, 102, 241, 0.25)'
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {showCreateModal ? <><X size={14} /> Close Form</> : <><Lightbulb size={16} /> Propose Idea</>}
            </span>
          </button>
        </div>
      </div>

      {showCreateModal && (
        <form onSubmit={handleCreateIdeaSubmit} style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '24px', boxShadow: '0 4px 16px rgba(0,0,0,0.04)', marginBottom: '24px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: '800', marginBottom: '16px', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Rocket size={16} /> Propose a New Innovation Idea
          </h2>

          {formError && (
            <div style={styles.formError}>
              {formError}
            </div>
          )}

          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#475569', marginBottom: '6px' }}>Proposal Title</label>
            <input
              type="text"
              placeholder="e.g. Monthly cross-department innovation hackathon"
              value={newTitle}
              onChange={(e) => {
                setNewTitle(e.target.value);
                if (formError) setFormError('');
              }}
              style={{ width: '100%', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: '#0f172a', outline: 'none', boxSizing: 'border-box' }}
            />
          </div>

          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#475569', marginBottom: '6px' }}>Attach Image</label>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                setNewImage(e.target.files[0]);
                if (formError) setFormError('');
              }}
              style={{ width: '100%', backgroundColor: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: '#0f172a', outline: 'none', boxSizing: 'border-box', cursor: 'pointer' }}
            />
            {newImage && <div style={{ marginTop: '8px', fontSize: '12px', color: C.primary, fontWeight: '600' }}>Image selected: {newImage.name}</div>}
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#475569', marginBottom: '6px' }}>Detailed Description</label>
            <textarea
              placeholder="Host a one-day hackathon every month..."
              value={newDescription}
              onChange={(e) => {
                setNewDescription(e.target.value);
                if (formError) setFormError('');
              }}
              rows={3}
              style={{ width: '100%', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: '#0f172a', outline: 'none', boxSizing: 'border-box' }}
            />
          </div>

          <button type="submit" disabled={submitting} style={{ backgroundColor: submitting ? '#a5b4fc' : C.primary, color: '#ffffff', border: 'none', borderRadius: '10px', padding: '10px 24px', fontWeight: '700', fontSize: '13px', cursor: submitting ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '6px', opacity: submitting ? 0.7 : 1 }}>
            <Rocket size={16} /> {submitting ? 'Submitting...' : 'Submit Proposal'}
          </button>
        </form>
      )}

      <div style={styles.toolbar}>
        <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
          <Search size={16} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
          <input style={{ ...styles.searchInput, paddingLeft: '40px' }} placeholder="Search innovative proposals..." />
        </div>
        <select style={styles.statusSelect}>
          <option>All Statuses</option>
          <option>In Progress</option>
          <option>Under Review</option>
          <option>Rejected</option>
        </select>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#64748b', fontWeight: 'bold' }}>Loading proposals...</div>
      ) : ideas.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#64748b' }}>
          <Lightbulb size={40} color="#cbd5e1" style={{ marginBottom: '12px' }} />
          <h3 style={{ fontSize: '16px', fontWeight: '800', color: '#0f172a', marginBottom: '4px' }}>No Proposals Yet</h3>
          <p style={{ fontSize: '13px', margin: 0 }}>Click "Propose Idea" above to submit the first one.</p>
        </div>
      ) : (
        <div style={styles.list}>
          {ideas.map((idea) => {
            const isLiked = likedIdeas.has(idea.id);
            const status = ideaStatuses[idea.id] || 'New';
            const comments = commentsMap[idea.id] || [];

            const authorName =
              idea.authorName ||
              (typeof idea.author === 'string' ? idea.author : idea.author?.name) ||
              idea.attributes?.authorName ||
              idea.attributes?.author?.name ||
              '';

            const meName = String(currentUser?.name || '').trim().toLowerCase();
            const meUsername = String(currentUser?.username || '').trim().toLowerCase();
            const meUid = currentUser?.uid != null ? String(currentUser.uid) : '';
            const ideaUid = idea.authorUid != null ? String(idea.authorUid) : '';
            const authorLower = String(authorName || '').trim().toLowerCase();
            const isOwnIdea = Boolean(
              (meUid && ideaUid && ideaUid === meUid) ||
              (authorLower && ((meName && authorLower === meName) || (meUsername && authorLower === meUsername)))
            );
            const canDeleteIdea = isAdmin || isOwnIdea;
            const canEditIdea = isAdmin || isOwnIdea;

            const authorRole =
              idea.authorRole ||
              idea.author?.role ||
              idea.attributes?.authorRole ||
              idea.attributes?.author?.role ||
              'Employee';

            const authorInitials =
              authorName
                ?.split(' ')
                .map((name) => name[0])
                .join('')
                .substring(0, 2)
                .toUpperCase() || 'U';

            const bodySnippet =
              idea.attributes?.body?.value?.replace(/(<([^>]+)>)/gi, '') ||
              'No description provided.';

            return (
              <div key={idea.id} style={styles.card}>

                {/* Top Badge */}
                <div style={styles.cardTop}>
                  <Sprout size={20} color="#22c55e" />
                  <div style={styles.badge(status)}>{status}</div>
                </div>

                {/* Author & Admin Action */}
                <div style={styles.authorRow}>
                  <div style={styles.authorLeft}>
                    <div style={styles.avatar}>{authorInitials}</div>
                    <div>
                      <h4 style={styles.authorName}>{authorName || 'Unknown User'}</h4>
                      <p style={styles.authorMeta}>{authorRole}</p>
                    </div>
                  </div>

                  {isAdmin && (
                    <div style={styles.adminActionWrap}>
                      Admin Action:

                      <select
                        style={styles.adminSelect}
                        value={status}
                        onChange={(e) =>
                          handleStatusChange(idea.id, e.target.value)
                        }
                      >
                        <option value="New">New</option>
                        <option value="Under Review">Under Review</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Rejected">Rejected</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Content */}
                {editingIdeaId === idea.id ? (
                  <form onSubmit={(e) => handleSaveIdeaEdit(e, idea)} style={{ marginBottom: '18px' }}>
                    {editError && <div style={styles.formError}>{editError}</div>}
                    <div style={{ marginBottom: '12px' }}>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#475569', marginBottom: '6px' }}>Proposal Title</label>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => {
                          setEditTitle(e.target.value);
                          if (editError) setEditError('');
                        }}
                        disabled={editSaving}
                        style={{ width: '100%', backgroundColor: '#fff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '10px 14px', fontSize: '14px', color: '#0f172a', outline: 'none', boxSizing: 'border-box' }}
                      />
                    </div>
                    <div style={{ marginBottom: '12px' }}>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: '#475569', marginBottom: '6px' }}>Detailed Description</label>
                      <textarea
                        rows={3}
                        value={editDescription}
                        onChange={(e) => {
                          setEditDescription(e.target.value);
                          if (editError) setEditError('');
                        }}
                        disabled={editSaving}
                        style={{ width: '100%', backgroundColor: '#fff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '10px 14px', fontSize: '14px', color: '#0f172a', outline: 'none', boxSizing: 'border-box' }}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="submit"
                        disabled={editSaving}
                        style={{ backgroundColor: C.primary, color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 16px', fontSize: '13px', fontWeight: '700', cursor: editSaving ? 'not-allowed' : 'pointer', opacity: editSaving ? 0.7 : 1 }}
                      >
                        {editSaving ? 'Saving...' : 'Save Changes'}
                      </button>
                      <button
                        type="button"
                        onClick={cancelEditIdea}
                        disabled={editSaving}
                        style={{ backgroundColor: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '8px 16px', fontSize: '13px', fontWeight: '700', cursor: editSaving ? 'not-allowed' : 'pointer' }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <h3 style={styles.ideaTitle}>{idea.attributes?.title}</h3>
                    <p style={styles.ideaDesc}>{bodySnippet}</p>
                  </>
                )}

                {/* Attached Image */}
                {idea.imageUrl && (
                  <div style={{ marginTop: '12px', marginBottom: '16px' }}>
                    <img src={idea.imageUrl} alt="Attached idea" style={{ maxWidth: '100%', maxHeight: '350px', borderRadius: '12px', objectFit: 'cover', border: '1px solid #e2e8f0' }} />
                  </div>
                )}

                {/* Bottom Actions */}
                <div style={styles.bottomBar}>

                  {/* Employee + Admin can see these */}
                  <div style={styles.btnGroup}>

                    <button
                      style={styles.upvoteBtn(isLiked)}
                      onClick={() => handleLike(idea.id)}
                    >
                      <Icons.UpArrow />
                      {likeCounts[idea.id] || 0} Upvotes
                    </button>

                    <button
                      style={styles.discussBtn}
                      onClick={() => toggleDiscussion(idea.id)}
                    >
                      <Icons.MessageCircle />
                      {comments.length} Discussion
                    </button>

                  </div>

                  {/* Owner or Admin Edit / DELETE */}
                  {(canEditIdea || canDeleteIdea) && (
                    <div style={styles.btnGroup}>

                      {canEditIdea && (
                        <button
                          style={styles.patchBtn}
                          onClick={() =>
                            editingIdeaId === idea.id ? cancelEditIdea() : startEditIdea(idea)
                          }
                        >
                          <Icons.Pen />
                          {editingIdeaId === idea.id ? 'Cancel' : 'Edit'}
                        </button>
                      )}

                      {canDeleteIdea && (
                        <button
                          style={styles.deleteBtn}
                          onClick={() => handleDeleteIdea(idea.id)}
                        >
                          <Icons.Trash />
                          DELETE
                        </button>
                      )}

                    </div>
                  )}

                </div>

                {/* Expandable Discussion Section */}
                {openDiscussions.has(idea.id) && (
                  <div style={styles.commentsArea}>

                    {comments.length === 0 ? (
                      <div style={{ color: '#94a3b8', fontSize: '13px', fontStyle: 'italic', marginBottom: '10px' }}>No discussions yet. Start the conversation!</div>
                    ) : (
                      comments.map((c) => {
                        const cAuthor = c.authorName || 'Member';
                        const cInitials = cAuthor
                          .split(' ')
                          .map((part) => part[0])
                          .join('')
                          .substring(0, 2)
                          .toUpperCase() || 'U';
                        const cBody =
                          c.bodyText ??
                          (c.attributes?.field_comment_body?.value || c.attributes?.comment_body?.value || '').replace(/(<([^>]+)>)/gi, '');
                        return (
                          <div key={c.id} style={styles.commentItem}>
                            <div style={{ ...styles.avatar, width: '32px', height: '32px', fontSize: '12px' }}>{cInitials}</div>
                            <div style={styles.commentBubble}>
                              <strong style={{ display: 'block', marginBottom: '4px', color: '#0f172a' }}>{cAuthor}</strong>
                              {cBody}
                            </div>
                          </div>
                        );
                      })
                    )}

                    <form onSubmit={(e) => submitComment(e, idea.id)} style={styles.commentInputWrap}>
                      <div style={{ ...styles.avatar, width: '32px', height: '32px', fontSize: '12px' }}>
                        {(currentUser?.name || 'M').trim().charAt(0).toUpperCase() || 'M'}
                      </div>
                      <input
                        style={styles.commentInput}
                        placeholder="Join the discussion..."
                        value={commentTexts[idea.id] || ''}
                        onChange={(e) => setCommentTexts((prev) => ({ ...prev, [idea.id]: e.target.value }))}
                        disabled={!!commentSubmitting[idea.id]}
                      />
                      <button
                        type="submit"
                        disabled={!!commentSubmitting[idea.id]}
                        style={{ ...styles.commentSubmit, opacity: commentSubmitting[idea.id] ? 0.6 : 1 }}
                      >
                        <Icons.Send />
                      </button>
                    </form>
                  </div>
                )}

              </div>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}