'use client';

import React, { useEffect, useState } from 'react';
import AppShell from '../../../components/Appshell';
import { useRouter } from 'next/navigation';
import { ThumbsUp, Image as ImageIcon, Send, Users, Trash2, Globe, Lock, LockOpen, Eye, Settings, ArrowLeft, Check, X, CornerDownRight, LogOut, Pencil, UserPlus, UserCheck, Camera } from 'lucide-react';
import useResponsive from '../../../lib/useResponsive';
import { C, S, P } from '../../../lib/theme';
import { getApiUrl } from '../../../lib/config';
import { fetchCurrentSessionUser, avatarProxyUrl } from '../../../lib/session';
import { fileToCompressedDataUrl } from '../../../lib/imageProcess';
import { isAdminPortalRole } from '../../../lib/authRole';
import { sendNotification, resolveGroupOwnerRecipient, isSameNotificationUser } from '../../../lib/notifications';
import { followUser, matchesFollowRow } from '../../../lib/drupalFollow';
import { notifyMentionedUsers, renderMentionText } from '../../../lib/mentions';
import MentionInput from '../../../components/MentionInput';
import {
  assertAuthenticated,
  ensurePostVideoField,
  friendlyMediaError,
  isVideoFile,
  uploadPostBinary,
} from '../../../lib/postMedia';
import { isPostOwner, isCommentOwner, patchPostText, deletePostEntity, deleteCommentEntity, removeCommentTreeFromList } from '../../../lib/postCrud';
import MediaUploadModal from '../../../components/MediaUploadModal';
import PostLikesModal from '../../../components/PostLikesModal';
import ConfirmDialog from '../../../components/ConfirmDialog';

// getApiUrl() resolved per request

const REJOIN_KEY = 'rejoin_cooldowns';
const REJOIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function readRejoinCooldowns() {
  try {
    return JSON.parse(localStorage.getItem(REJOIN_KEY)) || {};
  } catch (err) {
    return {};
  }
}

function writeRejoinCooldowns(map) {
  try {
    localStorage.setItem(REJOIN_KEY, JSON.stringify(map));
  } catch (err) {
    console.error('REJOIN COOLDOWN SAVE ERROR:', err);
  }
}

function persistRejoin(groupId) {
  const map = readRejoinCooldowns();
  map[String(groupId)] = Date.now();
  writeRejoinCooldowns(map);
}

function getRejoinSecondsLeft(groupId) {
  const map = readRejoinCooldowns();
  const leftAt = map[String(groupId)];
  if (!leftAt) return 0;
  const remainingMs = REJOIN_COOLDOWN_MS - (Date.now() - leftAt);
  if (remainingMs <= 0) {
    delete map[String(groupId)];
    writeRejoinCooldowns(map);
    return 0;
  }
  return Math.ceil(remainingMs / 1000);
}

