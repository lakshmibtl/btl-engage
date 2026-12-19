'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import {
  Grid, Users, Mail, Pencil, Plus, UserPlus, UserCheck, Atom, Building2,
  Plug, Palette, Database, Crown, ArrowLeft, FolderUp, Save, MapPin, Lock,
  Camera, Image as ImageIcon, Check, User, Eye, Trash2, Play, Search, X, Globe, ChevronDown
} from 'lucide-react';
import AppShell from '../../components/Appshell';
import ImageCropModal from '../../components/ImageCropModal';
import useResponsive from '../../lib/useResponsive';
import { useSearchParams } from 'next/navigation';
import { C, G, S, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import { toast } from '../../lib/toast';
import { followUser, removeFollower, matchesFollowRow, respondToFollowRequest, toggleFollowBackFromNotification } from '../../lib/drupalFollow';
import { notifyFollowers } from '../../lib/notifications';
import { notifyMentionedUsers, renderMentionText } from '../../lib/mentions';
import MentionInput from '../../components/MentionInput';
import { fetchCurrentSessionUser, resetCurrentSessionUserCache, rewriteMediaUrl, avatarProxyUrl } from '../../lib/session';
import { compressImageFile } from '../../lib/imageProcess';
import {
  assertAuthenticated,
  ensurePostVideoField,
  friendlyMediaError,
  isVideoFile,
  uploadPostBinary,
} from '../../lib/postMedia';
import { isPostOwner, patchPostText, deletePostEntity } from '../../lib/postCrud';
import { isAdminPortalRole } from '../../lib/authRole';
import MediaUploadModal from '../../components/MediaUploadModal';
import ConfirmDialog from '../../components/ConfirmDialog';
import { PRESET_AVATARS, presetAvatarToPngDataUrl, getPresetAvatarPreviewUrl } from '../../lib/presetAvatars';

const API = `${getApiUrl()}/jsonapi`;
const API_BASE = getApiUrl();

async function recordActivityLog(message) {
  try {
    const tokenRes = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
    const csrfToken = (await tokenRes.text()).trim();
    await fetch(`${getApiUrl()}/jsonapi/activity/activity`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/vnd.api+json',
        Accept: 'application/vnd.api+json',
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({
        data: {
          type: 'activity--activity',
          attributes: {
            field_activity_message: message,
            field_activity_output: message
          }
        }
      })
    });
  } catch (e) {
    console.error('Activity log save failed:', e);
  }
}

const GRADIENTS = [
  'linear-gradient(135deg,#667eea,#764ba2)',
  'linear-gradient(135deg,#f093fb,#f5576c)',
  'linear-gradient(135deg,#4facfe,#00f2fe)',
  'linear-gradient(135deg,#43e97b,#38f9d7)',
  'linear-gradient(135deg,#fa709a,#fee140)',
  'linear-gradient(135deg,#30cfd0,#330867)',
];

function resolveAvatarUrl(json) {
  if (!json || !Array.isArray(json.included)) return null;
  const baseUrl = getApiUrl().replace(/\/jsonapi\/?$/, '');
  for (const inc of json.included) {
    if (inc.type !== 'file--file') continue;
    const uri = inc.attributes?.uri;
    let url = uri?.url || '';
    if (!url && uri?.value?.startsWith('public://')) {
      url = `/sites/default/files/${uri.value.substring('public://'.length)}`;
    }
    if (!url) continue;
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return url;
    }
    if (url.startsWith('/')) {
      return `${baseUrl}${url}`;
    }
    return `${baseUrl}/${url}`;
  }
  return null;
}

function readText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return v.value || '';
  return String(v);
}

function dataUrlToBlob(dataUrl) {
  try {
    const [meta, b64] = dataUrl.split(',');
    const mime = (meta.match(/data:(.*?);/) || [])[1] || 'image/png';
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  } catch (e) {
    return null;
  }
}

// Detect old demo/fake posts so we can purge them
const isDemoPost = (p) =>
  p?.id === 'p1' ||
  p?.author === 'Sarah Johnson' ||
  p?.tag === 'ANNOUNCEMENT' ||
  (p?.id || '').startsWith('demo-');

const HIGHLIGHTS = [
  { label: 'React' }, { label: 'Architecture' },
  { label: 'APIs' }, { label: 'Design' },
  { label: 'Drupal' }, { label: 'Leadership' },
];

const skillIcon = {
  React: Atom,
  Architecture: Building2,
  APIs: Plug,
  Design: Palette,
  Drupal: Database,
  Leadership: Crown,
};

async function getCsrfToken() {
  const res = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
  if (!res.ok) throw new Error('Could not get CSRF token');
  return (await res.text()).trim();
}