function formatCooldown(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}h ${m}m ${s}s`;
}

function getAccessType(groupInfo) {
  if (!groupInfo) return 'public';
  if (groupInfo.accessType === 'secret') return 'secret';
  const vis = String(groupInfo.attributes?.field_flexible_group_visibility || '').toLowerCase();
  if (vis === 'members') return 'secret';
  if (groupInfo.groupType === 'secret_group') return 'secret';
  return 'public';
}

function isSecretCommunity(groupInfo) {
  return getAccessType(groupInfo) === 'secret';
}

const TYPES = [
  'public_group',
  'open_group',
  'closed_group',
  'secret_group',
  'flexible_group',
];

const GROUP_TYPES = {
  public_group:   { label: 'Public',   icon: 'Users',   description: 'Anyone can view and join.' },
  open_group:     { label: 'Open',     icon: 'Unlock',  description: 'Visible to everyone; joining is generally open.' },
  closed_group:   { label: 'Closed',   icon: 'Lock',    description: 'Visible, but joining requires approval.' },
  secret_group:   { label: 'Secret',   icon: 'EyeOff',  description: 'Hidden from users who are not members.' },
  flexible_group: { label: 'Flexible', icon: 'Settings', description: 'Custom membership rules configured in Drupal.' },
};

function nestCommunityComments(flat = []) {
  const byId = {};
  flat.forEach((c) => {
    byId[c.id] = { ...c, replies: [] };
  });
  const roots = [];
  flat.forEach((c) => {
    const node = byId[c.id];
    const parentId = c.parentId || c.relationships?.pid?.data?.id;
    if (parentId && byId[parentId]) {
      byId[parentId].replies.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

// Component to securely fetch private images with credentials
function AuthenticatedImage({ url, alt, style }) {
  const [imgSrc, setImgSrc] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!url) return;

    fetch(url, { credentials: 'include' })
      .then(res => {
        if (!res.ok) throw new Error('Image fetch failed');
        return res.blob();
      })
      .then(blob => {
        setImgSrc(URL.createObjectURL(blob));
      })
      .catch(err => setError(true));
  }, [url]);

  if (error) return <div style={{ ...style, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0ebff', color: C.muted }}>Image Unavailable</div>;
  if (!imgSrc) return <div style={{ ...style, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0ebff' }}>Loading image...</div>;
  return <img src={imgSrc} alt={alt} style={style} />;
}
const renderContentWithTags = (content) => renderMentionText(content, { color: '#6d28d9' });


export default function CommunityPage({ params }) {
  const { id } = params;
  const router = useRouter();
  const { isMobile } = useResponsive();

  const [postText, setPostText] = useState('');
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [showMediaModal, setShowMediaModal] = useState(false);

  const [posts, setPosts] = useState([]);
  const [imagesMap, setImagesMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [commentTexts, setCommentTexts] = useState({});
  const [likedPosts, setLikedPosts] = useState(new Set());
  const [likeCounts, setLikeCounts] = useState({});
  const [likeUsersMap, setLikeUsersMap] = useState({});
  const [likesModal, setLikesModal] = useState(null);
  const [groupInfo, setGroupInfo] = useState(null);
  const [memberCount, setMemberCount] = useState(0);
  const [commentsMap, setCommentsMap] = useState({});
  const [likedAnimationPostId, setLikedAnimationPostId] = useState(null);
  const [replyTo, setReplyTo] = useState(null); // { postId, commentId, author }
  const [editPostId, setEditPostId] = useState(null);
  const [editPostText, setEditPostText] = useState('');

  // Admin / Membership states
  const [isAdmin, setIsAdmin] = useState(false);
  const [sessionUser, setSessionUser] = useState(null);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [pendingMembers, setPendingMembers] = useState([]);
  const [activeMembers, setActiveMembers] = useState([]);
  const [isCurrentUserMember, setIsCurrentUserMember] = useState(false);
  const [isJoinPending, setIsJoinPending] = useState(false);
  const [joining, setJoining] = useState(false);
  const [addMemberName, setAddMemberName] = useState('');
  const [selectedUserToAdd, setSelectedUserToAdd] = useState(null);
  const [availableUsers, setAvailableUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [leavingGroup, setLeavingGroup] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deletingContent, setDeletingContent] = useState(false);
  const [followRows, setFollowRows] = useState([]);
  const [requestsSent, setRequestsSent] = useState([]);
  const [followMe, setFollowMe] = useState(null);
  const [busyFollowMemberKey, setBusyFollowMemberKey] = useState(null);
  const [groupProfileImage, setGroupProfileImage] = useState('');
  const [updatingGroupImage, setUpdatingGroupImage] = useState(false);

  useEffect(() => {
    async function loadCommunity() {
      try {
        const me = await fetchCurrentSessionUser();
        let adminUser = false;

        if (me?.authenticated) {
          setSessionUser(me);
          adminUser =
            isAdminPortalRole(me.role, me.name) ||
            (me.name || '').toLowerCase() === 'admin';
          setIsAdmin(adminUser);
        }

        const info = await fetchGroupInfo();
        if (!info) return;

        const membership = await fetchMembersData(info.groupType, id, me);
        const canViewPosts =
          !isSecretCommunity(info) || membership.isMember || adminUser;
        if (canViewPosts) {
          await fetchPosts(me);
        } else {
          setPosts([]);
          setLoading(false);
        }
      } catch (err) {
        console.error('Community loading error:', err);
        setIsAdmin(false);
      }
    }

    loadCommunity();
  }, [id]);

  useEffect(() => {
    if (!groupInfo || !sessionUser) return;
    fetchMembersData(groupInfo.groupType || 'flexible_group', id, sessionUser);
  }, [groupInfo, sessionUser, id]);

  async function loadCommunityFollowState() {
    try {
      const res = await fetch(`${getApiUrl()}/follow_proxy.php`, {
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (!json) return;
      setFollowRows(Array.isArray(json.data) ? json.data : []);
      setRequestsSent(Array.isArray(json.requests_sent) ? json.requests_sent : []);
      if (json.current_user) setFollowMe(json.current_user);
    } catch (_) {
      // Non-fatal; keep existing follow state.
    }
  }

  useEffect(() => {
    if (!showMembersModal) return;
    loadCommunityFollowState();
    const onFollowUpdated = () => loadCommunityFollowState();
    if (typeof window !== 'undefined') {
      window.addEventListener('btl:follow-updated', onFollowUpdated);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('btl:follow-updated', onFollowUpdated);
      }
    };
  }, [showMembersModal]);

  useEffect(() => {
    if (!showMembersModal || !canManageMembers) return;
    if (availableUsers.length === 0 && !usersLoading) {
      fetchAvailableUsers();
    }
  }, [showMembersModal, isAdmin, groupInfo, sessionUser]);

  // Block normal users from opening a Closed Group
  useEffect(() => {
    if (!groupInfo) {
      return;
    }

    const isClosedGroup = groupInfo.groupType === 'closed_group';

    if (isClosedGroup && !isAdmin) {
      router.replace('/communities');
    }
  }, [groupInfo, isAdmin, router]);

  async function fetchGroupInfo() {
    for (const type of TYPES) {
      try {
        const res = await fetch(`${getApiUrl()}/jsonapi/group/${type}/${id}?include=uid`, { credentials: 'include' });
        if (res.ok) {
          const json = await res.json();
          if (json.data) {
            const accessType = getAccessType({ ...json.data, groupType: type });
            const ownerUuid = json.data?.relationships?.uid?.data?.id || '';
            const ownerRelUid = json.data?.relationships?.uid?.data?.meta?.drupal_internal__target_id ?? null;
            const includedUsers = Array.isArray(json.included) ? json.included : [];
            const ownerEntity = includedUsers.find(
              (inc) => inc?.type === 'user--user' && (!ownerUuid || String(inc.id).toLowerCase() === String(ownerUuid).toLowerCase())
            );
            const ownerUid =
              ownerRelUid ??
              ownerEntity?.attributes?.drupal_internal__uid ??
              ownerEntity?.attributes?.drupal_internal_uid ??
              null;
            const ownerAccountName = ownerEntity?.attributes?.name || '';
            const ownerName = ownerEntity?.attributes?.display_name || ownerAccountName || '';
            const info = {
              ...json.data,
              groupType: type,
              accessType,
              ownerUid,
              ownerUuid,
              ownerAccountName,
              ownerName,
            };
            setGroupInfo(info);
            fetch(`${getApiUrl()}/groups_proxy.php?action=group_image&id=${encodeURIComponent(id)}`, {
              credentials: 'include',
              cache: 'no-store',
              headers: { Accept: 'application/json' },
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((imgJson) => {
                if (imgJson && typeof imgJson.profile_image === 'string') {
                  setGroupProfileImage(imgJson.profile_image);
                } else {
                  setGroupProfileImage('');
                }
              })
              .catch(() => {});
            fetchMemberCount(type, id);
            return info;
          }
        }
      } catch (err) { /* try next type */ }
    }
    return null;
  }

  async function fetchMemberCount(type, groupId) {
    try {
      // Use gid.id to filter memberships by the correct group ID
      const res = await fetch(`${getApiUrl()}/jsonapi/group_content/${type}-group_membership?filter[gid.id]=${groupId}`, { credentials: 'include' });
      if (res.ok) {
        const json = await res.json();
        // Use meta count if available, otherwise array length
        const count = json.meta?.count || (json.data ? json.data.length : 0);
        setMemberCount(count);
      }
    } catch (err) { }
  }

  async function fetchMembersData(type = 'flexible_group', groupId = id, user = sessionUser) {
    try {
      const res = await fetch(`${getApiUrl()}/jsonapi/group_content/${type}-group_membership?filter[gid.id]=${encodeURIComponent(groupId)}&include=entity_id&page[limit]=500`, {
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/vnd.api+json' },
      });
      const members = [];
      if (res.ok) {
        const json = await res.json();
        const localUsers = {};
        (json.included || []).forEach(inc => {
          if (inc.type === 'user--user') {
            localUsers[inc.id] = {
              name: inc.attributes?.display_name || inc.attributes?.name || '',
              username: inc.attributes?.name || '',
              uid: inc.attributes?.drupal_internal__uid ?? inc.attributes?.drupal_internal_uid ?? null,
            };
          }
        });
        (json.data || []).forEach(m => {
          const rel = m.relationships?.entity_id?.data;
          const userUuid = rel?.id || '';
          const membershipId = m.id || '';
          const incUser = localUsers[userUuid] || {};
          const name = incUser.name || m.attributes?.field_member_name || m.attributes?.name;
          if (!name && !membershipId) return;
          members.push({
            id: membershipId,
            userUuid,
            uid: incUser.uid ?? rel?.meta?.drupal_internal__target_id ?? null,
            username: incUser.username || '',
            name: (name || 'Unnamed Member').trim(),
            role: 'Member',
          });
        });
      }
      setActiveMembers(members);
      setMemberCount(members.length);

      const meName = (user?.name || '').trim().toLowerCase();
      const meUuid = (user?.uuid || '').trim().toLowerCase();
      const isMemberNow = members.some(m =>
        (meUuid && m.userUuid && m.userUuid.toLowerCase() === meUuid) ||
        (meName && String(m.name || '').trim().toLowerCase() === meName)
      );
      setIsCurrentUserMember(isMemberNow);

      const pending = [];
      let isPending = false;
      try {
        const actor = encodeURIComponent((user?.name || 'admin') || '');
        const pendingRes = await fetch(`${getApiUrl()}/groups_proxy.php?action=pending_join_requests&id=${encodeURIComponent(groupId)}&actor=${actor}`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (pendingRes.ok) {
          const pendingJson = await pendingRes.json();
          (pendingJson.data || []).forEach(r => {
            const reqUuid = String(r.user_uuid || '').toLowerCase();
            const reqName = String(r.username || '').trim().toLowerCase();
            if (
              (meUuid && reqUuid && reqUuid === meUuid) ||
              (meName && reqName && reqName === meName)
            ) {
              isPending = true;
            }
            pending.push({
              id: String(r.request_id ?? r.user_uuid ?? ''),
              name: (r.username || 'Unnamed Member').trim(),
              uuid: r.user_uuid || '',
            });
          });
        }
      } catch (pendingErr) {
        console.error('fetch pending join requests error:', pendingErr);
      }
      setPendingMembers(pending);
      setIsJoinPending(isPending);
      setMemberCount(members.length);
      return { isMember: isMemberNow, isPending, members, pending };
    } catch (err) {
      console.error('fetchMembersData error:', err);
      setPendingMembers([]);
      setActiveMembers([]);
      setIsCurrentUserMember(false);
      setIsJoinPending(false);
      return { isMember: false, isPending: false, members: [], pending: [] };
    }
  }

  async function handleApproveMember(memberId) {
    const member = pendingMembers.find((m) => m.id === memberId);
    setPendingMembers(prev => prev.filter(m => m.id !== memberId));
    setActiveMembers(prev => [...prev, { id: memberId, name: member?.name || memberId, role: 'Member' }]);
    setMemberCount(prev => prev + 1);
    const actor = encodeURIComponent((sessionUser?.name || 'admin') || '');
    const username = encodeURIComponent(member?.name || memberId) || '';
    try {
      const response = await fetch(`${getApiUrl()}/groups_proxy.php?action=approve_join_request&id=${encodeURIComponent(id)}&username=${username}&actor=${actor}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id, username: member?.name || memberId, actor: sessionUser?.name || 'admin' })
      });
      if (response.ok) {
        showToast('Member approved successfully!');
        const groupTitle = groupInfo?.attributes?.label || 'the community';
        const recipient = member?.name || '';
        if (recipient) {
          sendNotification('group_member_approved', `Your request to join "${groupTitle}" was approved`, recipient);
        }
      } else {
        if (member) setPendingMembers(prev => [...prev, member]);
        setActiveMembers(prev => prev.filter(m => m.id !== memberId));
        setMemberCount(prev => Math.max(0, prev - 1));
        const errJson = await response.json().catch(() => null);
        showToast(errJson?.errors?.[0]?.detail || errJson?.errors?.[0]?.title || 'Could not approve member on server');
      }
    } catch (err) {
      if (member) setPendingMembers(prev => [...prev, member]);
      setActiveMembers(prev => prev.filter(m => m.id !== memberId));
      setMemberCount(prev => Math.max(0, prev - 1));
      showToast('Could not approve member on server');
    }
  }

  async function handleRejectMember(memberId) {
    const member = pendingMembers.find((m) => m.id === memberId);
    setPendingMembers(prev => prev.filter(m => m.id !== memberId));
    setMemberCount(prev => Math.max(0, prev - 1));
    const actor = encodeURIComponent((sessionUser?.name || 'admin') || '');
    const username = encodeURIComponent(member?.name || memberId) || '';
    try {
      const response = await fetch(`${getApiUrl()}/groups_proxy.php?action=reject_join_request&id=${encodeURIComponent(id)}&username=${username}&actor=${actor}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id, username: member?.name || memberId, actor: sessionUser?.name || 'admin' })
      });
      if (response.ok) {
        showToast('Request rejected.');
        const groupTitle = groupInfo?.attributes?.label || 'the community';
        const recipient = member?.name || '';
        if (recipient) {
          sendNotification('group_member_rejected', `Your request to join "${groupTitle}" was declined`, recipient);
        }
      } else {
        if (member) setPendingMembers(prev => [...prev, member]);
        setMemberCount(prev => prev + 1);
        const errJson = await response.json().catch(() => null);
        showToast(errJson?.errors?.[0]?.detail || errJson?.errors?.[0]?.title || 'Could not reject member on server');
      }
    } catch (err) {
      if (member) setPendingMembers(prev => [...prev, member]);
      setMemberCount(prev => prev + 1);
      showToast('Could not reject member on server');
    }
  }

  async function fetchAvailableUsers() {
    setUsersLoading(true);
    try {
      let rows = [];
      const proxyRes = await fetch(`${getApiUrl()}/users_proxy.php`, {
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      }).catch(() => null);
      if (proxyRes?.ok) {
        const pj = await proxyRes.json().catch(() => ({}));
        rows = Array.isArray(pj?.data) ? pj.data : [];
      }
      if (rows.length === 0) {
        const jsonRes = await fetch(`${getApiUrl()}/jsonapi/user/user?page[limit]=200`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/vnd.api+json' },
        }).catch(() => null);
        if (jsonRes?.ok) {
          const jj = await jsonRes.json().catch(() => ({}));
          rows = Array.isArray(jj?.data) ? jj.data : [];
        }
      }
      const mapped = rows
        .map((u) => {
          const attrs = u.attributes || u || {};
          const uuid = u.id || attrs.uuid || '';
          const uid = attrs.drupal_internal__uid ?? attrs.drupal_internal_uid ?? null;
          const username = String(attrs.username || attrs.name || '').trim();
          const displayName = String(attrs.display_name || attrs.name || username || '').trim();
          const mail = String(attrs.mail || '').trim();
          const active = attrs.status !== false && attrs.status !== 0 && attrs.status !== '0';
          return { uuid, uid, username, name: displayName || username, mail, active };
        })
        .filter((u) => u.uuid && u.name && u.active)
        .sort((a, b) => a.name.localeCompare(b.name));
      setAvailableUsers(mapped);
    } catch (err) {
      console.error('Load users for Add Member error:', err);
    } finally {
      setUsersLoading(false);
    }
  }

  async function handleAddMember(userOverride = null) {
    const picked = userOverride && userOverride.uuid ? userOverride : selectedUserToAdd;
    const nameToAdd = String(picked?.name || picked?.username || addMemberName || '').trim();
    if (!nameToAdd && !picked?.uuid) {
      showToast('Select or enter a member name to add.');
      return;
    }

    const alreadyMember = activeMembers.some((m) =>
      (picked?.uuid && m.userUuid && m.userUuid.toLowerCase() === picked.uuid.toLowerCase()) ||
      (nameToAdd && String(m.name || '').trim().toLowerCase() === nameToAdd.toLowerCase())
    );
    if (alreadyMember) {
      showToast('That user is already a member.');
      return;
    }

    setAddingMember(true);
    try {
      let userUuid = picked?.uuid || '';
      let userUid = picked?.uid ?? null;
      let targetUsername = picked?.username || '';
      let userName = picked?.name || picked?.username || nameToAdd;

      if (!userUuid || !userUid) {
        const localMatch = availableUsers.find((u) =>
          (userUuid && u.uuid === userUuid) ||
          u.username.toLowerCase() === nameToAdd.toLowerCase() ||
          u.name.toLowerCase() === nameToAdd.toLowerCase()
        );
        if (localMatch) {
          userUuid = localMatch.uuid;
          userUid = localMatch.uid ?? userUid;
          targetUsername = localMatch.username || targetUsername;
          userName = localMatch.name;
        }
      }

      if (!userUuid) {
        const lookup = await fetch(`${getApiUrl()}/jsonapi/user/user?filter[name]=${encodeURIComponent(nameToAdd)}`, {
          credentials: 'include',
          headers: { Accept: 'application/vnd.api+json' },
        });
        if (lookup.ok) {
          const j = await lookup.json();
          const match = (j.data || []).find(u =>
            String(u.attributes?.name || '').toLowerCase() === nameToAdd.toLowerCase()
          ) || (j.data || [])[0];
          if (match) {
            userUuid = match.id || '';
            userUid = match.attributes?.drupal_internal__uid ?? match.attributes?.drupal_internal_uid ?? userUid;
            targetUsername = match.attributes?.name || targetUsername;
            userName = match.attributes?.display_name || match.attributes?.name || nameToAdd;
          }
        }
      }

      if (!userUuid) {
        showToast(`User "${nameToAdd}" not found.`);
        setAddingMember(false);
        return;
      }

      const body = {
        data: {
          type: 'group_content--flexible_group-group_membership',
          relationships: {
            gid: { data: { type: 'group--flexible_group', id } },
            entity_id: { data: { type: 'user--user', id: userUuid } },
          },
        },
      };

      const csrfToken = await getCsrfToken();
      const res = await fetch(`${getApiUrl()}/groups_proxy.php?action=add_member`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          Accept: 'application/vnd.api+json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          ...body,
          actor: sessionUser?.username || sessionUser?.name || '',
        }),
      });

      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        let detail = `Could not add member (${res.status}).`;
        try {
          const j = JSON.parse(txt);
          detail = j?.errors?.[0]?.detail || j?.message || detail;
        } catch (e) { }
        showToast(detail);
        setAddingMember(false);
        return;
      }

      const result = await res.json().catch(() => ({}));
      if (result.pending) {
        showToast(`${userName} still needs approval — unexpected pending state.`);
        await fetchMembersData(groupInfo?.groupType || 'flexible_group', id, sessionUser);
        setAddingMember(false);
        return;
      }

      setActiveMembers(prev => [...prev, { id: userUuid, userUuid, name: userName, role: 'Member' }]);
      setMemberCount(prev => prev + 1);
      setAddMemberName('');
      setSelectedUserToAdd(null);
      showToast(`Added ${userName} to the community.`);

      const recipient = userUid || targetUsername || '';
      if (recipient && String(userUid || '') !== String(sessionUser?.uid || '')) {
        const groupTitle = groupInfo?.attributes?.label || 'the community';
        const actorLabel = sessionUser?.name || sessionUser?.username || 'Someone';
        sendNotification(
          'group_member_added',
          `${actorLabel} added you to the community "${groupTitle}"`,
          recipient
        );
      }

      await fetchMembersData(groupInfo?.groupType || 'flexible_group', id, sessionUser);
    } catch (err) {
      console.error('Add member error:', err);
      showToast('Could not add member.');
    } finally {
      setAddingMember(false);
    }
  }

  async function joinCommunity() {
    if (!sessionUser) {
      showToast('Please log in first.');
      return;
    }

    const secondsLeft = getRejoinSecondsLeft(id);
    if (secondsLeft > 0) {
      showToast(`You left this community recently. You can rejoin in ${formatCooldown(secondsLeft)}.`);
      return;
    }

    const userUuid = (sessionUser.uuid || '').trim();
    if (!userUuid) {
      showToast('Could not identify current user.');
      return;
    }

    const secret = isSecretCommunity(groupInfo);
    setJoining(true);
    showToast(secret ? 'Sending join request...' : 'Joining...');

    try {
      const csrfToken = await getCsrfToken();
      const body = {
        data: {
          type: 'group_content--flexible_group-group_membership',
          relationships: {
            gid: { data: { type: 'group--flexible_group', id } },
            entity_id: { data: { type: 'user--user', id: userUuid } },
          },
        },
      };

      const response = await fetch(`${getApiUrl()}/groups_proxy.php?action=join_group`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          Accept: 'application/vnd.api+json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        const groupTitle = groupInfo?.attributes?.label || 'the community';
        const actorLabel = sessionUser?.name || sessionUser?.username || 'Someone';
        const ownerRecipient = await resolveGroupOwnerRecipient(groupInfo);
        if (ownerRecipient && !isSameNotificationUser(ownerRecipient, sessionUser)) {
          await sendNotification(
            secret ? 'group_join_request' : 'group_member_joined',
            secret
              ? `${actorLabel} requested to join "${groupTitle}"`
              : `${actorLabel} joined "${groupTitle}"`,
            ownerRecipient.uid || ownerRecipient.username || ownerRecipient.name
          );
        }
        if (secret) {
          setIsJoinPending(true);
          showToast('Request sent! Waiting for admin approval...');
        } else {
          setIsCurrentUserMember(true);
          setIsJoinPending(false);
          await fetchMembersData(groupInfo?.groupType || 'flexible_group', id, sessionUser);
          await fetchPosts();
          showToast('Joined successfully!');
        }
      } else {
        const errorJson = await response.json().catch(() => null);
        showToast(errorJson?.errors?.[0]?.detail || `Join failed (${response.status})`);
      }
    } catch (err) {
      console.error('Join community error:', err);
      showToast(err.message || 'Unable to join community.');
    } finally {
      setJoining(false);
    }
  }

  // Leave/Exit the group for the currently logged-in user only
  function leaveCommunity() {
    if (!sessionUser) {
      showToast('Please log in first.');
      return;
    }
    const meName = (sessionUser.name || sessionUser.username || '').trim();
    if (!meName && !sessionUser.uid && !sessionUser.uuid) {
      showToast('Could not identify current user.');
      return;
    }
    setShowLeaveConfirm(true);
  }

  async function confirmLeaveCommunity() {
    if (!sessionUser || leavingGroup) return;
    const meName = (sessionUser.username || sessionUser.name || '').trim();
    setLeavingGroup(true);
    try {
      const csrfToken = await getCsrfToken();
      const url =
        `${getApiUrl()}/groups_proxy.php?action=leave_group` +
        `&id=${encodeURIComponent(id)}` +
        `&username=${encodeURIComponent(meName)}`;

      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          action: 'leave_group',
          id,
          username: meName,
          uid: sessionUser.uid ?? null,
          user_uuid: sessionUser.uuid || '',
        }),
      });

      const text = await res.text();
      let result = null;
      try { result = JSON.parse(text); } catch (e) { /* */ }

      if (res.ok && (result?.left === true || result?.success === true)) {
        const groupTitle = result?.group_title || groupInfo?.attributes?.label || 'the community';
        const actorLabel = sessionUser?.name || sessionUser?.username || meName || 'A member';
        const ownerRecipient = await resolveGroupOwnerRecipient(groupInfo, result);
        if (ownerRecipient && !isSameNotificationUser(ownerRecipient, sessionUser)) {
          await sendNotification(
            'group_member_left',
            `${actorLabel} exited "${groupTitle}"`,
            ownerRecipient.uid || ownerRecipient.username || ownerRecipient.name
          );
        }

        setIsCurrentUserMember(false);
        setIsJoinPending(false);
        setActiveMembers(prev =>
          prev.filter(m =>
            String(m.userUuid || '').toLowerCase() !== String(sessionUser.uuid || '').toLowerCase() &&
            String(m.name || '').trim().toLowerCase() !== meName.toLowerCase()
          )
        );
        setMemberCount(prev => (typeof result?.memberCount === 'number' ? result.memberCount : Math.max(0, prev - 1)));
        persistRejoin(id);
        if (isSecretCommunity(groupInfo)) {
          setPosts([]);
        }
        setShowLeaveConfirm(false);
        showToast('You left the community.');
      } else {
        const detail =
          result?.errors?.[0]?.detail ||
          result?.message ||
          `Leave failed (${res.status})`;
        showToast(detail);
      }
    } catch (err) {
      console.error('Leave community error:', err);
      showToast('Could not leave the community.');
    } finally {
      setLeavingGroup(false);
    }
  }

  async function deleteCommunity() {
    if (!sessionUser) {
      showToast('Please log in first.');
      return;
    }

    const confirmed = window.confirm(
      `Delete this community permanently? This cannot be undone.`
    );
    if (!confirmed) return;

    let csrfToken = '';
    try {
      const csrfRes = await fetch(TOKEN_URL, { credentials: 'include' });
      csrfToken = csrfRes.ok ? (await csrfRes.text()).trim() : '';
    } catch (e) { }

    const username = (sessionUser.name || '').trim();

    try {
      const url =
        `${getApiUrl()}/groups_proxy.php?action=delete_group` +
        `&id=${encodeURIComponent(id)}` +
        `&username=${encodeURIComponent(username)}`;

      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        },
        body: JSON.stringify({
          action: 'delete_group',
          id,
          username,
        }),
      });

      const text = await res.text();
      let result = null;
      try {
        result = JSON.parse(text);
      } catch (e) { }

      if (!res.ok) {
        const detail =
          result?.errors?.[0]?.detail ||
          result?.errors?.[0]?.title ||
          result?.message ||
          text ||
          `Delete failed (${res.status})`;
        throw new Error(detail);
      }

      if (result?.deleted !== true) {
        throw new Error(result?.message || 'Backend did not delete the community.');
      }

      showToast('Community deleted successfully.');
      router.replace('/communities');
    } catch (err) {
      console.error('Delete community error:', err);
      showToast(err.message || 'Could not delete the community.');
    }
  }

  const showToast = (msg) => { setToastMsg(msg); setTimeout(() => setToastMsg(''), 3000); };

  async function getCsrfToken() {
    const res = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include', cache: 'no-store' });
    if (!res.ok) throw new Error('Could not fetch CSRF token');
    return res.text();
  }

  async function fetchPosts(userOverride = null) {
    setLoading(true);
    try {
      // Fetch both text posts (post--post only supports user_id include) and photo posts for this group.
      const groupFilter = encodeURIComponent(id);
      const [postRes, photoRes, likesRes] = await Promise.all([
        fetch(`${getApiUrl()}/jsonapi/post/post?filter[field_recipient_group.id]=${groupFilter}&include=user_id&sort=-created&page[limit]=100`, {
          headers: { Accept: 'application/vnd.api+json' },
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch(`${getApiUrl()}/jsonapi/post/photo?filter[field_recipient_group.id]=${groupFilter}&include=field_post_image,field_post_video,user_id&sort=-created&page[limit]=100`, {
          headers: { Accept: 'application/vnd.api+json' },
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch(`${getApiUrl()}/likes_proxy.php`, { credentials: 'include', cache: 'no-store' })
      ]);

      let allPosts = [];
      let includedFiles = [];

      if (postRes.ok) {
        const json = await postRes.json();
        allPosts = [...allPosts, ...(json.data || [])];
        if (json.included) includedFiles = [...includedFiles, ...json.included];
      }
      if (photoRes.ok) {
        const json = await photoRes.json();
        allPosts = [...allPosts, ...(json.data || [])];
        if (json.included) includedFiles = [...includedFiles, ...json.included];
      }

      // Sort newest first
      allPosts.sort((a, b) => new Date(b.attributes.created) - new Date(a.attributes.created));
      setPosts(allPosts);

      // Map file IDs to URLs and user IDs to names
      const fileMap = {};
      const localUsers = {};
      includedFiles.forEach(f => {
        if (f.type === 'file--file' && f.id) {
          fileMap[f.id] = `${getApiUrl()}/post_image.php?file_id=${encodeURIComponent(f.id)}`;
        }
        if (f.type === 'user--user') {
          localUsers[f.id] = f.attributes?.display_name || f.attributes?.name || 'Community Member';
        }
      });
      setImagesMap(fileMap);

      const postsWithAuthor = allPosts.map(p => {
        const uid = p.relationships?.user_id?.data?.id;
        const authorName = uid ? localUsers[uid] : 'Community Member';
        return {
          ...p,
          authorName,
          authorUuid: uid || null,
        };
      });
      setPosts(postsWithAuthor);

      // Parse likes count map and user likes state
      const currentLoggedUser =
        userOverride?.username ||
        userOverride?.name ||
        sessionUser?.username ||
        sessionUser?.name ||
        'admin';

      let likesCountMap = {};
      const nextLikeUsers = {};
      const userLikedSet = new Set();
      if (likesRes.ok) {
        const likesJson = await likesRes.json();
        if (likesJson.data) {
          likesJson.data.forEach(like => {
            const postId = like.relationships?.entity_id?.data?.id;
            if (postId) {
              likesCountMap[postId] = (likesCountMap[postId] || 0) + 1;
              const likeUser = String(like.attributes?.username || 'anonymous').trim();
              if (!nextLikeUsers[postId]) nextLikeUsers[postId] = [];
              if (
                likeUser &&
                likeUser.toLowerCase() !== 'anonymous' &&
                !nextLikeUsers[postId].some((u) => u.toLowerCase() === likeUser.toLowerCase())
              ) {
                nextLikeUsers[postId].push(likeUser);
              }
              if (
                likeUser.toLowerCase() === currentLoggedUser.toLowerCase() ||
                (sessionUser?.name && likeUser.toLowerCase() === String(sessionUser.name).toLowerCase())
              ) {
                userLikedSet.add(postId);
              }
            }
          });
        }
      }

      // Initialize like counts and fetch comments for each post
      const initialLikes = {};
      allPosts.forEach(p => {
        initialLikes[p.id] = likesCountMap[p.id] || 0;
        fetchCommentsForPost(p.id);
      });
      setLikeCounts(initialLikes);
      setLikeUsersMap(nextLikeUsers);
      setLikedPosts(userLikedSet);

    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  async function fetchCommentsForPost(postId) {
    try {
      const res = await fetch(`${getApiUrl()}/jsonapi/comment/post_comment?filter[entity_id.id]=${postId}&include=uid,pid&sort=created`, { headers: { Accept: 'application/vnd.api+json' }, credentials: 'include' });
      if (res.ok) {
        const json = await res.json();
        const localUsers = {};
        if (json.included) {
          json.included.forEach(inc => {
            if (inc.type === 'user--user') {
              localUsers[inc.id] = inc.attributes?.display_name || inc.attributes?.name || 'Community Member';
            }
          });
        }
        const comments = (json.data || []).map(comment => {
          const uid = comment.relationships?.uid?.data?.id;
          const authorName = uid ? localUsers[uid] : 'Community Member';
          const authorDrupalUid = comment.relationships?.uid?.data?.meta?.drupal_internal__target_id ?? null;
          return {
            ...comment,
            authorName,
            authorUuid: uid || null,
            authorDrupalUid,
            parentId: comment.relationships?.pid?.data?.id || null,
          };
        });
        setCommentsMap(prev => ({ ...prev, [postId]: comments }));
      }
    } catch (e) { }
  }

  async function handleComment(e, postId, postType, parentCommentId = null) {
    e.preventDefault();
    const text = commentTexts[postId];
    if (!text || !text.trim()) return;
    const parentId = parentCommentId || (replyTo?.postId === postId ? replyTo.commentId : null) || null;

    try {
      const csrfToken = await getCsrfToken();
      const relationships = {
        entity_id: { data: { type: postType, id: postId } }
      };
      if (parentId) {
        relationships.pid = { data: { type: 'comment--post_comment', id: parentId } };
      }
      const body = {
        data: {
          type: 'comment--post_comment',
          attributes: {
            field_comment_body: { value: text, format: 'basic_html' },
            entity_type: 'post',
            field_name: 'field_post_comments'
          },
          relationships
        }
      };
      const res = await fetch(`${getApiUrl()}/jsonapi/comment/post_comment`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify(body)
      });
      if (res.ok) {
        setCommentTexts(prev => ({ ...prev, [postId]: '' }));
        setReplyTo(null);
        showToast(parentId ? 'Reply added!' : 'Comment added!');
        notifyMentionedUsers({
          text,
          actorName: sessionUser?.name || sessionUser?.username,
          actorUid: sessionUser?.uid,
          contextLabel: `a comment in ${groupInfo?.attributes?.label || 'community'}`,
          allowedUsers: communityMentionUsers,
        });
        fetchCommentsForPost(postId);
      } else {
        const errJson = await res.json().catch(() => null);
        showToast(`Comment Error: ${errJson?.errors?.[0]?.detail || 'Failed'}`);
      }
    } catch (err) { }
  }

  const renderCommunityComment = (comment, postId, postType, depth = 0) => {
    const cText = (comment.attributes?.field_comment_body?.value || comment.attributes?.comment_body?.value || '').replace(/(<([^>]+)>)/gi, '');
    const author = comment.authorName || 'Community Member';
    const initials = author.substring(0, 2).toUpperCase();
    return (
      <div key={comment.id} style={{ marginLeft: depth > 0 ? Math.min(depth * 18, 54) : 0 }}>
        <div style={{ display: 'flex', gap: '10px' }}>
          <div style={{ ...G.userMiniAvatarSmall, backgroundColor: C.primary, color: '#fff' }}>{initials}</div>
          <div style={{ background: depth > 0 ? '#f3f0ff' : '#faf8ff', padding: '10px 14px', borderRadius: '16px', fontSize: '14px', color: '#334155', flex: 1, borderLeft: depth > 0 ? `3px solid ${C.primarySoft}` : 'none' }}>
            <span style={{ fontWeight: 'bold', display: 'block', marginBottom: '2px', color: C.heading }}>{author}</span>
            {renderContentWithTags(cText)}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setReplyTo({ postId, commentId: comment.id, author })}
                style={{
                  background: 'none', border: 'none', padding: 0,
                  color: C.primary, fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                  display: 'inline-flex', alignItems: 'center', gap: '4px'
                }}
              >
                <CornerDownRight size={12} /> Reply
              </button>
              {isCommentOwner(comment, sessionUser, { allowAdmin: true }) && (
                <button
                  type="button"
                  onClick={() => handleDeleteCommunityComment(postId, comment)}
                  style={{
                    background: 'none', border: 'none', padding: 0,
                    color: '#dc2626', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                    display: 'inline-flex', alignItems: 'center', gap: '4px'
                  }}
                >
                  <Trash2 size={12} /> Delete
                </button>
              )}
            </div>
          </div>
        </div>
        {(comment.replies || []).length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
            {comment.replies.map((r) => renderCommunityComment(r, postId, postType, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  async function handleCreatePost(e, override = null) {
    e?.preventDefault?.();
    const text = override?.text != null ? String(override.text) : postText;
    const files = override?.files != null ? override.files : selectedFiles;
    const reportProgress = typeof override?.onProgress === 'function' ? override.onProgress : null;
    if (!String(text || '').trim() && files.length === 0) return;

    if (!canPost) {
      showToast('Join this community to post.');
      return;
    }

    setSubmitting(true);
    try {
      reportProgress?.({ label: 'Checking session…', percent: 0 });
      await assertAuthenticated(getApiUrl());
      reportProgress?.({ label: 'Preparing…', percent: 1 });
      const csrfToken = await getCsrfToken();
      const typeOfGroup = groupInfo?.groupType === 'flexible_group'
        ? 'flexible_group'
        : (groupInfo?.groupType || 'flexible_group');
      const secret = isSecretCommunity(groupInfo);

      const fileIds = [];
      const videoIds = [];

      if (files.length > 0) {
        if (files.some((f) => isVideoFile(f))) {
          reportProgress?.({ label: 'Preparing video…', percent: 2 });
          await ensurePostVideoField(getApiUrl());
        }
        const total = files.length;
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i];
          const fileLabel = `Uploading ${i + 1}/${total}`;
          reportProgress?.({
            label: `${fileLabel}…`,
            percent: Math.round((i / total) * 90),
            fileIndex: i,
            fileTotal: total,
            filePercent: 0,
          });
          const onFileProgress = (pct) => {
            const overall = Math.round(((i + pct / 100) / total) * 90);
            reportProgress?.({
              label: `${fileLabel}… ${pct}%`,
              percent: overall,
              fileIndex: i,
              fileTotal: total,
              filePercent: pct,
            });
          };
          if (isVideoFile(file)) {
            const id = await uploadPostBinary(getApiUrl(), 'field_post_video', file, csrfToken, {
              onProgress: onFileProgress,
            });
            videoIds.push(id);
          } else {
            const id = await uploadPostBinary(getApiUrl(), 'field_post_image', file, csrfToken, {
              onProgress: onFileProgress,
            });
            fileIds.push(id);
          }
          reportProgress?.({
            label: `${fileLabel}… done`,
            percent: Math.round(((i + 1) / total) * 90),
            fileIndex: i,
            fileTotal: total,
            filePercent: 100,
          });
        }
      }

      const isPhotoPost = fileIds.length > 0 || videoIds.length > 0;

      const body = {
        data: {
          type: isPhotoPost ? 'post--photo' : 'post--post',
          attributes: {
            field_post: { value: String(text || '').trim() || ' ', format: 'basic_html' },
            field_visibility: secret ? '2' : '1'
          },
          relationships: {
            field_recipient_group: { data: { type: `group--${typeOfGroup}`, id: id } }
          }
        }
      };

      if (isPhotoPost) {
        if (fileIds.length > 0) {
          body.data.relationships.field_post_image = {
            data: fileIds.map(fid => ({ type: 'file--file', id: fid }))
          };
        }
        if (videoIds.length > 0) {
          body.data.relationships.field_post_video = {
            data: videoIds.map(vid => ({ type: 'file--file', id: vid }))
          };
        }
      }

      reportProgress?.({ label: 'Publishing…', percent: 95 });
      const endpointType = isPhotoPost ? 'photo' : 'post';
      const res = await fetch(`${getApiUrl()}/jsonapi/post/${endpointType}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify(body)
      });

      if (res.ok) {
        reportProgress?.({ label: 'Uploaded!', percent: 100 });
        notifyMentionedUsers({
          text,
          actorName: sessionUser?.name || sessionUser?.username,
          actorUid: sessionUser?.uid,
          contextLabel: groupInfo?.attributes?.label || 'a community post',
          allowedUsers: communityMentionUsers,
        });
        setPostText('');
        setSelectedFiles([]);
        setShowMediaModal(false);
        showToast('Post published successfully');
        await fetchPosts();
      } else {
        const errJson = await res.json().catch(() => null);
        const detail =
          errJson?.errors?.[0]?.detail ||
          errJson?.errors?.[0]?.title ||
          errJson?.message;
        throw new Error(detail ? `Post Creation Error: ${detail}` : `Post Creation Error (${res.status})`);
      }
    } catch (err) {
      showToast(friendlyMediaError(err) || `Error: ${err.message || 'Unknown error'}`);
      if (override) {
        throw err;
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEditCommunityPost(post) {
    if (!isPostOwner(post, sessionUser)) {
      showToast('You can only edit your own posts.');
      return;
    }
    if (!editPostText.trim()) return;
    const previous = posts;
    const nextText = editPostText.trim();
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? {
              ...p,
              attributes: {
                ...p.attributes,
                field_post: { ...(p.attributes?.field_post || {}), value: nextText },
              },
            }
          : p
      )
    );
    setEditPostId(null);
    try {
      const res = await patchPostText({
        apiBase: getApiUrl(),
        id: post.id,
        type: post.type || 'post--post',
        text: nextText,
      });
      if (!res.ok) {
        setPosts(previous);
        showToast('Could not update post.');
        return;
      }
      showToast('Post updated');
    } catch (err) {
      setPosts(previous);
      showToast(err.message || 'Could not update post.');
    }
  }

  function handleDeleteCommunityPost(post) {
    if (!isPostOwner(post, sessionUser, { allowAdmin: true })) {
      showToast('You can only delete your own posts.');
      return;
    }
    setPendingDelete({ kind: 'post', post });
  }

  function handleDeleteCommunityComment(postId, comment) {
    if (!isCommentOwner(comment, sessionUser, { allowAdmin: true })) {
      showToast('You can only delete your own comments.');
      return;
    }
    setPendingDelete({ kind: 'comment', postId, comment });
  }

  function isGroupOwnerMember(member) {
    if (!member || !groupInfo) return false;
    if (member.uid != null && groupInfo.ownerUid != null && String(member.uid) === String(groupInfo.ownerUid)) return true;
    const mUuid = String(member.userUuid || '').trim().toLowerCase();
    const oUuid = String(groupInfo.ownerUuid || '').trim().toLowerCase();
    if (mUuid && oUuid && mUuid === oUuid) return true;
    const mNames = [member.username, member.name].filter(Boolean).map((v) => String(v).trim().toLowerCase());
    const oNames = [groupInfo.ownerAccountName, groupInfo.ownerName].filter(Boolean).map((v) => String(v).trim().toLowerCase());
    return mNames.some((n) => oNames.includes(n));
  }

  function isSelfMember(member) {
    if (!member) return false;
    const me = followMe || sessionUser;
    if (!me) return false;
    if (member.uid != null && me.uid != null && String(member.uid) === String(me.uid)) return true;
    const mUuid = String(member.userUuid || '').trim().toLowerCase();
    const meU = String(me.uuid || '').trim().toLowerCase();
    if (mUuid && meU && mUuid === meU) return true;
    const mNames = [member.username, member.name].filter(Boolean).map((v) => String(v).trim().toLowerCase());
    const meNames = [me.username, me.name, me.account_name].filter(Boolean).map((v) => String(v).trim().toLowerCase());
    return mNames.some((n) => meNames.includes(n));
  }

  function getMemberFollowStatus(member) {
    const me = followMe || sessionUser || {};
    const target = {
      uid: member?.uid,
      uuid: member?.userUuid,
      name: member?.name,
      accountName: member?.username,
    };
    const isFollowing = followRows.some(
      (r) =>
        matchesFollowRow(r, 'follower', {
          uid: me.uid,
          uuid: me.uuid,
          name: me.name,
          accountName: me.username || me.account_name,
        }) && matchesFollowRow(r, 'target', target)
    );
    if (isFollowing) return 'following';
    const isRequested = requestsSent.some((r) => matchesFollowRow(r, 'target', target));
    if (isRequested) return 'requested';
    return 'none';
  }

  async function handleToggleFollowMember(member) {
    if (!member) return;
    if (!sessionUser?.authenticated) {
      showToast('Please log in first.');
      return;
    }
    const memberKey = String(member.userUuid || member.uid || member.username || member.name || member.id);
    if (!memberKey || busyFollowMemberKey === memberKey) return;

    const currentStatus = getMemberFollowStatus(member);
    const action =
      currentStatus === 'following'
        ? 'unfollow'
        : currentStatus === 'requested'
          ? 'cancel_request'
          : 'follow';

    setBusyFollowMemberKey(memberKey);
    try {
      const res = await followUser({
        targetUid: member.uid ?? null,
        targetUuid: member.userUuid || null,
        targetName: member.username || member.name || null,
        action,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(json?.error || json?.message || `Could not update follow (${res.status}).`);
        return;
      }
      await loadCommunityFollowState();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('btl:follow-updated'));
      }
      const nextStatus = json?.follow_status;
      if (nextStatus === 'following') {
        showToast(`Following ${member.name}`);
      } else if (nextStatus === 'requested') {
        showToast(`Follow request sent to ${member.name}`);
      } else if (currentStatus === 'requested') {
        showToast(`Cancelled follow request to ${member.name}`);
      } else {
        showToast(`Unfollowed ${member.name}`);
      }
    } catch (err) {
      showToast(err?.message || 'Could not update follow status.');
    } finally {
      setBusyFollowMemberKey(null);
    }
  }

  async function handleUpdateGroupProfileImage(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || updatingGroupImage) return;
    setUpdatingGroupImage(true);
    try {
      const dataUrl = await fileToCompressedDataUrl(file, { maxSide: 400, quality: 0.82 });
      const res = await fetch(`${getApiUrl()}/groups_proxy.php?action=update_group_image`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          id,
          profile_image: dataUrl,
          actor: sessionUser?.username || sessionUser?.name || '',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(json?.errors?.[0]?.detail || 'Could not update community image.');
        return;
      }
      setGroupProfileImage(json?.profile_image || dataUrl);
      showToast('Community profile image updated!');
    } catch (err) {
      showToast(err?.message || 'Could not update community image.');
    } finally {
      setUpdatingGroupImage(false);
    }
  }

  function handleRemoveCommunityMember(member) {
    if (!canManageMembers || !member) return;
    if (isGroupOwnerMember(member)) {
      showToast('Community owner cannot be removed.');
      return;
    }
    setPendingDelete({ kind: 'member', member });
  }

  async function confirmPendingCommunityDelete() {
    if (!pendingDelete || deletingContent) return;
    setDeletingContent(true);

    if (pendingDelete.kind === 'member') {
      const member = pendingDelete.member;
      const targetUsername = member.username || member.name || '';
      try {
        let res = await fetch(`${getApiUrl()}/groups_proxy.php?action=remove_member`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            id,
            user_uuid: member.userUuid || '',
            uid: member.uid ?? null,
            username: targetUsername,
            actor: sessionUser?.username || sessionUser?.name || '',
          }),
        });
        let result = await res.json().catch(() => ({}));
        const errDetail = String(result?.errors?.[0]?.detail || '');
        if (!res.ok && /unknown\s+post\s+action/i.test(errDetail)) {
          res = await fetch(
            `${getApiUrl()}/groups_proxy.php?action=leave_group&id=${encodeURIComponent(id)}&username=${encodeURIComponent(targetUsername)}`,
            {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({
                action: 'leave_group',
                id,
                user_uuid: member.userUuid || '',
                uid: member.uid ?? null,
                username: targetUsername,
              }),
            }
          );
          result = await res.json().catch(() => ({}));
        }
        if (!res.ok) {
          showToast(result?.errors?.[0]?.detail || result?.errors?.[0]?.title || 'Could not remove member.');
          return;
        }
        setActiveMembers((prev) =>
          prev.filter(
            (m) =>
              m.id !== member.id &&
              (!member.userUuid || String(m.userUuid || '').toLowerCase() !== String(member.userUuid).toLowerCase())
          )
        );
        if (typeof result.memberCount === 'number') {
          setMemberCount(result.memberCount);
        } else {
          setMemberCount((prev) => Math.max(0, prev - 1));
        }
        setPendingDelete(null);
        showToast(`Removed ${member.name} from the community.`);
        const recipient = member.uid || member.username || member.name || '';
        if (recipient && String(member.uid || '') !== String(sessionUser?.uid || '')) {
          const groupTitle = groupInfo?.attributes?.label || 'the community';
          sendNotification('group_member_removed', `You were removed from the community "${groupTitle}"`, recipient);
        }
        await fetchMembersData(groupInfo?.groupType || 'flexible_group', id, sessionUser);
      } catch (err) {
        showToast(err.message || 'Could not remove member.');
      } finally {
        setDeletingContent(false);
      }
      return;
    }

    if (pendingDelete.kind === 'post') {
      const post = pendingDelete.post;
      const previous = posts;
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      try {
        const res = await deletePostEntity({
          apiBase: getApiUrl(),
          id: post.id,
          type: post.type || 'post--post',
        });
        if (!res.ok && res.status !== 204) {
          setPosts(previous);
          showToast('Could not delete post.');
          return;
        }
        setPendingDelete(null);
        showToast('Post deleted');
      } catch (err) {
        setPosts(previous);
        showToast(err.message || 'Could not delete post.');
      } finally {
        setDeletingContent(false);
      }
      return;
    }

    const { postId, comment } = pendingDelete;
    const previousComments = commentsMap[postId] || [];
    setCommentsMap((prev) => ({
      ...prev,
      [postId]: removeCommentTreeFromList(prev[postId] || [], comment.id),
    }));
    try {
      const res = await deleteCommentEntity({
        apiBase: getApiUrl(),
        id: comment.id,
        bundle: 'post_comment',
      });
      if (!res.ok && res.status !== 204) {
        setCommentsMap((prev) => ({ ...prev, [postId]: previousComments }));
        showToast('Could not delete comment.');
        return;
      }
      setPendingDelete(null);
      showToast('Comment deleted');
    } catch (err) {
      setCommentsMap((prev) => ({ ...prev, [postId]: previousComments }));
      showToast(err.message || 'Could not delete comment.');
    } finally {
      setDeletingContent(false);
    }
  }

  async function handleLike(postId) {
    const isCurrentlyLiked = likedPosts.has(postId);
    const actorLabel = sessionUser?.username || sessionUser?.name || 'admin';

    // Optimistic UI update
    if (isCurrentlyLiked) {
      setLikedPosts(prev => { const next = new Set(prev); next.delete(postId); return next; });
      setLikeCounts(prev => ({ ...prev, [postId]: Math.max(0, (prev[postId] || 1) - 1) }));
      setLikeUsersMap(prev => ({
        ...prev,
        [postId]: (prev[postId] || []).filter((u) => u.toLowerCase() !== actorLabel.toLowerCase()),
      }));
    } else {
      setLikedPosts(prev => new Set(prev).add(postId));
      setLikeCounts(prev => ({ ...prev, [postId]: (prev[postId] || 0) + 1 }));
      setLikeUsersMap(prev => {
        const cur = prev[postId] || [];
        return {
          ...prev,
          [postId]: cur.some((u) => u.toLowerCase() === actorLabel.toLowerCase()) ? cur : [actorLabel, ...cur],
        };
      });
    }

    try {
      const csrfToken = await getCsrfToken();

      // Get the current logged-in user name
      const currentLoggedUser = sessionUser?.username || sessionUser?.name || 'admin';

      if (isCurrentlyLiked) {
        // DELETE request to remove the like
        await fetch(`${getApiUrl()}/likes_proxy.php?id=${encodeURIComponent(postId)}`, {
          method: 'DELETE', credentials: 'include',
          headers: {
            'X-CSRF-Token': csrfToken,
            'X-Logged-In-User': currentLoggedUser
          }
        });
      } else {
        const body = { data: { type: 'vote--like', relationships: { entity_id: { data: { type: 'post--post', id: postId } } } } };
        const res = await fetch(`${getApiUrl()}/likes_proxy.php`, {
          method: 'POST', credentials: 'include',
          headers: {
            'Content-Type': 'application/vnd.api+json',
            Accept: 'application/vnd.api+json',
            'X-CSRF-Token': csrfToken,
            'X-Logged-In-User': currentLoggedUser
          },
          body: JSON.stringify(body)
        });
        if (!res.ok) throw new Error('Like failed');
      }
    } catch (err) {
      // Revert optimistic update on failure
      if (isCurrentlyLiked) {
        setLikedPosts(prev => new Set(prev).add(postId));
        setLikeCounts(prev => ({ ...prev, [postId]: (prev[postId] || 0) + 1 }));
      } else {
        setLikedPosts(prev => { const next = new Set(prev); next.delete(postId); return next; });
        setLikeCounts(prev => ({ ...prev, [postId]: Math.max(0, (prev[postId] || 1) - 1) }));
      }
    }
  }

  const groupName = groupInfo ? groupInfo.attributes?.label : 'Community';
  const rawGroupDesc = groupInfo ? groupInfo.attributes?.field_group_description?.value : 'A vibrant space for discussion and collaboration.';
  const groupDesc = rawGroupDesc ? rawGroupDesc.replace(/(<([^>]+)>)/gi, "") : '';
  const initial = groupName.charAt(0).toUpperCase();

  const typeInfo = groupInfo ? (GROUP_TYPES[groupInfo.groupType] || GROUP_TYPES.public_group) : GROUP_TYPES.public_group;
const isClosedGroup = groupInfo?.groupType === 'closed_group';

  const meUuid = (sessionUser?.uuid || '').trim().toLowerCase();
  const meName = (sessionUser?.name || '').trim().toLowerCase();
  const ownerRelUuid = String(groupInfo?.ownerUuid || groupInfo?.relationships?.uid?.data?.id || '').trim().toLowerCase();
  const ownerName = String(groupInfo?.ownerAccountName || groupInfo?.ownerName || groupInfo?.attributes?.uid?.name || groupInfo?.attributes?.ownerName || '').trim().toLowerCase();

  const isOwner =
    (sessionUser?.uid != null && groupInfo?.ownerUid != null && String(sessionUser.uid) === String(groupInfo.ownerUid)) ||
    Boolean(meUuid && ownerRelUuid && meUuid === ownerRelUuid) ||
    Boolean(meName && ownerName && meName === ownerName);

  const canDeleteCommunity = isAdmin || isOwner;
  const canManageMembers = canDeleteCommunity;
  const secretCommunity = isSecretCommunity(groupInfo);
  const canViewPosts = !secretCommunity || isCurrentUserMember || isAdmin;
  const canPost = isCurrentUserMember || isOwner || isAdmin;

  const communityMentionUsers = activeMembers
    .map((m) => ({
      uid: m.uid ?? null,
      uuid: m.userUuid || m.id || '',
      username: String(m.username || m.name || '').trim(),
      displayName: String(m.name || m.username || '').trim(),
      avatar: m.uid ? avatarProxyUrl({ uid: m.uid }) : null,
    }))
    .filter((u) => u.username);

  return (
    <AppShell>
      <style>{`
        /* Premium Light Mode Styles */
        .glass-card {
          background: #ffffff;
          border: 1px solid #e7e0ff;
          box-shadow: 0 2px 12px rgba(109, 40, 217, 0.08);
          border-radius: 20px;
          transition: all 0.3s cubic-bezier(0.25, 0.8, 0.25, 1);
        }
        .glass-card:hover {
          box-shadow: 0 10px 30px -6px rgba(109, 40, 217, 0.22);
        }
        
        .hero-gradient {
          background: linear-gradient(135deg, #07518a 0%, #0ea5e9 100%);
        }
        
        .btn-glow {
          background: linear-gradient(135deg, #07518a 0%, #0c66ad 100%);
          box-shadow: 0 10px 30px -10px rgba(7, 81, 138, 0.4);
          transition: all 0.2s ease;
        }
        .btn-glow:hover {
          transform: translateY(-1px);
          box-shadow: 0 10px 30px -10px rgba(7, 81, 138, 0.4);
        }
        .btn-glow:active {
          transform: translateY(1px);
        }
        
        .btn-action-light {
          background: transparent;
          color: #334155;
          border: none;
          transition: all 0.2s ease;
        }
        .btn-action-light:hover {
          background: #f1f5f9;
          color: #0f172a;
        }
        .btn-action-light.active {
          background: #e0f2fe;
          color: #0369a1;
        }
        
        .light-input {
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          color: #1e293b;
          transition: all 0.3s ease;
        }
        .light-input:focus {
          outline: none;
          border-color: #07518a;
          box-shadow: 0 0 0 3px rgba(7, 81, 138, 0.15);
          background: #ffffff;
        }
        
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes heart-pop {
          0% { transform: translate(-50%, -50%) scale(0) rotate(-15deg); opacity: 0; }
          15% { transform: translate(-50%, -50%) scale(1.2) rotate(0deg); opacity: 0.9; }
          30% { transform: translate(-50%, -50%) scale(1) rotate(0deg); opacity: 0.9; }
          80% { transform: translate(-50%, -50%) scale(1) rotate(0deg); opacity: 0.9; }
          100% { transform: translate(-50%, -50%) scale(1.4) rotate(15deg); opacity: 0; }
        }
      `}</style>

      {toastMsg && <div style={G.toast}>{toastMsg}</div>}

      <div style={G.layout}>

        {/* Dynamic Hero Section */}
        <div className="glass-card" style={G.heroWrap}>
          <div className="hero-gradient" style={G.heroCover}>
            <button onClick={() => router.back()} style={G.backBtn}><ArrowLeft size={14} style={{ marginRight: 6 }} /> Go Back</button>
  
          </div>

          <div style={{ ...G.heroContent, flexWrap: isMobile ? 'wrap' : 'nowrap', padding: isMobile ? '0 20px 20px' : '0 40px 24px' }}>
            <div style={G.heroAvatarWrap}>
              <div style={G.heroAvatar}>
                {groupProfileImage ? (
                  <img
                    src={groupProfileImage}
                    alt={groupName}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  initial
                )}
              </div>
              {canManageMembers && (
                <label
                  title={groupProfileImage ? 'Change community image' : 'Add community image'}
                  style={{
                    position: 'absolute',
                    right: '-6px',
                    bottom: '-6px',
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    backgroundColor: C.primary,
                    color: '#fff',
                    border: '2px solid #fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: updatingGroupImage ? 'wait' : 'pointer',
                    boxShadow: '0 4px 10px rgba(15,23,42,0.2)',
                    zIndex: 5,
                  }}
                >
                  <Camera size={14} />
                  <input
                    type="file"
                    accept="image/*"
                    disabled={updatingGroupImage}
                    onChange={handleUpdateGroupProfileImage}
                    style={{ display: 'none' }}
                  />
                </label>
              )}
            </div>
            <div style={G.heroTextWrap}>
              <h1 style={G.heroTitle}>{groupName}</h1>
              <p style={G.heroDesc}>{groupDesc}</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {isCurrentUserMember ? (
                <button style={{ ...G.joinBtnActive, background: '#dc2626', border: 'none' }} onClick={leaveCommunity}>
                  <LogOut size={15} style={{ marginRight: 6 }} /> Exit Group
                </button>
              ) : isJoinPending ? (
                <button style={{ ...G.joinBtnActive, opacity: 0.85, cursor: 'default' }} disabled>
                  <Check size={15} style={{ marginRight: 6 }} /> Request Pending
                </button>
              ) : (
                <button
                  style={G.joinBtnActive}
                  onClick={joinCommunity}
                  disabled={joining}
                >
                  <Check size={15} style={{ marginRight: 6 }} />
                  {joining
                    ? 'Joining...'
                    : secretCommunity
                      ? 'Request to Join'
                      : 'Join Community'}
                </button>
              )}
              {canDeleteCommunity && (
                <button style={{ ...G.joinBtnActive, background: '#b91c1c', color: '#fff', border: 'none' }} onClick={deleteCommunity}>
                  <Trash2 size={15} style={{ marginRight: 6 }} /> Delete Community
                </button>
              )}
            </div>
          </div>
        </div>

        <div style={{ ...G.mainGrid, gridTemplateColumns: isMobile ? '1fr' : '1fr 320px', gap: isMobile ? '16px' : '28px' }}>
          {/* Main Feed Area */}
          <div style={G.feedColumn}>

            {/* Create Post Component — members only */}
            {canPost ? (
            <div className="glass-card" style={G.composerCard}>
              <div style={G.composerTop}>
                <div style={G.userMiniAvatar}>{(sessionUser?.name || 'M').trim().charAt(0).toUpperCase() || 'M'}</div>
                <div style={{ flex: 1 }}>
                  <MentionInput
                    multiline
                    className="light-input"
                    style={G.textarea}
                    allowedUsers={communityMentionUsers}
                    placeholder="Share an update, ask a question, or post a discussion... (@ to mention)"
                    value={postText}
                    onChange={(e) => setPostText(e.target.value)}
                  />

                  {/* Image Preview Area */}
                  {selectedFiles.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                      {selectedFiles.map((file, idx) => (
                        <div key={idx} style={{ ...G.previewContainer, width: 'auto', paddingRight: '8px' }}>
                          <div style={G.previewName}>
                            <ImageIcon size={16} /> {file.name}
                          </div>
                          <button type="button" onClick={() => setSelectedFiles(prev => prev.filter((_, i) => i !== idx))} style={G.previewRemove}>
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div style={G.composerActions}>

                <button type="button" onClick={() => setShowMediaModal(true)} className="btn-action-light" style={G.attachBtn}>
                  <ImageIcon size={16} /> Photo/Video
                </button>

                <button type="button" onClick={handleCreatePost} disabled={submitting || (!postText.trim() && selectedFiles.length === 0)} className="btn-glow" style={G.postBtn}>
                  {submitting ? 'Posting...' : <><Send size={16} /> Post</>}
                </button>
              </div>
            </div>
            ) : (
              <div className="glass-card" style={{ ...G.composerCard, padding: '20px 24px', color: C.muted, fontSize: '14px' }}>
                {secretCommunity && !canViewPosts
                  ? 'Join this secret community to see and create posts.'
                  : 'Join this community to share posts and join the discussion.'}
              </div>
            )}

            <MediaUploadModal
              open={showMediaModal}
              onClose={() => setShowMediaModal(false)}
              initialCaption={postText}
              showToast={showToast}
              onShare={async ({ files, caption, onProgress }) => {
                await handleCreatePost(null, { text: caption, files: files || [], onProgress });
              }}
            />

            {/* Stream Header */}
            {canViewPosts ? (
            <>
            <div style={G.streamHeader}>
              <h2 style={G.streamTitle}>Community Feed</h2>
              <div style={G.streamFilter}>Sort by: Latest</div>
            </div>

            {/* Posts Stream */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {loading ? (
                <div style={G.loading}>
                  <div className="spinner" style={G.spinner}></div>
                  <p>Loading posts...</p>
                </div>
              ) : posts.length === 0 ? (
                <div className="glass-card" style={G.empty}>It's quiet here. Be the first to start a conversation!</div>
              ) : (
                posts.map((post, i) => {
                  const content = post.attributes?.field_post?.value?.replace(/(<([^>]+)>)/gi, "") || 'No content';
                  const isLiked = likedPosts.has(post.id);

                  // Check if there are attached images / videos
                  const imageRelation = post.relationships?.field_post_image?.data;
                  const imageRels = Array.isArray(imageRelation) ? imageRelation : (imageRelation ? [imageRelation] : []);
                  const imageUrls = imageRels.map(r => imagesMap[r?.id]).filter(Boolean);
                  const videoRelation = post.relationships?.field_post_video?.data;
                  const videoRels = Array.isArray(videoRelation) ? videoRelation : (videoRelation ? [videoRelation] : []);
                  const videoUrls = videoRels.map(r => imagesMap[r?.id]).filter(Boolean);
                  const mediaCount = imageUrls.length + videoUrls.length;

                  return (
                    <div
                      key={post.id}
                      className="glass-card"
                      style={{ ...G.postCard, animation: `fadeIn 0.4s ease backwards ${i * 0.05}s` }}
                      onDoubleClick={(e) => {
                        if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT' || e.target.tagName === 'A' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'VIDEO') return;
                        if (!isLiked) {
                          handleLike(post.id);
                        }
                        setLikedAnimationPostId(post.id);
                        setTimeout(() => setLikedAnimationPostId(null), 800);
                      }}
                    >

                      {/* Post Header */}
                      <div style={{ ...G.postHeader, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                          <div style={{ ...G.postUserAvatar, background: 'linear-gradient(135deg, #07518a 0%, #0ea5e9 100%)' }}>
                            {(post.authorName || 'CM').substring(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <a 
                              href={`/profile?username=${encodeURIComponent(post.authorName || 'Community Member')}`} 
                              style={{ ...G.postUserName, textDecoration: 'none', cursor: 'pointer' }}
                              onMouseEnter={(e) => e.currentTarget.style.textDecoration = 'underline'}
                              onMouseLeave={(e) => e.currentTarget.style.textDecoration = 'none'}
                            >
                              {post.authorName || 'Community Member'}
                            </a>
                            <div style={G.postTime}>Just now · Anyone</div>
                          </div>
                        </div>
                        {isPostOwner(post, sessionUser, { allowAdmin: true }) && editPostId !== post.id && (
                          <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                            {isPostOwner(post, sessionUser) && (
                              <button
                                type="button"
                                title="Edit post"
                                aria-label="Edit post"
                                onClick={() => {
                                  setEditPostId(post.id);
                                  setEditPostText(content);
                                }}
                                style={{
                                  border: `1px solid ${C.border || '#e2e8f0'}`,
                                  background: '#fff',
                                  color: C.muted || '#64748b',
                                  borderRadius: 8,
                                  padding: '6px 8px',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Pencil size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Delete post"
                              aria-label="Delete post"
                              onClick={() => handleDeleteCommunityPost(post)}
                              style={{
                                border: '1px solid #fecaca',
                                background: '#fff5f5',
                                color: '#b91c1c',
                                borderRadius: 8,
                                padding: '6px 8px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Post Body */}
                      {editPostId === post.id ? (
                        <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                          <MentionInput
                            multiline
                            allowedUsers={communityMentionUsers}
                            value={editPostText}
                            onChange={(e) => setEditPostText(e.target.value)}
                            style={{
                              width: '100%',
                              minHeight: '60px',
                              borderRadius: '8px',
                              border: `1px solid ${C.border || '#e2e8f0'}`,
                              padding: '8px',
                            }}
                          />
                          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              onClick={() => setEditPostId(null)}
                              style={{
                                padding: '6px 12px',
                                borderRadius: '8px',
                                border: `1px solid ${C.border || '#e2e8f0'}`,
                                background: '#fff',
                                cursor: 'pointer',
                                fontSize: '13px',
                                fontWeight: 600,
                              }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditCommunityPost(post)}
                              style={{
                                padding: '6px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: C.primary || '#07518a',
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: '13px',
                                fontWeight: 600,
                              }}
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        content.trim() && <p style={G.postText}>{renderContentWithTags(content)}</p>
                      )}

                      {/* Render Image / Video Attachments */}
                      {mediaCount > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', position: 'relative' }}>
                          {imageUrls.map((img, idx) => (
                            <div key={`img-${idx}`} style={{ ...G.postImageWrap, position: 'relative', cursor: 'pointer', flex: mediaCount > 1 ? '1 1 45%' : '1 1 100%', minWidth: mediaCount > 1 ? '220px' : '100%', marginBottom: 0 }}>
                              <AuthenticatedImage url={img} alt="Post Attachment" style={{ ...G.postImage, height: mediaCount > 1 ? '220px' : 'auto', objectFit: mediaCount > 1 ? 'cover' : 'contain' }} />
                            </div>
                          ))}
                          {videoUrls.map((vid, idx) => (
                            <div key={`vid-${idx}`} style={{ ...G.postImageWrap, position: 'relative', flex: mediaCount > 1 ? '1 1 45%' : '1 1 100%', minWidth: mediaCount > 1 ? '220px' : '100%', marginBottom: 0 }}>
                              <video
                                key={vid}
                                src={vid}
                                controls
                                playsInline
                                preload="metadata"
                                style={{
                                  ...G.postImage,
                                  width: mediaCount > 1 ? '100%' : 'auto',
                                  maxWidth: '100%',
                                  maxHeight: mediaCount > 1 ? 280 : '70vh',
                                  margin: '0 auto',
                                  objectFit: 'contain',
                                  background: '#000',
                                  display: 'block',
                                }}
                              />
                            </div>
                          ))}
                          {likedAnimationPostId === post.id && (
                            <div style={{
                              position: 'absolute',
                              top: '50%',
                              left: '50%',
                              transform: 'translate(-50%, -50%)',
                              zIndex: 10,
                              animation: 'heart-pop 0.8s ease-out forwards',
                              pointerEvents: 'none',
                              color: '#ef4444'
                            }}>
                              <svg width="80" height="80" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                              </svg>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Interactions */}
                      <div style={{ ...G.interactionBar, alignItems: 'center' }}>
                        <div
                          className={`btn-action-light ${isLiked ? 'active' : ''}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            borderRadius: '10px',
                            backgroundColor: isLiked ? '#eff6ff' : 'transparent',
                            border: isLiked ? '1px solid #bfdbfe' : '1px solid transparent',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => handleLike(post.id)}
                            style={{
                              ...G.actionBtn,
                              border: 'none',
                              background: 'transparent',
                              color: isLiked ? '#6d28d9' : undefined,
                              padding: (likeCounts[post.id] || 0) > 0 ? '8px 4px 8px 16px' : '8px 16px',
                            }}
                          >
                            <ThumbsUp size={15} fill={isLiked ? '#6d28d9' : 'none'} style={{ marginRight: '6px' }} /> {isLiked ? 'Liked' : 'Like'}
                          </button>
                          {(likeCounts[post.id] || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => setLikesModal({ likers: likeUsersMap[post.id] || [], totalCount: likeCounts[post.id] || 0 })}
                              title="Click to see who liked this post"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: isLiked ? '#6d28d9' : '#475569',
                                padding: '8px 14px 8px 2px',
                                fontSize: '14px',
                                fontWeight: '700',
                                cursor: 'pointer',
                              }}
                            >
                              ({likeCounts[post.id]})
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Comment Section */}

                      {/* Render Existing Comments */}
                      {(commentsMap[post.id] || []).length > 0 && (
                        <div style={{ padding: '16px 0 8px', borderTop: '1px solid #f0ebff', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                          {nestCommunityComments(commentsMap[post.id]).map(comment =>
                            renderCommunityComment(comment, post.id, post.type, 0)
                          )}
                        </div>
                      )}

                      {replyTo?.postId === post.id && (
                        <div style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          marginTop: '8px', padding: '6px 10px', borderRadius: '8px',
                          background: C.primarySoft, fontSize: '12px', color: C.heading, fontWeight: 600
                        }}>
                          <span>Replying to {replyTo.author}</span>
                          <button
                            type="button"
                            onClick={() => setReplyTo(null)}
                            style={{ background: 'none', border: 'none', color: C.primary, fontWeight: 800, cursor: 'pointer', fontSize: '12px' }}
                          >
                            Cancel
                          </button>
                        </div>
                      )}

                      <div style={G.commentSection}>
                        <div style={G.userMiniAvatarSmall}>M</div>
                        <form style={{ flex: 1, position: 'relative' }} onSubmit={(e) => handleComment(e, post.id, post.type)}>
                          <MentionInput
                            type="text"
                            className="light-input"
                            dropdownPlacement="top"
                            allowedUsers={communityMentionUsers}
                            placeholder={replyTo?.postId === post.id ? `Reply to ${replyTo.author}...` : 'Write a comment... (@ to mention)'}
                            style={G.commentInput}
                            value={commentTexts[post.id] || ''}
                            onChange={(e) => setCommentTexts(prev => ({ ...prev, [post.id]: e.target.value }))}
                          />
                          <button type="submit" style={G.commentSubmitBtn}><Send size={15} /></button>
                        </form>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            </>
            ) : (
              <div className="glass-card" style={{ padding: '32px', textAlign: 'center', color: C.muted }}>
                Join this secret community to view posts.
              </div>
            )}
          </div>

          {/* Right Sidebar */}
          <div style={{ ...G.sidebarColumn, position: isMobile ? 'static' : 'sticky' }}>
            <div className="glass-card" style={G.sidebarWidget}>
              <h3 style={G.widgetTitle}>About this Community</h3>
              <p style={G.widgetText}>
                {groupDesc}
              </p>

              <div style={G.statsGrid}>
                <div style={G.statBox}>
                  <div style={G.statLabel}>Members</div>
                  <div style={G.statValue}>{memberCount}</div>
                </div>
                <div style={G.statBox}>
                  <div style={G.statLabel}>Posts</div>
                  <div style={G.statValue}>{posts.length}</div>
                </div>
              </div>

              <button
                className="btn-action-light"
                style={G.viewAllBtn}
                onClick={() => {
                  fetchMembersData(groupInfo?.groupType || 'flexible_group', id, sessionUser);
                  if (canManageMembers) fetchAvailableUsers();
                  setShowMembersModal(true);
                }}
              >
                <Users size={16} /> View all members
              </button>

              {canManageMembers && (
                <button
                  className="btn-glow"
                  style={{ ...G.viewAllBtn, marginTop: '12px', width: '100%', background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', color: 'white' }}
                  onClick={() => {
                    fetchMembersData(groupInfo?.groupType || 'flexible_group', id, sessionUser);
                    fetchAvailableUsers();
                    setShowMembersModal(true);
                  }}
                >
                  <Settings size={14} /> Manage Members
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Manage Members Modal */}
        {showMembersModal && (
          <div style={G.modalOverlay} onClick={() => setShowMembersModal(false)}>
            <div style={{ ...G.modalCard, maxWidth: '540px', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
              <div style={G.modalHeader}>
                <h2 style={{ margin: 0, fontSize: '20px', color: C.heading }}>{canManageMembers ? 'Manage Members' : 'View Members'}</h2>
                <button style={G.closeBtn} onClick={() => setShowMembersModal(false)}><X size={16} /></button>
              </div>

              <div style={{ padding: '24px', overflowY: 'auto' }}>
                {canManageMembers && (
                  <>
                <h3 style={{ fontSize: '16px', color: '#334155', borderBottom: `1px solid ${C.border}`, paddingBottom: '8px', marginBottom: '16px' }}>
                  Pending Requests ({pendingMembers.length})
                </h3>
                {pendingMembers.length === 0 ? (
                  <p style={{ color: C.muted, fontSize: '14px', marginBottom: '24px' }}>No pending requests.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '24px' }}>
                    {pendingMembers.map(m => (
                      <div key={m.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px', background: '#faf8ff', borderRadius: '12px', border: `1px solid ${C.border}`, flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div style={{ ...G.userMiniAvatarSmall, backgroundColor: '#f59e0b', color: '#fff' }}>
                            {m.name.charAt(0).toUpperCase()}
                          </div>
                          <span style={{ fontWeight: '600', color: '#0f172a' }}>{m.name}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button style={{ ...G.actionBtn, background: '#10b981', color: 'white', border: 'none', padding: '6px 12px', fontSize: '13px' }} onClick={() => handleApproveMember(m.id)}>
                            Approve
                          </button>
                          <button style={{ ...G.actionBtn, background: '#ef4444', color: 'white', border: 'none', padding: '6px 12px', fontSize: '13px' }} onClick={() => handleRejectMember(m.id)}>
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                </>
                )}

                {canManageMembers && (
                  <div style={{ marginBottom: '24px', padding: '16px', background: '#f8fafc', borderRadius: '12px', border: `1px solid ${C.border}` }}>
                    <h3 style={{ fontSize: '15px', color: '#334155', margin: '0 0 10px 0' }}>Add Member</h3>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        value={addMemberName}
                        onChange={(e) => {
                          setAddMemberName(e.target.value);
                          setSelectedUserToAdd(null);
                        }}
                        placeholder="Search user or select from list below..."
                        style={{ flex: 1, minWidth: '180px', padding: '10px 12px', borderRadius: '10px', border: `1px solid ${C.border}`, fontSize: '14px', fontFamily: 'inherit', background: '#fff' }}
                      />
                      <button
                        type="button"
                        style={{ background: '#10b981', color: '#fff', border: 'none', padding: '10px 18px', borderRadius: '10px', fontWeight: 600, fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
                        onClick={() => handleAddMember()}
                        disabled={addingMember}
                      >
                        <Settings size={14} /> {addingMember ? 'Adding...' : 'Add Member'}
                      </button>
                    </div>

                    {/* Searchable User List */}
                    <div style={{ marginTop: '12px', maxHeight: '210px', overflowY: 'auto', borderRadius: '10px', border: `1px solid ${C.border}`, background: '#fff' }}>
                      {(() => {
                        const memberUuids = new Set(activeMembers.map(m => String(m.userUuid || '').toLowerCase()).filter(Boolean));
                        const memberNames = new Set(activeMembers.map(m => String(m.name || '').trim().toLowerCase()).filter(Boolean));
                        const query = addMemberName.trim().toLowerCase();
                        const candidates = availableUsers.filter((u) => {
                          if (memberUuids.has(u.uuid.toLowerCase())) return false;
                          if (memberNames.has(u.name.toLowerCase()) || memberNames.has(u.username.toLowerCase())) return false;
                          if (!query) return true;
                          return (
                            u.name.toLowerCase().includes(query) ||
                            u.username.toLowerCase().includes(query) ||
                            u.mail.toLowerCase().includes(query)
                          );
                        });
                        if (usersLoading) {
                          return <div style={{ padding: '12px 14px', fontSize: '13px', color: C.muted }}>Loading users…</div>;
                        }
                        if (candidates.length === 0) {
                          return <div style={{ padding: '12px 14px', fontSize: '13px', color: C.muted }}>{query ? 'No matching users found.' : 'All users are already members.'}</div>;
                        }
                        return candidates.map((u, idx) => {
                          const isPicked = selectedUserToAdd?.uuid === u.uuid;
                          return (
                            <div
                              key={u.uuid}
                              onClick={() => {
                                setSelectedUserToAdd(u);
                                setAddMemberName(u.name);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                padding: '9px 12px',
                                cursor: 'pointer',
                                background: isPicked ? '#ecfdf5' : '#fff',
                                borderBottom: idx < candidates.length - 1 ? `1px solid ${C.borderLight || '#f1f5f9'}` : 'none',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                                <div style={{ ...G.userMiniAvatarSmall, width: '30px', height: '30px', fontSize: '12px', backgroundColor: C.primary, color: '#fff', flexShrink: 0 }}>
                                  {u.name.charAt(0).toUpperCase()}
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: '13px', fontWeight: 700, color: C.heading, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {u.name}
                                  </div>
                                  {(u.username && u.username !== u.name) || u.mail ? (
                                    <div style={{ fontSize: '11px', color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {u.username !== u.name ? `@${u.username}` : ''}{u.username !== u.name && u.mail ? ' · ' : ''}{u.mail}
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={addingMember}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleAddMember(u);
                                }}
                                style={{
                                  background: '#10b981',
                                  color: '#fff',
                                  border: 'none',
                                  borderRadius: '8px',
                                  padding: '5px 10px',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                }}
                              >
                                + Add
                              </button>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                )}

                <h3 style={{ fontSize: '16px', color: '#334155', borderBottom: `1px solid ${C.border}`, paddingBottom: '8px', marginBottom: '16px' }}>
                  Active Members ({activeMembers.length})
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {activeMembers.map(m => {
                    const isOwnerRow = isGroupOwnerMember(m);
                    const isSelf = isSelfMember(m);
                    const followStatus = isSelf ? 'self' : getMemberFollowStatus(m);
                    const memberKey = String(m.userUuid || m.uid || m.username || m.name || m.id);
                    const followBusy = busyFollowMemberKey === memberKey;
                    const profileHandle = m.username || m.name || '';
                    return (
                      <div key={m.id || m.userUuid || m.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px', background: '#fff', borderRadius: '12px', border: `1px solid ${C.border}`, gap: '10px', flexWrap: 'wrap' }}>
                        <a
                          href={profileHandle ? `/profile?username=${encodeURIComponent(profileHandle)}` : '#'}
                          style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1, textDecoration: 'none' }}
                        >
                          <div style={{ ...G.userMiniAvatarSmall, backgroundColor: C.primary, color: '#fff' }}>
                            {m.name.charAt(0).toUpperCase()}
                          </div>
                          <span style={{ fontWeight: '600', color: C.heading, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</span>
                        </a>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                          <span style={{ fontSize: '12px', color: isOwnerRow ? '#5b21b6' : C.muted, fontWeight: '600', background: '#f0ebff', padding: '4px 8px', borderRadius: '6px' }}>
                            {isOwnerRow ? 'Owner' : m.role}
                          </span>
                          {!isSelf && (
                            <button
                              type="button"
                              disabled={followBusy}
                              onClick={() => handleToggleFollowMember(m)}
                              style={{
                                border: followStatus === 'none' ? 'none' : `1px solid ${C.border}`,
                                background:
                                  followStatus === 'following'
                                    ? '#eef2ff'
                                    : followStatus === 'requested'
                                      ? '#f8fafc'
                                      : C.primary,
                                color:
                                  followStatus === 'following'
                                    ? C.primary
                                    : followStatus === 'requested'
                                      ? C.muted
                                      : '#fff',
                                borderRadius: '8px',
                                padding: '5px 10px',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: followBusy ? 'wait' : 'pointer',
                                opacity: followBusy ? 0.65 : 1,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              {followStatus === 'following' ? (
                                <><UserCheck size={12} /> Following</>
                              ) : followStatus === 'requested' ? (
                                <>Requested</>
                              ) : (
                                <><UserPlus size={12} /> Follow</>
                              )}
                            </button>
                          )}
                          {canManageMembers && !isOwnerRow && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCommunityMember(m)}
                              style={{
                                border: '1px solid #fecaca',
                                background: '#fff5f5',
                                color: '#b91c1c',
                                borderRadius: '8px',
                                padding: '5px 10px',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Trash2 size={12} /> Remove
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Styled Exit Group Confirmation Modal */}
        {showLeaveConfirm && (
          <div style={G.modalOverlay} onClick={() => { if (!leavingGroup) setShowLeaveConfirm(false); }}>
            <div style={{ ...G.modalCard, padding: '24px' }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: C.heading }}>Exit Community?</h3>
                <button
                  type="button"
                  disabled={leavingGroup}
                  onClick={() => setShowLeaveConfirm(false)}
                  style={G.closeBtn}
                >
                  <X size={18} />
                </button>
              </div>
              <p style={{ margin: '0 0 20px', fontSize: '14px', color: C.muted, lineHeight: 1.5 }}>
                Leave <strong>&ldquo;{groupName}&rdquo;</strong>? You can rejoin after 24 hours.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  disabled={leavingGroup}
                  onClick={() => setShowLeaveConfirm(false)}
                  style={{ padding: '8px 16px', borderRadius: '8px', border: `1px solid ${C.border}`, background: '#fff', color: C.heading, fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={leavingGroup}
                  onClick={confirmLeaveCommunity}
                  style={{ padding: '8px 18px', borderRadius: '8px', border: 'none', background: '#dc2626', color: '#fff', fontSize: '13px', fontWeight: 700, cursor: leavingGroup ? 'wait' : 'pointer', opacity: leavingGroup ? 0.7 : 1 }}
                >
                  {leavingGroup ? 'Exiting...' : 'Exit Group'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      <PostLikesModal
        open={Boolean(likesModal)}
        onClose={() => setLikesModal(null)}
        likers={likesModal?.likers || []}
        totalCount={likesModal?.totalCount || 0}
      />
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={
          pendingDelete?.kind === 'member'
            ? 'Remove Member?'
            : pendingDelete?.kind === 'comment'
              ? 'Delete Comment?'
              : 'Delete Post?'
        }
        message={
          pendingDelete?.kind === 'member'
            ? `Remove ${pendingDelete?.member?.name || 'this member'} from "${groupName}"? They will no longer be a member.`
            : pendingDelete?.kind === 'comment'
              ? 'Are you sure you want to delete this comment?'
              : 'Are you sure you want to delete this post? This action cannot be undone.'
        }
        confirmLabel={pendingDelete?.kind === 'member' ? 'Remove' : 'Delete'}
        busy={deletingContent}
        onConfirm={confirmPendingCommunityDelete}
        onCancel={() => { if (!deletingContent) setPendingDelete(null); }}
      />
    </AppShell>
  );
}

const G = {
  toast: { position: 'fixed', bottom: '24px', right: '24px', background: C.heading, color: '#fff', padding: '14px 20px', borderRadius: '12px', fontWeight: 600, fontSize: '14px', zIndex: 9999, boxShadow: S.cardHover },
  layout: { maxWidth: '1080px', margin: '0 auto', padding: '24px 0', display: 'flex', flexDirection: 'column', gap: '32px' },

  // Hero
  heroWrap: { overflow: 'visible', paddingBottom: '24px', border: 'none' },
  heroCover: { height: '180px', position: 'relative', borderRadius: '24px 24px 0 0', overflow: 'hidden', padding: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' },
  backBtn: { background: 'rgba(255,255,255,0.2)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', padding: '8px 16px', borderRadius: '20px', fontSize: '13px', fontWeight: '600', cursor: 'pointer', zIndex: 10 },
  heroStatus: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: '600', color: '#fff', background: 'rgba(0,0,0,0.2)', backdropFilter: 'blur(4px)', padding: '6px 12px', borderRadius: '20px', zIndex: 10 },
  statusDot: { width: '8px', height: '8px', backgroundColor: '#10b981', borderRadius: '50%', boxShadow: '0 0 10px rgba(16,185,129,0.5)' },
  heroContent: { padding: '0 40px 24px', display: 'flex', alignItems: 'flex-start', gap: '24px', position: 'relative', zIndex: 20 },
  heroAvatarWrap: { marginTop: '-50px', position: 'relative' },
  heroAvatar: { width: '110px', height: '110px', borderRadius: '12px', backgroundColor: '#ffffff', border: '4px solid #ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '40px', fontWeight: '900', color: C.primary, flexShrink: 0, zIndex: 2, position: 'relative', boxShadow: S.card, overflow: 'hidden' },
  heroTextWrap: { flex: 1, paddingTop: '16px' },
  heroTitle: { margin: '0 0 6px 0', fontSize: '30px', fontWeight: '800', letterSpacing: '-0.5px', color: C.heading },
  heroDesc: { margin: 0, fontSize: '15px', color: C.text, lineHeight: '1.5', maxWidth: '600px' },
  joinBtnActive: { ...P.btn, padding: '10px 24px', fontSize: '14px', marginTop: '16px', display: 'flex', alignItems: 'center', gap: '8px' },

  // Grid layout
  mainGrid: { display: 'grid', gridTemplateColumns: '1fr 320px', gap: '28px', alignItems: 'start' },
  feedColumn: { display: 'flex', flexDirection: 'column', gap: '20px' },
  sidebarColumn: { position: 'sticky', top: '32px' },

  // Composer
  composerCard: { padding: '24px' },
  composerTop: { display: 'flex', gap: '16px', marginBottom: '16px' },
  userMiniAvatar: { width: '44px', height: '44px', borderRadius: '14px', backgroundColor: C.primarySoft, color: C.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '18px', flexShrink: 0 },
  textarea: { width: '100%', minHeight: '80px', borderRadius: '16px', padding: '16px', fontSize: '15px', fontFamily: 'inherit', resize: 'vertical' },
  composerActions: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '16px', borderTop: `1px solid ${C.borderLight}`, flexWrap: 'wrap', gap: '8px' },
  attachBtn: { fontWeight: '600', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', padding: '10px 16px', borderRadius: '12px' },
  postBtn: { color: '#fff', border: 'none', padding: '10px 24px', borderRadius: '12px', fontWeight: '700', fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' },

  // File Preview
  previewContainer: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '12px', padding: '8px 12px', backgroundColor: '#eff6ff', borderRadius: '8px', border: '1px solid #bfdbfe' },
  previewName: { fontSize: '13px', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '500' },
  previewRemove: { background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', display: 'flex', padding: '4px', borderRadius: '4px' },

  // Stream
  streamHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 4px 4px' },
  streamTitle: { fontSize: '18px', fontWeight: '800', color: C.heading, margin: 0 },
  streamFilter: { fontSize: '13px', color: C.muted, fontWeight: '500' },

  // Post Card
  postCard: { padding: '24px' },
  postHeader: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' },
  postUserAvatar: { width: '42px', height: '42px', borderRadius: '12px', background: C.primarySoft, color: C.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '16px' },
  postUserName: { fontWeight: '700', color: C.heading, fontSize: '15px' },
  postTime: { color: C.muted, fontSize: '12px', marginTop: '2px' },
  postText: { fontSize: '15px', color: '#334155', lineHeight: '1.6', margin: '0 0 16px 0' },
  postImageWrap: { width: '100%', borderRadius: '12px', overflow: 'hidden', marginBottom: '20px', border: `1px solid ${C.borderLight}`, background: C.bg },
  postImage: { width: '100%', display: 'block', maxHeight: '500px', objectFit: 'contain' },

  // Interactions
  interactionBar: { display: 'flex', gap: '8px', paddingBottom: '16px', borderBottom: `1px solid ${C.borderLight}` },
  actionBtn: { padding: '8px 16px', borderRadius: '10px', fontSize: '14px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' },

  // Comments
  commentSection: { display: 'flex', gap: '12px', marginTop: '16px' },
  userMiniAvatarSmall: { width: '36px', height: '36px', borderRadius: '10px', backgroundColor: C.primarySoft, color: C.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '14px', flexShrink: 0 },
  commentInput: { width: '100%', borderRadius: '20px', padding: '12px 48px 12px 16px', fontSize: '14px', boxSizing: 'border-box' },
  commentSubmitBtn: { position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: C.primary, cursor: 'pointer', padding: '4px', display: 'flex' },

  // Sidebar
  sidebarWidget: { padding: '24px' },
  widgetTitle: { margin: '0 0 12px 0', fontSize: '16px', fontWeight: '800', color: '#0f172a' },
  widgetText: { fontSize: '14px', color: '#475569', lineHeight: '1.6', margin: '0 0 24px 0' },
  statsGrid: { display: 'flex', gap: '12px', marginBottom: '24px' },
  statBox: { flex: 1, background: '#f8fafc', padding: '12px', borderRadius: '12px', border: '1px solid #f1f5f9' },
  statLabel: { fontSize: '11px', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: '700', marginBottom: '4px' },
  statValue: { fontSize: '20px', fontWeight: '800', color: '#0f172a' },
  viewAllBtn: { width: '100%', padding: '10px', borderRadius: '10px', fontWeight: '600', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer' },

  // Modal
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.4)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999 },
  modalCard: { background: '#ffffff', borderRadius: '12px', width: '100%', maxWidth: '450px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', overflow: 'hidden' },
  modalHeader: { padding: '20px 24px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  closeBtn: { background: 'none', border: 'none', fontSize: '20px', color: '#64748b', cursor: 'pointer', display: 'flex', alignItems: 'center' },

  loading: { textAlign: 'center', padding: '60px 0', color: '#64748b', fontSize: '14px', fontWeight: 600, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' },
  spinner: { width: '28px', height: '28px', border: '3px solid #f1f5f9', borderTopColor: '#3b82f6', borderRadius: '50%', animation: 'spin 1s linear infinite' },
  empty: { textAlign: 'center', padding: '60px 20px', color: '#64748b', fontSize: '15px' }
};