function ProfileContent() {
  const searchParams = useSearchParams();
  const targetUsername = searchParams.get('username');
  const [sessionUser, setSessionUser] = useState(null);
  const loggedInUsername = sessionUser?.username || sessionUser?.name || '';
  const isMe = !targetUsername || (
    (!!loggedInUsername && targetUsername.toLowerCase() === loggedInUsername.toLowerCase()) ||
    (!!sessionUser?.name && targetUsername.toLowerCase() === sessionUser.name.toLowerCase())
  );
  const activeUsername = targetUsername || loggedInUsername;

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState('');
  const [activeTab, setActiveTab] = useState('posts');
  const [showComposer, setShowComposer] = useState(false);
  const { isMobile } = useResponsive();

  const [name, setName] = useState('');
  const [role, setRole] = useState('Employee');
  const [department, setDepartment] = useState('General');
  const [location, setLocation] = useState('Remote');
  const [bio, setBio] = useState('');
  const [avatar, setAvatar] = useState(null);
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarUrlDraft, setAvatarUrlDraft] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState(null);
  const [cropSrc, setCropSrc] = useState(null);
  const [cropFileName, setCropFileName] = useState('avatar.jpg');

  const [posts, setPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [viewingPost, setViewingPost] = useState(null);
  const [newPostText, setNewPostText] = useState('');
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [showMediaModal, setShowMediaModal] = useState(false);
  const [postingLoading, setPostingLoading] = useState(false);
  const [postVisibility, setPostVisibility] = useState('1');
  const [isVisibilityMenuOpen, setIsVisibilityMenuOpen] = useState(false);

  const [myGroups, setMyGroups] = useState([]);
  const [allGroups, setAllGroups] = useState([]);
  const [groupsLoading, setGroupsLoading] = useState(false);

  const [invitations, setInvitations] = useState([]);
  const [eventEnrollments, setEventEnrollments] = useState([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);

  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [followersList, setFollowersList] = useState([]);
  const [followingList, setFollowingList] = useState([]);
  const [followModal, setFollowModal] = useState(null);
  const [followModalSearch, setFollowModalSearch] = useState('');
  const [confirmRemoveFollower, setConfirmRemoveFollower] = useState(null);
  const [removingFollowKey, setRemovingFollowKey] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [isFollowing, setIsFollowing] = useState(false);
  const [isRequested, setIsRequested] = useState(false);
  const [requestsSent, setRequestsSent] = useState([]);
  const [requestsReceived, setRequestsReceived] = useState([]);
  const [acceptedFollowBacks, setAcceptedFollowBacks] = useState([]);
  const [followId, setFollowId] = useState(null);
  const [pendingDeletePost, setPendingDeletePost] = useState(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [editingPost, setEditingPost] = useState(null);
  const [editPostText, setEditPostText] = useState('');
  const [savingPostEdit, setSavingPostEdit] = useState(false);

  const API_ENDPOINT = `${API}/profile/profile`;

  const showToast = (msg) => {
    if (/fail|error|offline|reject|could not/i.test(msg)) toast.error(msg);
    else toast.success(msg);
  };

  const handle = (name || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');

  const initials = (name || '?').substring(0, 2).toUpperCase();

  const isValidUuid = (v) =>
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(v || '');

  const getUserUuidByUsername = async (username) => {
    try {
      if (!username) return null;
      // First try exact username match
      let res = await fetch(
        `${API}/user/user?filter[name]=${encodeURIComponent(username)}`,
        {
          credentials: 'include',
          headers: { Accept: 'application/vnd.api+json' },
          cache: 'no-store',
        }
      );
      if (res.ok) {
        const json = await res.json();
        const user = json?.data?.[0];
        if (user) {
          return {
            uuid: user.id || null,
            uid: user.attributes?.drupal_internal__uid ?? null,
          };
        }
      }
      // Fallback: search by display_name
      res = await fetch(
        `${API}/user/user?filter[field_display_name]=${encodeURIComponent(username)}`,
        {
          credentials: 'include',
          headers: { Accept: 'application/vnd.api+json' },
          cache: 'no-store',
        }
      );
      if (res.ok) {
        const json = await res.json();
        const user = json?.data?.[0];
        if (user) {
          return {
            uuid: user.id || null,
            uid: user.attributes?.drupal_internal__uid ?? null,
          };
        }
      }
      return null;
    } catch (error) {
      console.error('GET USER UUID ERROR:', error);
      return null;
    }
  };

  const fetchProfileFromAPI = async () => {
    setLoading(true);
    try {
      const url = `${getApiUrl()}/profile_proxy_v3.php` + (activeUsername ? `?username=${encodeURIComponent(activeUsername)}` : '');
      const res = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
      if (res.ok) {
        const json = await res.json();
        if (json.data && json.data.length > 0) {
          const first = json.data[0];
          const attr = first.attributes || {};

          let finalName =
            attr.field_display_name ||
            [attr.field_profile_first_name, attr.field_profile_last_name].filter(Boolean).join(' ') ||
            attr.profile_name ||
            activeUsername;
          if (!finalName || finalName.trim() === '') finalName = activeUsername;

          const realUserInfo = await getUserUuidByUsername(activeUsername);

          const mapped = {
            id: first.id,
            // IMPORTANT: this must be the Drupal USER UUID, not the profile entity UUID.
            userUuid: realUserInfo?.uuid || null,
            userUid: realUserInfo?.uid || null,
            name: finalName,
            role: attr.field_job_title || attr.field_profile_function || 'Member',
            department: attr.field_department || attr.field_profile_organization || 'General',
            location: attr.field_location || attr.field_profile_location || 'Remote',
            bio: attr.field_bio || attr.field_profile_self_introduction || '',
            avatar: rewriteMediaUrl(
              attr.avatar_proxy ||
              attr.field_profile_image ||
              attr.field_user_avatar ||
              (isMe ? sessionUser?.avatar : null) ||
              null
            )
          };

          setProfile(mapped);
          setName(mapped.name);
          setRole(mapped.role);
          setDepartment(mapped.department);
          setLocation(mapped.location);
          setBio(mapped.bio);
          setAvatar(mapped.avatar || null);
          setAvatarFile(null);
          setAvatarUrlDraft('');

          fetchFollowData(mapped.userUuid, activeUsername || mapped.name);
         

          setLoading(false);
          return;
        }
      }
    } catch (e) { }

    let fallbackName = activeUsername;
    let fallbackRole = 'Member';
    const fallbackAvatar = isMe ? (rewriteMediaUrl(sessionUser?.avatar) || null) : null;
    let resolvedUserUuid = isMe ? (sessionUser?.uuid || null) : null;
    let resolvedUserUid = isMe ? (sessionUser?.uid || null) : null;
    if (!resolvedUserUuid && activeUsername) {
      const realUserInfo = await getUserUuidByUsername(activeUsername);
      resolvedUserUuid = realUserInfo?.uuid || null;
      resolvedUserUid = realUserInfo?.uid || null;
    }

    const def = {
      id: null,
      userUuid: resolvedUserUuid,
      userUid: resolvedUserUid,
      name: fallbackName,
      role: fallbackRole,
      department: 'General',
      location: 'Remote',
      bio: '',
      avatar: fallbackAvatar
    };

    setProfile(def);
    setName(fallbackName);
    setRole(fallbackRole);
    setAvatar(fallbackAvatar);
    fetchFollowData(def.userUuid, activeUsername || fallbackName);
    
    setLoading(false);
  };

  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        if (me?.authenticated) setSessionUser(me);
      })
      .catch(() => {
        setSessionUser(null);
      });
  }, []);

  
  const fetchFollowData = async (userUuid, profileNameHint) => {
    try {
      if (!userUuid && !profileNameHint) {
      setFollowersCount(0);
      setFollowingCount(0);
      setFollowersList([]);
      setFollowingList([]);
      setIsFollowing(false);
      setIsRequested(false);
      setRequestsSent([]);
      setRequestsReceived([]);
        return;
      }
      const res = await fetch(`${getApiUrl()}/follow_proxy.php`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`Follow API error: ${res.status}`);
      }
      const json = await res.json();
      const rows = Array.isArray(json.data) ? json.data : [];

      const currentUserUuid = String(
        json.current_user?.uuid || sessionUser?.uuid || ''
      ).toLowerCase();
      const currentUserUid = String(
        json.current_user?.uid || sessionUser?.uid || ''
      );
      const profileUuid = String(userUuid || '').toLowerCase();
      const profileUid = String(profile?.userUid || currentUserUid || '').toLowerCase();
      const profileName = String(
        profileNameHint || activeUsername || name || ''
      ).toLowerCase();

      const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

      const sameTarget = (row) => {
        const tUuid = String(row.target_uuid || row.targetUuid || '').toLowerCase();
        const tUid = String(row.target_uid || row.targetUid || '').toLowerCase();
        const tName = String(row.target_name || row.targetName || '').toLowerCase();
        if (profileUuid && tUuid && tUuid === profileUuid) return true;
        if (profileUid && tUid && tUid === profileUid) return true;
        if (normalize(profileName) && normalize(tName) && normalize(profileName) === normalize(tName)) return true;
        if (profileName && tName && profileName === tName) return true;
        return false;
      };

      const sameFollowerMe = (row) => {
        const fUuid = String(
          row.follower_uuid || row.followerUuid || row.source_uuid || row.sourceUuid || ''
        ).toLowerCase();
        const fUid = String(
          row.follower_uid || row.followerUid || row.source_uid || row.sourceUid || ''
        );
        return (
          (currentUserUuid && fUuid && fUuid === currentUserUuid) ||
          (currentUserUid && fUid && fUid === currentUserUid)
        );
      };

      const followers = rows.filter(sameTarget);

      const following = rows.filter((row) => {
        const fUuid = String(
          row.follower_uuid || row.followerUuid || row.source_uuid || row.sourceUuid || ''
        ).toLowerCase();
        const fUid = String(
          row.follower_uid || row.followerUid || row.source_uid || row.sourceUid || ''
        ).toLowerCase();
        const fName = String(
          row.follower_name || row.followerName || ''
        ).toLowerCase();
        if (profileUuid && fUuid && fUuid === profileUuid) return true;
        if (profileUid && fUid && fUid === profileUid) return true;
        if (normalize(profileName) && normalize(fName) && normalize(profileName) === normalize(fName)) return true;
        if (profileName && fName && profileName === fName) return true;
        return false;
      });

      setFollowersCount(followers.length);
      setFollowingCount(following.length);
      setFollowersList(followers.map((row) => ({
        name: row.follower_name || row.followerName || 'User',
        uuid: row.follower_uuid || row.followerUuid || '',
        uid: row.follower_uid || row.followerUid || row.source_uid || row.sourceUid || '',
      })).filter((u) => u.name));
      setFollowingList(following.map((row) => ({
        name: row.target_name || row.targetName || 'User',
        uuid: row.target_uuid || row.targetUuid || '',
        uid: row.target_uid || row.targetUid || '',
      })).filter((u) => u.name));
      const sent = Array.isArray(json.requests_sent) ? json.requests_sent : [];
      const received = Array.isArray(json.requests_received) ? json.requests_received : [];
      const amFollowing = rows.some((row) => sameFollowerMe(row) && sameTarget(row));
      const amRequested = !amFollowing && sent.some((req) => sameTarget(req));
      setRequestsSent(sent);
      setRequestsReceived(received);
      setIsFollowing(amFollowing);
      setIsRequested(amRequested);
    } catch (error) {
      console.error('FOLLOW DATA ERROR:', error);
      setFollowersCount(0);
      setFollowingCount(0);
      setFollowersList([]);
      setFollowingList([]);
      setRequestsSent([]);
      setRequestsReceived([]);
      setIsFollowing(false);
      setIsRequested(false);
    }
  };

  const handleRemoveFollower = async (follower) => {
    const key = follower?.uuid || follower?.uid || follower?.name;
    if (!key || removingFollowKey) return;
    setRemovingFollowKey(key);
    try {
      const res = await removeFollower({
        followerUid: follower.uid || null,
        followerUuid: follower.uuid || null,
        followerName: follower.name || null,
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        const msg = j?.error === 'Target user required'
          ? 'Could not remove follower on backend: pull open_social/follow_proxy.php on server'
          : (j?.error || `HTTP ${res.status}`);
        showToast(`Could not remove follower: ${msg}`);
        return;
      }
      await fetchFollowData(profile?.userUuid || null, activeUsername || name);
      showToast(`Removed ${follower.name} from followers`);
      recordActivityLog(`user You removed follower ${follower.name}`);
    } catch (error) {
      console.error('REMOVE FOLLOWER ERROR:', error);
      showToast('Could not remove follower');
    } finally {
      setRemovingFollowKey(null);
    }
  };

  const handleUnfollowFromModal = async (target) => {
    const key = target?.uuid || target?.uid || target?.name;
    if (!key || removingFollowKey) return;
    setRemovingFollowKey(key);
    try {
      const res = await followUser({
        targetUid: target.uid || null,
        targetUuid: target.uuid || null,
        targetName: target.name || null,
        follow: false,
      });
      if (!res.ok) {
        showToast(`Could not unfollow (HTTP ${res.status})`);
        return;
      }
      await fetchFollowData(profile?.userUuid || null, activeUsername || name);
      showToast(`Unfollowed ${target.name}`);
      recordActivityLog(`user You unfollowed ${target.name}`);
    } catch (error) {
      console.error('UNFOLLOW ERROR:', error);
      showToast('Could not unfollow user');
    } finally {
      setRemovingFollowKey(null);
    }
  };

  useEffect(() => {
    if (!profile?.userUuid) return undefined;
    const onFollowUpdated = () => fetchFollowData(profile.userUuid, activeUsername || name);
    window.addEventListener('btl:follow-updated', onFollowUpdated);
    return () => window.removeEventListener('btl:follow-updated', onFollowUpdated);
  }, [profile?.userUuid, activeUsername, name]);

  const handleProfileFollowRequestDecision = async (req, accept) => {
    const key = req?.id || req?.follower_uid || req?.follower_name;
    if (!key || removingFollowKey) return;
    setRemovingFollowKey(key);
    try {
      const res = await respondToFollowRequest({
        requestId: req.id,
        followerUid: req.follower_uid,
        followerUuid: req.follower_uuid,
        followerName: req.follower_name,
        accept,
      });
      if (!res.ok) {
        showToast('Could not update follow request');
        return;
      }
      if (accept) {
        setAcceptedFollowBacks((prev) => {
          const keyId = req.follower_uuid || req.follower_uid || req.follower_name;
          if (prev.some((x) => (x.follower_uuid || x.follower_uid || x.follower_name) === keyId)) return prev;
          return [...prev, { ...req, reverseStatus: res.data?.reverse_status || 'none' }];
        });
      }
      await fetchFollowData(profile?.userUuid || null, activeUsername || name);
      showToast(accept ? `Accepted ${req.follower_name}'s follow request` : `Declined ${req.follower_name}'s follow request`);
    } catch (_) {
      showToast('Could not update follow request');
    } finally {
      setRemovingFollowKey(null);
    }
  };

  const handleAcceptedFollowBack = async (req, currentStatus) => {
    const key = req?.id || req?.follower_uid || req?.follower_name;
    if (!key || removingFollowKey) return;
    setRemovingFollowKey(key);
    try {
      const res = await toggleFollowBackFromNotification(req, currentStatus);
      if (!res.ok) {
        showToast('Could not update follow status');
        return;
      }
      setAcceptedFollowBacks((prev) => prev.map((x) => (
        (x.id || x.follower_uid || x.follower_name) === key
          ? { ...x, reverseStatus: res.reverseStatus }
          : x
      )));
      await fetchFollowData(profile?.userUuid || null, activeUsername || name);
      showToast(
        res.reverseStatus === 'requested'
          ? `Follow request sent to ${req.follower_name}`
          : res.reverseStatus === 'none'
            ? `Cancelled follow request to ${req.follower_name}`
            : `Now following ${req.follower_name}`
      );
    } catch (_) {
      showToast('Could not update follow status');
    } finally {
      setRemovingFollowKey(null);
    }
  };

  const handleFollowBackFromModal = async (target, alreadyRequested = false) => {
    const key = target?.uuid || target?.uid || target?.name;
    if (!key || removingFollowKey) return;
    setRemovingFollowKey(key);
    const action = alreadyRequested ? 'cancel_request' : 'follow';
    try {
      const res = await followUser({
        targetUid: target.uid || null,
        targetUuid: target.uuid || null,
        targetName: target.name || null,
        action,
      });
      if (!res.ok) {
        showToast(`Could not update request (HTTP ${res.status})`);
        return;
      }
      await fetchFollowData(profile?.userUuid || null, activeUsername || name);
      showToast(alreadyRequested ? `Cancelled follow request to ${target.name}` : `Follow request sent to ${target.name}`);
    } catch (error) {
      console.error('FOLLOW BACK ERROR:', error);
      showToast('Could not update follow request');
    } finally {
      setRemovingFollowKey(null);
    }
  };

  const handleToggleFollowProfile = async () => {
    const targetUuid = profile?.userUuid || null;
    if (!isValidUuid(targetUuid)) {
      console.error('Invalid target user UUID:', targetUuid);
      showToast('User UUID is missing');
      return;
    }

    const action = isFollowing ? 'unfollow' : isRequested ? 'cancel_request' : 'follow';
    try {
      const res = await followUser({
        targetUuid: targetUuid,
        targetUid: profile?.userUid || null,
        targetName: activeUsername,
        action,
      });
      const json = await res.json().catch(() => ({}));
      const status = json?.follow_status;

      if (status === 'following') {
        setIsFollowing(true);
        setIsRequested(false);
      } else if (status === 'requested') {
        setIsFollowing(false);
        setIsRequested(true);
      } else if (status === 'none') {
        setIsFollowing(false);
        setIsRequested(false);
      }

      await fetchFollowData(targetUuid, activeUsername || name);

      if (action === 'follow' && status !== 'following') {
        showToast(`Follow request sent to ${name}`);
      } else if (action === 'cancel_request') {
        showToast(`Cancelled follow request to ${name}`);
      } else {
        showToast(`Unfollowed ${name}`);
        recordActivityLog(`user You unfollowed ${name}`);
      }
    } catch (error) {
      console.error('FOLLOW TOGGLE ERROR:', error);
      showToast('Could not update follow');
    }
  };

  const saveAvatarToDrupal = async () => {
    // Prefer raw File from the picker (avoids huge/truncated data-URL in a text input).
    if (!avatarFile && !(avatar && avatar.startsWith('data:'))) {
      return { ok: true, avatar: avatar || null, skipped: true };
    }
    try {
      let res;
      if (avatarFile) {
        const body = new FormData();
        body.append('avatar', avatarFile, avatarFile.name || `avatar-${Date.now()}.jpg`);
        res = await fetch(`${getApiUrl()}/avatar_upload_proxy.php`, {
          method: 'POST',
          credentials: 'include',
          body,
        });
      } else {
        res = await fetch(`${getApiUrl()}/avatar_upload_proxy.php`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ image_base64: avatar }),
        });
      }
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch (_) { /* ignore */ }
      if (!res.ok || json?.status !== 'success') {
        console.error('Avatar upload failed:', res.status, text);
        return { ok: false, message: json?.message || `Avatar upload failed (${res.status})` };
      }
      const proxied = json.uid
        ? avatarProxyUrl({ uid: json.uid, v: Date.now() })
        : rewriteMediaUrl(json.avatar || null);
      return { ok: true, avatar: proxied };
    } catch (err) {
      console.error('Avatar upload to Drupal failed:', err);
      return { ok: false, message: err?.message || 'Avatar upload failed' };
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const errors = {};
    const trimmedName = (name || '').trim();
    if (trimmedName.length < 2) errors.name = 'Name is required (at least 2 characters).';
    if (trimmedName.length > 80) errors.name = 'Name must be 80 characters or fewer.';
    if ((role || '').trim().length > 80) errors.role = 'Role must be 80 characters or fewer.';
    if ((department || '').trim().length > 80) errors.department = 'Department must be 80 characters or fewer.';
    if ((location || '').trim().length > 80) errors.location = 'Location must be 80 characters or fewer.';
    if ((bio || '').length > 500) errors.bio = 'Bio must be 500 characters or fewer.';
    const urlDraft = (avatarUrlDraft || '').trim();
    if (urlDraft && !/^https?:\/\//i.test(urlDraft)) {
      errors.avatarUrl = 'Avatar URL must start with http:// or https://';
    }
    if (avatarFile && avatarFile.size > 5 * 1024 * 1024) {
      errors.avatar = 'Avatar image must be 5 MB or smaller.';
    }
    setFormErrors(errors);
    if (Object.keys(errors).length) {
      showToast('Please fix the highlighted fields.');
      return;
    }

    let uuid = isValidUuid(profile?.id) ? profile.id : null;
    let userUuid = isValidUuid(profile?.userUuid) ? profile.userUuid : null;

    if (!userUuid) {
      try {
        const userRes = await fetch(
          `${API}/user/user?filter[name]=${encodeURIComponent(activeUsername)}`,
          { credentials: 'include', headers: { Accept: 'application/vnd.api+json' } }
        );
        if (userRes.ok) {
          const uj = await userRes.json();
          if (uj.data && uj.data[0]) userUuid = uj.data[0].id;
        }
      } catch (err) { }
    }

    let token = null;
    try { token = await getCsrfToken(); } catch (err) { }

    const [firstName, ...restName] = (name.trim() || activeUsername).split(/\s+/);
    const lastName = restName.join(' ');

    let attrs = {
      field_display_name: name.trim(),
      field_profile_first_name: firstName,
      ...(lastName ? { field_profile_last_name: lastName } : {}),
      field_job_title: role.trim(),
      field_profile_function: role.trim(),
      field_department: department.trim(),
      field_profile_organization: department.trim(),
      field_location: location.trim(),
      field_profile_location: location.trim(),
      field_bio: { value: bio.trim() },
      field_profile_self_introduction: { value: bio.trim() },
    };

    const doRequest = (attributes) => fetch(`${getApiUrl()}/profile_proxy_v3.php`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        data: {
          type: 'profile--profile',
          attributes
        }
      })
    });

    let nextAvatar = avatar;
    try {
      const res = await doRequest(attrs);
      if (!res.ok) {
        const lastErrorText = await res.text();
        console.error('Profile save failed:', res?.status, lastErrorText);
        let msg = `Update failed (Status: ${res?.status})`;
        try {
          const ej = JSON.parse(lastErrorText);
          if (ej?.message) msg = ej.message;
        } catch (err) { }
        showToast(msg);
        return;
      }

      try {
        const saved = await res.json();
        if (saved?.id) uuid = saved.id;
      } catch (err) { }

      if (avatarFile || (avatar && avatar.startsWith('data:'))) {
        const uploaded = await saveAvatarToDrupal();
        if (!uploaded.ok) {
          showToast(uploaded.message || 'Avatar upload failed');
          return;
        }
        if (uploaded.avatar) nextAvatar = uploaded.avatar;
      } else if (avatarUrlDraft && /^https?:\/\//i.test(avatarUrlDraft.trim())) {
        // Pasted remote URL — keep as display URL only (Drupal stores uploaded files).
        nextAvatar = rewriteMediaUrl(avatarUrlDraft.trim());
      }

      // Refresh session so Appshell / home pick up the new avatar proxy URL.
      resetCurrentSessionUserCache();
      try {
        const fresh = await fetchCurrentSessionUser({ force: true });
        if (fresh?.uid) {
          nextAvatar = avatarProxyUrl({ uid: fresh.uid, v: Date.now() });
        } else if (fresh?.avatar) {
          nextAvatar = rewriteMediaUrl(fresh.avatar);
        }
      } catch (_) { /* keep local avatar */ }
      if (nextAvatar) nextAvatar = rewriteMediaUrl(nextAvatar) || nextAvatar;
      setAvatar(nextAvatar);
      setAvatarFile(null);
      setAvatarUrlDraft('');
      setSelectedPresetId(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('openserver:session-updated'));
      }

      showToast('Profile saved!');
    } catch (err) {
      console.error('Error updating profile:', err);
      showToast('Network error during update');
      return;
    }

    const updated = {
      ...profile,
      id: uuid || profile?.id,
      userUuid: userUuid || profile?.userUuid,
      name: name.trim(),
      role: role.trim(),
      department: department.trim(),
      location: location.trim(),
      bio: bio.trim(),
      avatar: nextAvatar
    };
    setProfile(updated);
    recordActivityLog(`edit Profile updated for ${name.trim()}`);
    setActiveTab('posts');
  };

  const handleAvatarUpload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please choose an image file');
      setFormErrors((p) => ({ ...p, avatar: 'Please choose an image file (JPG, PNG, or GIF).' }));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showToast('Image is too large (max 8 MB before crop)');
      setFormErrors((p) => ({ ...p, avatar: 'Image is too large (max 8 MB).' }));
      return;
    }
    setFormErrors((p) => ({ ...p, avatar: undefined }));
    // Open crop modal; compressed File is set on confirm.
    if (cropSrc && cropSrc.startsWith('blob:')) {
      try { URL.revokeObjectURL(cropSrc); } catch (_) { /* ignore */ }
    }
    const src = URL.createObjectURL(file);
    setCropFileName(file.name || 'avatar.jpg');
    setCropSrc(src);
  };

  const handleCropCancel = () => {
    if (cropSrc && cropSrc.startsWith('blob:')) {
      try { URL.revokeObjectURL(cropSrc); } catch (_) { /* ignore */ }
    }
    setCropSrc(null);
  };

  const handleCropConfirm = (file) => {
    if (cropSrc && cropSrc.startsWith('blob:')) {
      try { URL.revokeObjectURL(cropSrc); } catch (_) { /* ignore */ }
    }
    setCropSrc(null);
    setAvatarFile(file);
    setAvatarUrlDraft('');
    setSelectedPresetId(null);
    const preview = URL.createObjectURL(file);
    setAvatar(preview);
    showToast(`Cropped & compressed (${Math.round(file.size / 1024)} KB) — press Submit to save`);
  };

  const handleSelectPresetAvatar = async (preset) => {
    try {
      const pngDataUrl = await presetAvatarToPngDataUrl(preset, 256);
      setAvatarFile(null);
      setAvatarUrlDraft('');
      setSelectedPresetId(preset.id);
      setFormErrors((p) => ({ ...p, avatar: undefined, avatarUrl: undefined }));
      setAvatar(pngDataUrl);
      showToast(`Selected "${preset.label}" avatar — click Submit to save`);
    } catch (_) {
      showToast('Could not select avatar');
    }
  };

  const handleAvatarImgError = () => {
    // Don't wipe a freshly selected local preview.
    if (avatarFile || (avatar && (avatar.startsWith('data:') || avatar.startsWith('blob:')))) return;
    setAvatar(null);
  };

  const loadPosts = async () => {
    setPostsLoading(true);
    try {
      const apiBase = getApiUrl();
      const apiJson = `${apiBase}/jsonapi`;
      const [postRes, photoRes, metaRes] = await Promise.all([
        fetch(`${apiJson}/post/post?include=user_id&sort=-created&page[limit]=50`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/vnd.api+json' },
        })
          .then(r => r.ok ? r.json() : null).catch(() => null),
        fetch(`${apiJson}/post/photo?include=user_id,field_post_image,field_post_video&sort=-created&page[limit]=50`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/vnd.api+json' },
        })
          .then(r => r.ok ? r.json() : null).catch(() => null),
        fetch(`${apiBase}/post_meta_proxy.php`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        })
          .then(r => r.ok ? r.json() : {}).catch(() => ({}))
      ]);
      const followingMeta = metaRes?.visibility || {};

      let all = [];
      const usersMap = {};
      const userHandlesMap = {};
      const filesMap = {};

      const processJson = (json) => {
        if (json.included) {
          json.included.forEach(inc => {
            if (inc.type === 'user--user') {
              usersMap[inc.id] = inc.attributes?.display_name || inc.attributes?.name || 'Community Member';
              userHandlesMap[inc.id] = inc.attributes?.name || '';
            }
            if (inc.type === 'file--file') {
              filesMap[inc.id] = `${apiBase}/post_image.php?file_id=${encodeURIComponent(inc.id)}`;
            }
          });
        }
        if (json.data) {
          all = [...all, ...json.data.filter((p) => {
            const rel = p.relationships?.field_recipient_group?.data;
            return Array.isArray(rel) ? rel.length === 0 : !(rel && rel.id);
          }).map(p => {
            const uid = p.relationships?.user_id?.data?.id;
            const authorName = uid ? usersMap[uid] : (p.attributes?.field_author_name || 'Community Member');
            const authorUsername = uid ? (userHandlesMap[uid] || '') : '';
            let postImg = null;
            let postImgs = [];
            let postVideos = [];
            if (p.type === 'post--photo') {
              const fileRel = p.relationships?.field_post_image?.data;
              const fileIds = Array.isArray(fileRel) ? fileRel.map(r => r?.id).filter(Boolean) : (fileRel?.id ? [fileRel.id] : []);
              postImgs = fileIds.map(fid => filesMap[fid] || `${apiBase}/post_image.php?file_id=${encodeURIComponent(fid)}`);
              postImg = postImgs[0] || null;
              const videoRel = p.relationships?.field_post_video?.data;
              const videoIds = Array.isArray(videoRel) ? videoRel.map(r => r?.id).filter(Boolean) : (videoRel?.id ? [videoRel.id] : []);
              postVideos = videoIds.map(fid => filesMap[fid] || `${apiBase}/post_image.php?file_id=${encodeURIComponent(fid)}`);
            }
            return {
              id: p.id,
              type: p.type,
              text: p.attributes?.field_post?.value || p.attributes?.body?.value || '(no text)',
              created: p.attributes?.created,
              author: authorName,
              authorUsername,
              userId: uid,
              image: postImg,
              images: postImgs,
              videos: postVideos,
              visibility: followingMeta[p.id] === 'following' || String(p.attributes?.field_visibility || '1') === '3'
                ? '3'
                : String(p.attributes?.field_visibility || '1')
            };
          })];
        }
      };

      if (postRes) processJson(postRes);
      if (photoRes) processJson(photoRes);

      const targetHandleLower = String(activeUsername || '').trim().toLowerCase();
      const matchedUuidFromFeed = targetHandleLower
        ? Object.entries(userHandlesMap).find(([, uname]) => String(uname || '').trim().toLowerCase() === targetHandleLower)?.[0] || null
        : null;
      const targetUserUuid =
        profile?.userUuid ||
        matchedUuidFromFeed ||
        (isMe ? sessionUser?.uuid || null : null);

      all = all.filter((p) => {
        if (!targetUserUuid && !targetHandleLower) return false;
        // Prefer exact Drupal user UUID match for the viewed profile (never mix in viewer's own UUID when viewing someone else).
        if (targetUserUuid && p.userId) {
          return p.userId === targetUserUuid;
        }
        const handleLower = String(p.authorUsername || '').trim().toLowerCase();
        const authorLower = String(p.author || '').trim().toLowerCase();
        const nameLower = String(name || '').trim().toLowerCase();
        if (targetHandleLower && handleLower) {
          return handleLower === targetHandleLower;
        }
        if (targetHandleLower && authorLower === targetHandleLower) {
          return true;
        }
        if (nameLower && authorLower === nameLower) {
          return true;
        }
        return false;
      });

      all.sort((a, b) => new Date(b.created) - new Date(a.created));
      setPosts(all);
    } catch (e) {
      console.error('loadPosts failed:', e);
      setPosts([]);
    } finally {
      setPostsLoading(false);
    }
  };

  const handleCreatePost = async (e, override = null) => {
    e?.preventDefault?.();
    const postText = (override?.text != null ? String(override.text) : newPostText).trim();
    const files = override?.files != null ? override.files : selectedFiles;
    const reportProgress = typeof override?.onProgress === 'function' ? override.onProgress : null;
    if (!postText && files.length === 0) return;
    setPostingLoading(true);
    try {
      reportProgress?.({ label: 'Checking session…', percent: 0 });
      await assertAuthenticated(API_BASE);
      reportProgress?.({ label: 'Preparing…', percent: 1 });
      const token = await getCsrfToken();
      const imageIds = [];
      const videoIds = [];

      if (files.some((f) => isVideoFile(f))) {
        reportProgress?.({ label: 'Preparing video…', percent: 2 });
        await ensurePostVideoField(API_BASE);
      }

      const total = files.length || 1;
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const fileLabel = `Uploading ${i + 1}/${files.length}`;
        reportProgress?.({
          label: `${fileLabel}…`,
          percent: Math.round((i / total) * 90),
          fileIndex: i,
          fileTotal: files.length,
          filePercent: 0,
        });
        const onFileProgress = (pct) => {
          const overall = Math.round(((i + pct / 100) / total) * 90);
          reportProgress?.({
            label: `${fileLabel}… ${pct}%`,
            percent: overall,
            fileIndex: i,
            fileTotal: files.length,
            filePercent: pct,
          });
        };
        if (isVideoFile(file)) {
          const id = await uploadPostBinary(API_BASE, 'field_post_video', file, token, {
            onProgress: onFileProgress,
          });
          videoIds.push(id);
        } else {
          const id = await uploadPostBinary(API_BASE, 'field_post_image', file, token, {
            onProgress: onFileProgress,
          });
          imageIds.push(id);
        }
        reportProgress?.({
          label: `${fileLabel}… done`,
          percent: Math.round(((i + 1) / total) * 90),
          fileIndex: i,
          fileTotal: files.length,
          filePercent: 100,
        });
      }

      const isPhoto = imageIds.length > 0 || videoIds.length > 0;
      const body = {
        data: {
          type: isPhoto ? 'post--photo' : 'post--post',
          attributes: {
            field_post: {
              value: postText || (videoIds.length ? 'Shared a video' : 'Shared an image'),
              format: 'basic_html',
            },
            field_visibility: postVisibility === '3' ? '2' : postVisibility
          }
        }
      };
      if (isPhoto) {
        body.data.relationships = {};
        if (imageIds.length > 0) {
          body.data.relationships.field_post_image = {
            data: imageIds.map(id => ({ type: 'file--file', id })),
          };
        }
        if (videoIds.length > 0) {
          body.data.relationships.field_post_video = {
            data: videoIds.map(id => ({ type: 'file--file', id })),
          };
        }
      }

      reportProgress?.({ label: 'Publishing…', percent: 95 });
      const res = await fetch(`${API}/post/${isPhoto ? 'photo' : 'post'}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json', 'X-CSRF-Token': token },
        body: JSON.stringify(body)
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        const detail = errJson?.errors?.[0]?.detail || res.status;
        throw new Error(`Post failed: ${detail}`);
      }

      const json = await res.json().catch(() => null);
      const realId = json?.data?.id;
      if (realId && postVisibility === '3') {
        await fetch(`${API_BASE}/post_meta_proxy.php`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ id: realId, visibility: 'following' }),
        }).catch(() => {});
      }

      reportProgress?.({ label: 'Uploaded!', percent: 100 });
      toast.success('Post shared!');
      setNewPostText('');
      setSelectedFiles([]);
      setShowComposer(false);
      setShowMediaModal(false);
      const preview = postText || (videoIds.length ? 'Shared a video' : isPhoto ? 'Shared an image' : 'Shared an update');
      recordActivityLog(`edit ${name} published a new post`);
      notifyFollowers(
        'create_post_profile',
        `${name || activeUsername} created a new post: "${preview.length > 30 ? preview.substring(0, 30) + '...' : preview}"`
      );
      notifyMentionedUsers({
        text: postText,
        actorName: name || activeUsername,
        actorUid: sessionUser?.uid,
        contextLabel: 'a profile post',
      });
      await loadPosts();
    } catch (err) {
      toast.error(friendlyMediaError(err) || 'Network error — could not create post');
      if (override) {
        throw err;
      }
    } finally {
      setPostingLoading(false);
    }
  };

  const handleViewPost = (p) => setViewingPost(p);

  const handleEditPost = (p) => {
    const ownerCheck = {
      authorUuid: p.userId || p.authorUuid,
      authorDrupalUid: p.authorDrupalUid || p.uid,
      author: p.author,
    };
    if (!isPostOwner(ownerCheck, sessionUser || { name, uuid: profile?.userUuid, uid: profile?.uid }, { allowAdmin: true })) {
      toast.error('You can only edit your own posts.');
      return;
    }
    setEditingPost(p);
    setEditPostText(p.text || '');
  };

  const handleSavePostEdit = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    const p = editingPost;
    if (!p || savingPostEdit) return;
    const next = editPostText.trim();
    if (!next) {
      toast.error('Post text cannot be empty.');
      return;
    }
    setSavingPostEdit(true);
    const previous = posts;
    const prevViewing = viewingPost;
    setPosts((prev) => prev.map((x) => (x.id === p.id ? { ...x, text: next } : x)));
    if (viewingPost?.id === p.id) {
      setViewingPost((prev) => (prev ? { ...prev, text: next } : prev));
    }
    try {
      const type = p.type || ((p.images?.length || p.videos?.length) ? 'post--photo' : 'post--post');
      const res = await patchPostText({
        apiBase: API_BASE,
        id: p.id,
        type,
        text: next,
      });
      if (!res.ok) {
        setPosts(previous);
        if (prevViewing) setViewingPost(prevViewing);
        throw new Error('Could not update post');
      }
      setEditingPost(null);
      toast.success('Post updated');
    } catch (err) {
      setPosts(previous);
      if (prevViewing) setViewingPost(prevViewing);
      toast.error(err.message || 'Could not update post');
    } finally {
      setSavingPostEdit(false);
    }
  };

  const handleDeletePost = (p) => {
    const ownerCheck = {
      authorUuid: p.userId || p.authorUuid,
      authorDrupalUid: p.authorDrupalUid || p.uid,
      author: p.author,
    };
    const viewer = sessionUser || { name, uuid: profile?.userUuid, uid: profile?.uid };
    if (!isPostOwner(ownerCheck, viewer, { allowAdmin: true })) {
      toast.error('You can only delete your own posts.');
      return;
    }
    setPendingDeletePost(p);
  };

  const confirmDeletePost = async () => {
    const p = pendingDeletePost;
    if (!p || deletingPost) return;
    setDeletingPost(true);
    const previous = posts;
    setPosts((prev) => prev.filter((x) => x.id !== p.id));
    try {
      const type = p.type || ((p.images?.length || p.videos?.length) ? 'post--photo' : 'post--post');
      const res = await deletePostEntity({
        apiBase: API_BASE,
        id: p.id,
        type,
      });
      if (!res.ok && res.status !== 204) {
        setPosts(previous);
        throw new Error('Could not delete post');
      }
      setPendingDeletePost(null);
      if (viewingPost?.id === p.id) setViewingPost(null);
      toast.success('Post deleted');
    } catch (err) {
      setPosts(previous);
      toast.error(err.message || 'Could not delete post');
    } finally {
      setDeletingPost(false);
    }
  };

  const GROUP_BUNDLES = ['flexible_group'];

  const loadGroups = async () => {
    if (!activeUsername) {
      setAllGroups([]);
      setMyGroups([]);
      return;
    }
    setGroupsLoading(true);
    try {
      const proxyRes = await fetch(
        `${getApiUrl()}/groups_proxy.php?username=${encodeURIComponent(activeUsername)}`,
        {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        }
      );
      if (proxyRes.ok) {
        const json = await proxyRes.json();
        const mapped = (json.data || []).map((g) => ({
          id: g.id,
          bundle: 'flexible_group',
          groupType: g.groupType || 'open',
          label: g.attributes?.label || 'Untitled',
          joined: Boolean(g.isMember || g.joined || g.member),
        }));
        const joinedOnly = mapped.filter((g) => g.joined);
        setAllGroups(mapped);
        setMyGroups(joinedOnly);
      } else {
        setAllGroups([]);
        setMyGroups([]);
      }
    } catch (e) {
      setAllGroups([]);
      setMyGroups([]);
    } finally {
      setGroupsLoading(false);
    }
  };

  const handleJoinGroup = async (group) => {
    try {
      const token = await getCsrfToken();
      let userUuid = profile?.userUuid;
      if (!userUuid) {
        userUuid = sessionUser?.uuid || null;
      }
      const res = await fetch(`${getApiUrl()}/groups_proxy.php?action=join_group`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          'Accept': 'application/vnd.api+json',
          'X-CSRF-Token': token
        },
        body: JSON.stringify({
          data: {
            type: 'group_content--flexible_group-group_membership',
            relationships: {
              gid: { data: { type: 'group--flexible_group', id: group.id } },
              ...(userUuid ? { entity_id: { data: { type: 'user--user', id: userUuid } } } : {})
            }
          }
        })
      });
      if (res.ok) {
        showToast(`Joined "${group.label}"`);
        recordActivityLog(`users ${name} joined group "${group.label}"`);
        setMyGroups((prev) => [...prev, group]);
      } else {
        const errJson = await res.json().catch(() => null);
        showToast(errJson?.errors?.[0]?.detail || `Join failed (${res.status})`);
      }
    } catch (e) {
      showToast('Network error');
    }
  };

  const loadInvitations = async () => {
    setInvitationsLoading(true);
    try {
      const invResults = await Promise.all(GROUP_BUNDLES.map((bundle) =>
        fetch(`${API}/group_content/${bundle}-group_invitation?page[limit]=10`, { headers: { Accept: 'application/vnd.api+json' } })
          .then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] }))
      ));
      setInvitations(invResults.flatMap((json, i) =>
        (json.data || []).map((inv) => ({ id: inv.id, bundle: GROUP_BUNDLES[i], status: 'Pending' }))
      ));

      const evRes = await fetch(`${API}/event_enrollment/event_enrollment?page[limit]=10`, { headers: { Accept: 'application/vnd.api+json' } });
      if (evRes.ok) {
        const evJson = await evRes.json();
        setEventEnrollments((evJson.data || []).map((e) => ({ id: e.id, status: e.attributes?.field_enrollment_status ?? 'Pending' })));
      } else {
        setEventEnrollments([]);
      }
    } catch (e) {
      setInvitations([]);
      setEventEnrollments([]);
    } finally {
      setInvitationsLoading(false);
    }
  };

  const handleInvitationResponse = async (invitationId, bundle, accept) => {
    try {
      const token = await getCsrfToken();
      const res = await fetch(`${API}/group_content/${bundle}-group_invitation/${invitationId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          'Accept': 'application/vnd.api+json',
          'X-CSRF-Token': token
        },
        body: JSON.stringify({
          data: {
            type: `group_content--${bundle}-group_invitation`,
            id: invitationId,
            attributes: { field_invitation_status: accept ? 'accepted' : 'declined' }
          }
        })
      });
      if (res.ok) {
        showToast(accept ? 'Accepted' : 'Declined');
        recordActivityLog(`mail ${name} ${accept ? 'accepted' : 'declined'} a group invitation`);
        setInvitations((prev) => prev.filter((i) => i.id !== invitationId));
      } else {
        showToast(`Could not update (${res.status})`);
      }
    } catch (e) {
      showToast('Network error');
    }
  };

  useEffect(() => {
    setProfile(null);
    setPosts([]);
    setAllGroups([]);
    setMyGroups([]);
    setInvitations([]);
    fetchProfileFromAPI();
  }, [activeUsername]);

  useEffect(() => {
    if (activeTab === 'posts') loadPosts();
    if (activeTab === 'groups') loadGroups();
    if (activeTab === 'invitations') loadInvitations();
  }, [activeTab, activeUsername, profile?.userUuid, name]);

  const btn = { backgroundColor: '#efefef', color: '#262626', border: 'none', borderRadius: '8px', padding: '7px 16px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' };
  const btnBlue = { ...P.btn, padding: '7px 16px', fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '6px' };
  const input = { width: '100%', backgroundColor: '#fafafa', border: '1px solid #dbdbdb', borderRadius: '8px', padding: '9px 12px', fontSize: '14px', color: '#262626', outline: 'none', boxSizing: 'border-box' };
  const label = { display: 'block', fontSize: '12px', fontWeight: 700, color: '#8e8e8e', marginBottom: '6px' };

  return (
    <AppShell>
      {cropSrc && (
        <ImageCropModal
          imageSrc={cropSrc}
          fileName={cropFileName}
          aspect={1}
          maxSide={800}
          quality={0.8}
          title="Crop profile photo"
          onCancel={handleCropCancel}
          onConfirm={handleCropConfirm}
        />
      )}
      {toastMsg && (
        <div style={{ position: 'fixed', bottom: '24px', right: '24px', backgroundColor: '#262626', color: '#fff', padding: '12px 20px', borderRadius: '10px', fontWeight: 700, fontSize: '13px', zIndex: 9999, boxShadow: '0 8px 24px rgba(0,0,0,0.25)' }}>
          {toastMsg}
        </div>
      )}

      <div style={{ maxWidth: 935, margin: '0 auto', padding: '30px 20px', display: 'flex', flexDirection: 'column', gap: '28px', color: '#262626' }}>
        {!isMe && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', backgroundColor: C.primarySoft, border: `1px solid ${C.border}`, borderRadius: '14px', padding: '14px 18px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '50%', overflow: 'hidden', flexShrink: 0 }}>
              {avatar ? (
                <img src={avatar} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={handleAvatarImgError} />
              ) : (
                <div style={{ width: '100%', height: '100%', background: G.brand, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 800 }}>{initials}</div>
              )}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#5b21b6', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <User size={14} /> Viewing {name}'s Profile
              </div>
              <div style={{ fontSize: '11px', color: '#7c3aed', marginTop: '2px' }}>@{handle} • {role}</div>
            </div>
            <button
              onClick={() => window.history.back()}
              style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, borderRadius: '8px', padding: '6px 14px', fontSize: '12px', fontWeight: 700, color: '#5b21b6', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <ArrowLeft size={16} /> Back
            </button>
          </div>
        )}

        {activeTab === 'edit' ? (
          <form onSubmit={handleSaveProfile} style={{ maxWidth: 600, margin: '0 auto', width: '100%', backgroundColor: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '28px', boxShadow: S.card, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '6px' }}>
              {avatar ? (
                <img src={avatar} alt={name} style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover' }} onError={handleAvatarImgError} />
              ) : (
                <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'linear-gradient(135deg,#6366f1,#6d28d9)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', fontWeight: 800 }}>{initials}</div>
              )}
              <div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: C.heading }}>Edit Profile</div>
                <div style={{ fontSize: '13px', color: '#8e8e8e' }}>@{handle}</div>
              </div>
            </div>

            <div>
              <label style={label}>Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} style={input} required maxLength={80} />
              {formErrors.name && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 600, marginTop: 6 }}>{formErrors.name}</div>}
            </div>
            <div>
              <label style={label}>Role / Job Title</label>
              <input value={role} onChange={(e) => setRole(e.target.value)} style={input} maxLength={80} />
              {formErrors.role && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 600, marginTop: 6 }}>{formErrors.role}</div>}
            </div>
            <div>
              <label style={label}>Department</label>
              <input value={department} onChange={(e) => setDepartment(e.target.value)} style={input} maxLength={80} />
              {formErrors.department && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 600, marginTop: 6 }}>{formErrors.department}</div>}
            </div>
            <div>
              <label style={label}>Location</label>
              <input value={location} onChange={(e) => setLocation(e.target.value)} style={input} maxLength={80} />
              {formErrors.location && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 600, marginTop: 6 }}>{formErrors.location}</div>}
            </div>
            <div>
              <label style={label}>Bio</label>
              <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={4} maxLength={500} style={{ ...input, fontFamily: 'inherit' }} />
              {formErrors.bio && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 600, marginTop: 6 }}>{formErrors.bio}</div>}
            </div>

            <div>
              <label style={label}>Avatar</label>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <label style={{ ...btn, cursor: 'pointer', marginBottom: 0 }}>
                  <FolderUp size={14} /> {avatarFile ? 'Change photo' : 'Upload'}
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} style={{ display: 'none' }} />
                </label>
                <input
                  value={avatarUrlDraft}
                  onChange={(e) => {
                    const v = e.target.value;
                    setAvatarUrlDraft(v);
                    setAvatarFile(null);
                    setSelectedPresetId(null);
                    if (v.trim()) setAvatar(v.trim());
                  }}
                  style={{ ...input, flex: 1 }}
                  placeholder="or paste image URL"
                />
              </div>
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 8 }}>
                  Or choose an avatar
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(74px, 1fr))', gap: 10 }}>
                  {PRESET_AVATARS.map((preset) => {
                    const isSelected = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.label}
                        onClick={() => handleSelectPresetAvatar(preset)}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 6,
                          padding: 6,
                          borderRadius: 12,
                          border: isSelected ? `2px solid ${C.primary}` : `1px solid ${C.borderLight}`,
                          backgroundColor: isSelected ? C.primarySoft : '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        <img
                          src={getPresetAvatarPreviewUrl(preset)}
                          alt={preset.label}
                          style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', display: 'block' }}
                        />
                        <span style={{ fontSize: 11, fontWeight: isSelected ? 700 : 600, color: isSelected ? C.primary : C.muted, lineHeight: 1.1 }}>
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {formErrors.avatarUrl && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 600, marginTop: 6 }}>{formErrors.avatarUrl}</div>}
              {formErrors.avatar && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 600, marginTop: 6 }}>{formErrors.avatar}</div>}
              {avatarFile && (
                <div style={{ marginTop: 8, fontSize: 12, color: '#16a34a', fontWeight: 600 }}>
                  Ready to save: {avatarFile.name} ({Math.round(avatarFile.size / 1024)} KB)
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
              <button type="submit" style={btnBlue}><Save size={14} /> Submit</button>
              <button type="button" onClick={() => setActiveTab('posts')} style={btn}>Cancel</button>
            </div>
          </form>
        ) : (
          <div style={{ fontFamily: "var(--font-body), 'Inter', system-ui, sans-serif" }}>
            {/* Professional Header */}
            <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? '20px' : '80px', padding: isMobile ? '20px 0' : '40px 20px', alignItems: isMobile ? 'flex-start' : 'center', borderBottom: `1px solid ${C.borderLight}` }}>
              <div style={{ width: isMobile ? 80 : 150, height: isMobile ? 80 : 150, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', backgroundColor: '#fafafa', border: `1px solid ${C.borderLight}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {avatar ? (
                  <img src={avatar} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={handleAvatarImgError} />
                ) : (
                  <div style={{ width: '100%', height: '100%', background: G.brand, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: isMobile ? '32px' : '56px', fontWeight: 800 }}>{initials}</div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
                  <h1 style={{ fontSize: '20px', fontWeight: 400, margin: 0, color: '#262626' }}>{handle}</h1>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    {!isMe && (
                      <button onClick={handleToggleFollowProfile} style={{ ...((isFollowing || isRequested) ? btn : btnBlue), padding: '6px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '14px', fontWeight: 600, borderRadius: '4px' }}>
                        {isFollowing ? <UserCheck size={16} /> : <UserPlus size={16} />}
                        {isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow'}
                      </button>
                    )}
                    {isMe && (
                      <button onClick={() => setActiveTab('edit')} style={{ backgroundColor: '#efefef', color: '#262626', border: 'none', borderRadius: '4px', padding: '6px 16px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <Pencil size={16} /> Edit Profile
                      </button>
                    )}
                  </div>
                </div>

                {!isMobile && (
                  <div style={{ display: 'flex', gap: '40px', fontSize: '16px', color: '#262626' }}>
                    <span><strong style={{ fontWeight: 600 }}>{posts.length}</strong> posts</span>
                    <button type="button" onClick={() => { setFollowModalSearch(''); setFollowModal('followers'); }} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '16px', color: '#262626' }}>
                      <strong style={{ fontWeight: 600 }}>{followersCount}</strong> followers
                    </button>
                    <button type="button" onClick={() => { setFollowModalSearch(''); setFollowModal('following'); }} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '16px', color: '#262626' }}>
                      <strong style={{ fontWeight: 600 }}>{followingCount}</strong> following
                    </button>
                  </div>
                )}

                <div style={{ fontSize: '14px', color: '#262626', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ fontWeight: 600, fontSize: '16px', color: '#262626' }}>{name}</div>
                  <div style={{ color: '#8e8e8e', fontWeight: 400 }}>{role} • {department} • {location}</div>
                  {bio && <div style={{ whiteSpace: 'pre-wrap', lineHeight: '20px', marginTop: '4px', fontWeight: 400, color: '#262626' }}>{bio}</div>}
                </div>
              </div>
            </div>

            {/* Mobile Stats Row */}
            {isMobile && (
              <div style={{ display: 'flex', justifyContent: 'space-around', padding: '12px 0', borderBottom: `1px solid ${C.borderLight}`, fontSize: '14px', color: C.muted, textAlign: 'center' }}>
                <div style={{ display: 'flex', flexDirection: 'column' }}><strong style={{ color: C.heading }}>{posts.length}</strong> posts</div>
                <button type="button" onClick={() => { setFollowModalSearch(''); setFollowModal('followers'); }} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', flexDirection: 'column', color: C.muted }}>
                  <strong style={{ color: C.heading }}>{followersCount}</strong> followers
                </button>
                <button type="button" onClick={() => { setFollowModalSearch(''); setFollowModal('following'); }} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', flexDirection: 'column', color: C.muted }}>
                  <strong style={{ color: C.heading }}>{followingCount}</strong> following
                </button>
              </div>
            )}

            {/* Follow Requests Banner on own profile */}
            {isMe && (requestsReceived.length > 0 || acceptedFollowBacks.length > 0) && (
              <div style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: '12px', padding: '14px 16px', marginBottom: '18px', boxShadow: S.card }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: C.heading, marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>Follow Requests</span>
                  {requestsReceived.length > 0 && (
                    <span style={{ background: C.primarySoft, color: C.primary, fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px' }}>
                      {requestsReceived.length}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {requestsReceived.map((req) => {
                    const busy = removingFollowKey === (req.id || req.follower_uid || req.follower_name);
                    return (
                      <div key={req.id || req.follower_name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                        <a href={`/profile?username=${encodeURIComponent(req.follower_account_name || req.follower_name)}`} style={{ fontWeight: 600, fontSize: '14px', color: C.heading, textDecoration: 'none' }}>
                          {req.follower_name}
                          <span style={{ fontWeight: 400, color: C.muted, fontSize: '13px', marginLeft: '6px' }}>requested to follow you</span>
                        </a>
                        <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleProfileFollowRequestDecision(req, true)}
                            style={{ padding: '6px 14px', borderRadius: '8px', border: 'none', backgroundColor: C.primary, color: '#fff', fontSize: '12px', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleProfileFollowRequestDecision(req, false)}
                            style={{ padding: '6px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, backgroundColor: '#fff', color: C.heading, fontSize: '12px', fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {acceptedFollowBacks.map((req) => {
                    const busy = removingFollowKey === (req.id || req.follower_uid || req.follower_name);
                    const targetMatcher = { uid: req.follower_uid, uuid: req.follower_uuid, name: req.follower_name, accountName: req.follower_account_name };
                    const liveFollowing = followingList.some((f) => matchesFollowRow({ target_uuid: f.uuid, target_uid: f.uid, target_name: f.name }, 'target', targetMatcher));
                    const liveRequested = !liveFollowing && requestsSent.some((r) => matchesFollowRow(r, 'target', targetMatcher));
                    const revStatus = liveFollowing ? 'following' : liveRequested ? 'requested' : (req.reverseStatus || 'none');
                    return (
                      <div key={`accepted-${req.id || req.follower_name}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                        <a href={`/profile?username=${encodeURIComponent(req.follower_account_name || req.follower_name)}`} style={{ fontWeight: 600, fontSize: '14px', color: C.heading, textDecoration: 'none' }}>
                          {req.follower_name}
                          <span style={{ fontWeight: 400, color: '#047857', fontSize: '12px', marginLeft: '8px' }}>Accepted</span>
                        </a>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAcceptedFollowBack(req, revStatus)}
                          style={{
                            padding: '6px 14px',
                            borderRadius: '8px',
                            border: revStatus === 'none' ? 'none' : `1px solid ${C.border}`,
                            backgroundColor: revStatus === 'none' ? C.primary : '#fff',
                            color: revStatus === 'none' ? '#fff' : C.heading,
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: busy ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {revStatus === 'following' ? 'Following' : revStatus === 'requested' ? 'Requested' : 'Follow Back'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tabs */}
            <div style={{ display: 'flex', justifyContent: 'center', gap: '60px', borderTop: `1px solid ${C.borderLight}` }}>
              <button onClick={() => setActiveTab('posts')} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '16px 0', border: 'none', borderTop: activeTab === 'posts' ? `1px solid ${C.heading}` : '1px solid transparent', backgroundColor: 'transparent', color: activeTab === 'posts' ? C.heading : C.muted, fontSize: '12px', fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase', cursor: 'pointer', marginTop: '-1px' }}>
                <Grid size={14} /> POSTS
              </button>
              <button onClick={() => setActiveTab('groups')} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '16px 0', border: 'none', borderTop: activeTab === 'groups' ? `1px solid ${C.heading}` : '1px solid transparent', backgroundColor: 'transparent', color: activeTab === 'groups' ? C.heading : C.muted, fontSize: '12px', fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase', cursor: 'pointer', marginTop: '-1px' }}>
                <Users size={14} /> GROUPS
              </button>
            </div>

            {activeTab === 'posts' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                {!isMe && !isFollowing ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '100px 20px', border: `1px solid ${C.border}`, borderRadius: '12px', backgroundColor: C.card, textAlign: 'center', boxShadow: S.card }}>
                    <div style={{ width: '80px', height: '80px', borderRadius: '50%', backgroundColor: C.primarySoft, color: C.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '32px', marginBottom: '20px' }}>
                      <Lock size={32} />
                    </div>
                    <h2 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 8px 0', color: C.heading }}>This Professional Profile is Private</h2>
                    <p style={{ fontSize: '15px', color: C.muted, margin: 0, maxWidth: '320px', lineHeight: '1.6' }}>Connect with this member to view their timeline, publications, and professional updates.</p>
                  </div>
                ) : (
                  <>
                    {/* Composer */}
                    {(isMe || showComposer) && (
                      <form onSubmit={handleCreatePost} style={{ border: `1px solid ${C.border}`, borderRadius: '12px', padding: '24px', backgroundColor: C.card, boxShadow: S.cardHover, display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                          {avatar ? (
                            <img src={avatar} alt={name} style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover', border: `1px solid ${C.borderLight}` }} onError={handleAvatarImgError} />
                          ) : (
                            <div style={{ width: 48, height: 48, borderRadius: '50%', background: G.brand, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px', fontWeight: 800 }}>{initials}</div>
                          )}
                          <MentionInput
                            multiline
                            value={newPostText}
                            onChange={(e) => setNewPostText(e.target.value)}
                            placeholder="Share an update, publication, or thought... (type @ to mention)"
                            style={{ flex: 1, border: 'none', outline: 'none', fontSize: '16px', backgroundColor: 'transparent', color: C.text, resize: 'none', minHeight: '60px', fontFamily: 'inherit', paddingTop: '12px' }}
                          />
                        </div>

                        {selectedFiles.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', paddingLeft: '64px' }}>
                            {selectedFiles.map((file, idx) => (
                              <div key={idx} style={{ fontSize: '13px', color: C.primary, display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, backgroundColor: C.primarySoft, borderRadius: '6px', padding: '4px 8px' }}>
                                <Camera size={14} /> {file.name}
                                <button
                                  type="button"
                                  onClick={() => setSelectedFiles(prev => prev.filter((_, i) => i !== idx))}
                                  style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', fontSize: '14px', fontWeight: 800, lineHeight: 1 }}
                                  aria-label="Remove file"
                                >×</button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', paddingLeft: isMobile ? 0 : '64px', borderTop: `1px solid ${C.borderLight}`, paddingTop: '16px' }}>
                          <button
                            type="button"
                            onClick={() => { setIsVisibilityMenuOpen(false); setShowMediaModal(true); }}
                            style={{ fontSize: '18px', cursor: 'pointer', margin: 0, display: 'inline-flex', alignItems: 'center', gap: '8px', color: C.muted, fontWeight: 700, border: 'none', background: 'transparent' }}
                          >
                            <span style={{ padding: '10px', borderRadius: '50%', backgroundColor: C.primarySoft, color: C.primary, display: 'flex' }}><ImageIcon size={18} /></span>
                            <span style={{ fontSize: '14px' }}>Attach Media</span>
                          </button>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginLeft: 'auto' }}>
                            <div style={{ position: 'relative' }}>
                              <button
                                type="button"
                                onClick={() => setIsVisibilityMenuOpen(!isVisibilityMenuOpen)}
                                style={{
                                  padding: '8px 14px', borderRadius: '20px', border: `1px solid ${C.border}`,
                                  backgroundColor: C.primarySoft, fontSize: '13px', fontWeight: 600,
                                  color: C.heading, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                                }}
                              >
                                {postVisibility === '1' ? <Globe size={14} color={C.primary} /> : <Users size={14} color={C.primary} />}
                                <span>{postVisibility === '1' ? 'Public' : 'Followers'}</span>
                                <ChevronDown size={14} color={C.muted} />
                              </button>
                              {isVisibilityMenuOpen && (
                                <div style={{
                                  position: 'absolute', bottom: '100%', right: 0, marginBottom: '8px',
                                  backgroundColor: '#fff', border: `1px solid ${C.border}`, borderRadius: '12px',
                                  boxShadow: '0 10px 25px rgba(0,0,0,0.1)', overflow: 'hidden', minWidth: '170px', zIndex: 100
                                }}>
                                  <div
                                    onClick={() => { setPostVisibility('1'); setIsVisibilityMenuOpen(false); }}
                                    style={{ padding: '11px 16px', cursor: 'pointer', borderBottom: `1px solid ${C.borderLight}`, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: postVisibility === '1' ? 700 : 500, backgroundColor: postVisibility === '1' ? C.primarySoft : '#fff', color: C.heading }}
                                  >
                                    <Globe size={15} /> Public
                                  </div>
                                  <div
                                    onClick={() => { setPostVisibility('3'); setIsVisibilityMenuOpen(false); }}
                                    style={{ padding: '11px 16px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: postVisibility === '3' ? 700 : 500, backgroundColor: postVisibility === '3' ? C.primarySoft : '#fff', color: C.heading }}
                                  >
                                    <Users size={15} /> Followers
                                  </div>
                                </div>
                              )}
                            </div>

                            <button type="submit" disabled={postingLoading || (!newPostText.trim() && selectedFiles.length === 0)} style={{ ...btnBlue, padding: '12px 24px', opacity: (postingLoading || (!newPostText.trim() && selectedFiles.length === 0)) ? 0.6 : 1, fontSize: '14px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                              {postingLoading ? 'Publishing...' : <><Atom size={16} /> Publish Post</>}
                            </button>
                          </div>
                        </div>
                      </form>
                    )}

                    <MediaUploadModal
                      open={showMediaModal}
                      onClose={() => setShowMediaModal(false)}
                      initialCaption={newPostText}
                      showToast={showToast}
                      onShare={async ({ files, caption, onProgress }) => {
                        await handleCreatePost(null, { text: caption, files: files || [], onProgress });
                      }}
                    />

                    {postsLoading && <div style={{ textAlign: 'center', color: '#8e8e8e', fontSize: '14px', padding: '30px 0' }}>Loading posts…</div>}

                    {!postsLoading && posts.length === 0 && (
                      <div style={{ textAlign: 'center', padding: '50px 0', color: '#262626' }}>
                        <div style={{ fontSize: '40px', marginBottom: '10px' }}><Camera size={40} /></div>
                        <div style={{ fontSize: '20px', fontWeight: 700, color: C.heading }}>Share your first post</div>
                        <div style={{ color: '#8e8e8e', fontSize: '13px', marginTop: '4px' }}>Click "New Post" above to publish an update.</div>
                      </div>
                    )}

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                        gap: 4,
                      }}
                    >
                      {posts.map((p, i) => {
                        const thumb = p.images?.[0] || p.image || null;
                        const hasVideo = !!(p.videos?.[0]);
                        const when = p.created
                          ? new Date(p.created).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '';
                        return (
                          <div
                            key={p.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleViewPost(p)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleViewPost(p);
                              }
                            }}
                            style={{
                              aspectRatio: '1 / 1',
                              background: thumb
                                ? `url(${thumb}) center/cover no-repeat`
                                : hasVideo
                                  ? '#0f172a'
                                  : GRADIENTS[i % GRADIENTS.length],
                              borderRadius: 6,
                              position: 'relative',
                              overflow: 'hidden',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: 8,
                              cursor: 'pointer',
                            }}
                          >
                            {!thumb && !hasVideo && (
                              <p
                                style={{
                                  color: '#fff',
                                  fontSize: 11,
                                  fontWeight: 600,
                                  textAlign: 'center',
                                  margin: 0,
                                  display: '-webkit-box',
                                  WebkitLineClamp: 4,
                                  WebkitBoxOrient: 'vertical',
                                  overflow: 'hidden',
                                }}
                              >
                                {p.text}
                              </p>
                            )}
                            {!thumb && hasVideo && (
                              <>
                                <video
                                  src={`${p.videos[0]}#t=0.1`}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  style={{
                                    position: 'absolute',
                                    inset: 0,
                                    width: '100%',
                                    height: '100%',
                                    objectFit: 'cover',
                                    pointerEvents: 'none',
                                  }}
                                />
                                <div
                                  style={{
                                    position: 'absolute',
                                    top: 6,
                                    left: 6,
                                    width: 24,
                                    height: 24,
                                    borderRadius: '50%',
                                    background: 'rgba(15,23,42,0.72)',
                                    color: '#fff',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    pointerEvents: 'none',
                                  }}
                                >
                                  <Play size={11} fill="#fff" />
                                </div>
                              </>
                            )}
                            {when ? (
                              <span
                                style={{
                                  position: 'absolute',
                                  left: 4,
                                  right: 4,
                                  bottom: 4,
                                  color: '#fff',
                                  fontSize: 9,
                                  fontWeight: 700,
                                  lineHeight: 1.2,
                                  textAlign: 'center',
                                  textShadow: '0 1px 3px rgba(0,0,0,0.85)',
                                  pointerEvents: 'none',
                                }}
                              >
                                {when}
                              </span>
                            ) : null}
                            <div
                              style={{ position: 'absolute', top: 4, right: 4, display: 'flex', gap: 3 }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                title="View"
                                onClick={() => handleViewPost(p)}
                                style={{
                                  border: 'none',
                                  background: 'rgba(0,0,0,0.45)',
                                  color: '#fff',
                                  borderRadius: 5,
                                  padding: 3,
                                  cursor: 'pointer',
                                  display: 'flex',
                                }}
                              >
                                <Eye size={12} />
                              </button>
                              {(isMe || isAdminPortalRole(sessionUser?.role, sessionUser?.name)) && (
                                <button
                                  type="button"
                                  title="Edit"
                                  onClick={() => handleEditPost(p)}
                                  style={{
                                    border: 'none',
                                    background: 'rgba(0,0,0,0.45)',
                                    color: '#fff',
                                    borderRadius: 5,
                                    padding: 3,
                                    cursor: 'pointer',
                                    display: 'flex',
                                  }}
                                >
                                  <Pencil size={12} />
                                </button>
                              )}
                              {(isMe || isAdminPortalRole(sessionUser?.role, sessionUser?.name)) && (
                                <button
                                  type="button"
                                  title="Delete"
                                  onClick={() => handleDeletePost(p)}
                                  style={{
                                    border: 'none',
                                    background: 'rgba(0,0,0,0.45)',
                                    color: '#fff',
                                    borderRadius: 5,
                                    padding: 3,
                                    cursor: 'pointer',
                                    display: 'flex',
                                  }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'groups' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {groupsLoading && <div style={{ textAlign: 'center', color: '#8e8e8e', fontSize: '14px', padding: '30px 0' }}>Loading groups…</div>}
                {!groupsLoading && myGroups.length === 0 && (
                  <div style={{ textAlign: 'center', color: '#8e8e8e', fontSize: '14px', padding: '30px 0' }}>
                    {isMe ? 'You have not joined any groups yet.' : 'No joined groups yet.'}
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: '14px' }}>
                  {myGroups.map((g, i) => (
                    <div key={g.id} style={{ border: `1px solid ${C.border}`, borderRadius: '12px', padding: '20px 16px', backgroundColor: C.card, boxShadow: S.card, display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center', textAlign: 'center' }}>
                      <div style={{ width: 62, height: 62, borderRadius: '50%', background: GRADIENTS[i % GRADIENTS.length], color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px', fontWeight: 800 }}>{(g.label || '?')[0].toUpperCase()}</div>
                      <div style={{ fontWeight: 700, fontSize: '14px', color: C.heading }}>{g.label}</div>
                      <div style={{ fontSize: '12px', color: '#8e8e8e', textTransform: 'capitalize' }}>
                        {g.groupType ? `${g.groupType} group` : `${g.bundle.replace('_', ' ')} group`}
                      </div>
                      <Link
                        href={`/communities/${g.id}`}
                        style={{ ...btn, width: '100%', justifyContent: 'center', marginTop: '6px', textDecoration: 'none', boxSizing: 'border-box' }}
                      >
                        <Check size={14} /> Joined
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {viewingPost && (
        <div onClick={() => setViewingPost(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, maxWidth: 520, width: '100%', padding: 20 }}>
            <h3 style={{ margin: '0 0 12px', color: C.heading }}>Post</h3>
            {(viewingPost.images?.[0] || viewingPost.image) && (
              <img alt="" src={viewingPost.images?.[0] || viewingPost.image} style={{ width: '100%', borderRadius: 10, marginBottom: 12 }} />
            )}
            {(viewingPost.videos || []).map((vid, idx) => (
              <video
                key={vid || idx}
                src={vid}
                controls
                playsInline
                preload="metadata"
                style={{
                  width: '100%',
                  maxWidth: '100%',
                  maxHeight: '70vh',
                  margin: '0 auto 12px',
                  display: 'block',
                  borderRadius: 10,
                  background: '#000',
                  objectFit: 'contain',
                }}
              />
            ))}
            <p style={{ margin: 0, color: C.text, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{renderMentionText(viewingPost.text)}</p>
            {viewingPost.created ? (
              <p style={{ margin: '10px 0 0', color: C.muted, fontSize: 12, fontWeight: 600 }}>
                {new Date(viewingPost.created).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, gap: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                {(isMe || isAdminPortalRole(sessionUser?.role, sessionUser?.name)) && (
                  <button
                    type="button"
                    onClick={() => handleEditPost(viewingPost)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '8px 14px',
                      borderRadius: 10,
                      border: `1px solid ${C.border}`,
                      background: '#fff',
                      color: C.heading,
                      fontWeight: 600,
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    <Pencil size={13} /> Edit
                  </button>
                )}
                {(isMe || isAdminPortalRole(sessionUser?.role, sessionUser?.name)) && (
                  <button
                    type="button"
                    onClick={() => handleDeletePost(viewingPost)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '8px 14px',
                      borderRadius: 10,
                      border: '1px solid #fecaca',
                      background: '#fff5f5',
                      color: '#b91c1c',
                      fontWeight: 600,
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                )}
              </div>
              <button type="button" onClick={() => setViewingPost(null)} style={btnBlue}>Close</button>
            </div>
          </div>
        </div>
      )}

      {editingPost && (
        <div
          onClick={() => { if (!savingPostEdit) setEditingPost(null); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 12000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSavePostEdit}
            style={{ background: '#fff', borderRadius: 16, maxWidth: 480, width: '100%', padding: 20, boxShadow: '0 20px 45px rgba(15,23,42,0.25)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: C.heading }}>Edit Post</h3>
              <button
                type="button"
                disabled={savingPostEdit}
                onClick={() => setEditingPost(null)}
                aria-label="Close"
                style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', display: 'flex', padding: 2 }}
              >
                <X size={18} />
              </button>
            </div>
            <MentionInput
              multiline
              rows={4}
              value={editPostText}
              onChange={(e) => setEditPostText(e.target.value)}
              placeholder="Update your post text..."
              style={{
                width: '100%',
                borderRadius: 10,
                border: `1px solid ${C.border}`,
                padding: '10px 12px',
                fontSize: 14,
                fontFamily: 'inherit',
                boxSizing: 'border-box',
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
              <button
                type="button"
                disabled={savingPostEdit}
                onClick={() => setEditingPost(null)}
                style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${C.border}`, background: '#fff', color: C.heading, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPostEdit || !editPostText.trim()}
                style={{ ...btnBlue, padding: '8px 18px', fontSize: 13, opacity: (savingPostEdit || !editPostText.trim()) ? 0.6 : 1 }}
              >
                {savingPostEdit ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
      {followModal && (() => {
        const rawList = followModal === 'followers' ? followersList : followingList;
        const q = followModalSearch.trim().toLowerCase();
        const visibleList = q
          ? rawList.filter((u) => (u.name || '').toLowerCase().includes(q))
          : rawList;
        const isAlreadyFollowing = (u) =>
          followingList.some((f) => matchesFollowRow({ target_uuid: f.uuid, target_uid: f.uid, target_name: f.name }, 'target', { uid: u.uid, uuid: u.uuid, name: u.name }));
        const isAlreadyRequested = (u) =>
          requestsSent.some((r) => matchesFollowRow(r, 'target', { uid: u.uid, uuid: u.uuid, name: u.name }));

        return (
          <div
            onClick={() => { setFollowModal(null); setConfirmRemoveFollower(null); }}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 400, maxHeight: '75vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 12px 36px rgba(0,0,0,0.22)' }}
            >
              {/* Instagram-style centered header */}
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', height: 44, borderBottom: '1px solid #dbdbdb', flexShrink: 0 }}>
                <h3 style={{ margin: 0, color: '#262626', fontSize: 16, fontWeight: 600 }}>
                  {followModal === 'followers' ? 'Followers' : 'Following'}
                </h3>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => { setFollowModal(null); setConfirmRemoveFollower(null); }}
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', color: '#262626', width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <X size={20} />
                </button>
              </div>

              {/* Instagram-style search bar */}
              <div style={{ padding: '10px 16px 6px', flexShrink: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#efefef', borderRadius: 8, padding: '7px 12px' }}>
                  <Search size={15} color="#8e8e8e" />
                  <input
                    type="text"
                    value={followModalSearch}
                    onChange={(e) => setFollowModalSearch(e.target.value)}
                    placeholder="Search"
                    style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 14, color: '#262626', width: '100%' }}
                  />
                  {followModalSearch && (
                    <button
                      type="button"
                      onClick={() => setFollowModalSearch('')}
                      style={{ border: 'none', background: '#c7c7c7', color: '#fff', borderRadius: '50%', width: 16, height: 16, fontSize: 11, lineHeight: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable list */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '6px 16px 14px' }}>
                {visibleList.length === 0 ? (
                  <div style={{ color: '#8e8e8e', fontSize: 14, padding: '32px 0', textAlign: 'center' }}>
                    {rawList.length === 0 ? 'No users to show yet.' : 'No matching users found.'}
                  </div>
                ) : (
                  visibleList.map((u, idx) => {
                    const rowKey = u.uuid || u.uid || u.name;
                    const busy = removingFollowKey === rowKey;
                    const showFollowBack = isMe && followModal === 'followers' && !isAlreadyFollowing(u);
                    const rowRequested = showFollowBack && isAlreadyRequested(u);
                    const avatarSrc = u.uid ? avatarProxyUrl({ uid: u.uid }) : null;
                    return (
                      <div
                        key={`${u.name}-${idx}`}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0' }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}>
                          <a href={`/profile?username=${encodeURIComponent(u.name)}`} style={{ flexShrink: 0, textDecoration: 'none' }}>
                            <div style={{ position: 'relative', width: 44, height: 44, borderRadius: '50%', background: G.brand, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14, overflow: 'hidden' }}>
                              {(u.name || '?').substring(0, 2).toUpperCase()}
                              {avatarSrc && (
                                <img
                                  src={avatarSrc}
                                  alt={u.name}
                                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', border: '1px solid #dbdbdb' }}
                                />
                              )}
                            </div>
                          </a>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <a
                                href={`/profile?username=${encodeURIComponent(u.name)}`}
                                style={{ fontWeight: 600, fontSize: 14, color: '#262626', textDecoration: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                              >
                                {u.name}
                              </a>
                              {showFollowBack && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleFollowBackFromModal(u, rowRequested)}
                                  style={{ border: 'none', background: 'transparent', color: rowRequested ? '#8e8e8e' : '#0095f6', fontSize: 12, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer', padding: 0 }}
                                >
                                  {rowRequested ? '· Requested' : '· Follow'}
                                </button>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: '#8e8e8e' }}>Brihaspathi Member</div>
                          </div>
                        </div>
                        {isMe && followModal === 'followers' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmRemoveFollower(u)}
                            style={{ border: 'none', background: '#efefef', color: '#262626', borderRadius: 8, padding: '7px 16px', fontSize: 13, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.6 : 1, flexShrink: 0 }}
                          >
                            {busy ? 'Removing...' : 'Remove'}
                          </button>
                        )}
                        {isMe && followModal === 'following' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleUnfollowFromModal(u)}
                            style={{ border: 'none', background: '#efefef', color: '#262626', borderRadius: 8, padding: '7px 16px', fontSize: 13, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.6 : 1, flexShrink: 0 }}
                          >
                            {busy ? 'Updating...' : 'Following'}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Instagram-style Remove follower confirmation modal */}
      {confirmRemoveFollower && (
        <div
          onClick={() => setConfirmRemoveFollower(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 400, overflow: 'hidden', textAlign: 'center', boxShadow: '0 12px 36px rgba(0,0,0,0.28)' }}
          >
            <div style={{ padding: '24px 24px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 64, height: 64, borderRadius: '50%', background: G.brand, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 22, overflow: 'hidden' }}>
                {(confirmRemoveFollower.name || '?').substring(0, 2).toUpperCase()}
              </div>
              <h4 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#262626' }}>Remove follower?</h4>
              <p style={{ margin: 0, fontSize: 14, color: '#737373', lineHeight: 1.4 }}>
                Are you sure you want to remove {confirmRemoveFollower.name} from your followers?
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const target = confirmRemoveFollower;
                setConfirmRemoveFollower(null);
                await handleRemoveFollower(target);
              }}
              style={{ width: '100%', padding: '14px 16px', border: 'none', borderTop: '1px solid #dbdbdb', background: 'transparent', color: '#ed4956', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}
            >
              Remove
            </button>
            <button
              type="button"
              onClick={() => setConfirmRemoveFollower(null)}
              style={{ width: '100%', padding: '14px 16px', border: 'none', borderTop: '1px solid #dbdbdb', background: 'transparent', color: '#262626', fontSize: 14, fontWeight: 400, cursor: 'pointer' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(pendingDeletePost)}
        title="Delete Post?"
        message="Are you sure you want to delete this post? This action cannot be undone."
        confirmLabel="Delete"
        busy={deletingPost}
        onConfirm={confirmDeletePost}
        onCancel={() => { if (!deletingPost) setPendingDeletePost(null); }}
      />
    </AppShell>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'inherit', color: '#262626' }}>Loading Profile...</div>}>
      <ProfileContent />
    </Suspense>
  );
}