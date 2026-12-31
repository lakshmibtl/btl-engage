'use client';

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { ThumbsUp, MessageCircle, Image, Globe, Users, Calendar, MapPin, Plus, Hand, ChevronDown, ArrowRight, ArrowLeft, CornerDownRight, Trophy, X, Smile, UserPlus, Cake, Pencil, Trash2 } from 'lucide-react';
import useResponsive from '../../lib/useResponsive';
import AppShell from '../../components/Appshell';
import { C, G, S as STheme, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import { toast } from '../../lib/toast';
import { followUser } from '../../lib/drupalFollow';
import { fetchCurrentSessionUser, avatarProxyUrl } from '../../lib/session';
import { sendNotification, notifyFollowers } from '../../lib/notifications';
import { notifyMentionedUsers, renderMentionText } from '../../lib/mentions';
import MentionInput from '../../components/MentionInput';
import {
  assertAuthenticated,
  ensurePostVideoField,
  friendlyMediaError,
  isVideoFile,
  uploadPostBinary,
} from '../../lib/postMedia';
import { isPostOwner, isCommentOwner, deletePostEntity, deleteCommentEntity, removeCommentTreeFromList } from '../../lib/postCrud';
import MediaUploadModal from '../../components/MediaUploadModal';
import EditPostModal from '../../components/EditPostModal';
import PostLikesModal from '../../components/PostLikesModal';
import ConfirmDialog from '../../components/ConfirmDialog';
import ActionMenu from '../../components/ActionMenu';
import PageLoader, { FullPageLoader, Spinner } from '../../components/PageLoader';

const FEELING_OPTIONS = [
  { group: 'feelings', emoji: '😊', short: 'Happy', label: 'feeling happy' },
  { group: 'feelings', emoji: '🥳', short: 'Excited', label: 'feeling excited' },
  { group: 'feelings', emoji: '🙏', short: 'Grateful', label: 'feeling grateful' },
  { group: 'feelings', emoji: '💪', short: 'Motivated', label: 'feeling motivated' },
  { group: 'feelings', emoji: '🤩', short: 'Proud', label: 'feeling proud' },
  { group: 'feelings', emoji: '😎', short: 'Cool', label: 'feeling cool' },
  { group: 'feelings', emoji: '😌', short: 'Relaxed', label: 'feeling relaxed' },
  { group: 'feelings', emoji: '🤔', short: 'Thoughtful', label: 'feeling thoughtful' },
  { group: 'activities', emoji: '🎉', short: 'Celebrating', label: 'celebrating' },
  { group: 'activities', emoji: '💻', short: 'Working', label: 'working on a project' },
  { group: 'activities', emoji: '🚀', short: 'Launching', label: 'launching something new' },
  { group: 'activities', emoji: '📚', short: 'Learning', label: 'learning' },
  { group: 'activities', emoji: '🤝', short: 'Collaborating', label: 'collaborating' },
  { group: 'activities', emoji: '☕', short: 'Coffee break', label: 'having coffee' },
  { group: 'activities', emoji: '🏆', short: 'Winning', label: 'achieving a milestone' },
];

function parsePostFeeling(content = '') {
  const raw = String(content || '');
  for (const opt of FEELING_OPTIONS) {
    const prefix = `${opt.emoji} ${opt.label}`;
    if (raw === prefix) {
      return { feeling: opt, body: '' };
    }
    if (raw.startsWith(`${prefix} — `)) {
      return { feeling: opt, body: raw.slice(`${prefix} — `.length) };
    }
  }
  return { feeling: null, body: raw };
}

/** Avatar img that falls back to initials on load failure. */
function SafeAvatar({ src, alt, style, fallback }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  if (!src || failed) return fallback;
  return (
    <img
      key={src}
      src={src}
      alt={alt}
      style={style}
      onError={() => setFailed(true)}
    />
  );
}

/** Build a thread tree from flat Open Social comments (pid = parent). */
function nestComments(flat = []) {
  const byId = {};
  flat.forEach((c) => {
    byId[c.id] = { ...c, replies: [] };
  });
  const roots = [];
  flat.forEach((c) => {
    const node = byId[c.id];
    if (c.parentId && byId[c.parentId]) {
      byId[c.parentId].replies.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

function extractPostHashtags(content = '') {
  const seen = new Map();
  const re = /(^|[\s(>])(#[a-zA-Z][a-zA-Z0-9_]{1,40})\b/g;
  let match;
  while ((match = re.exec(String(content || ''))) !== null) {
    const tag = match[2];
    const key = tag.toLowerCase();
    if (!seen.has(key)) seen.set(key, tag);
  }
  return Array.from(seen.entries());
}

function computeTrendingTopics(postsList = [], limit = 6) {
  const counts = {};
  (postsList || []).forEach((post) => {
    extractPostHashtags(post?.content || '').forEach(([key, display]) => {
      if (!counts[key]) counts[key] = { key, tag: display, count: 0 };
      counts[key].count += 1;
    });
  });
  return Object.values(counts)
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

const renderContentWithTags = (content) => renderMentionText(content);

// ✅ Detect old demo/fake posts so we can purge them
const isDemoPost = (p) =>
  p?.id === 'p1' ||
  p?.author === 'Sarah Johnson' ||
  p?.tag === 'ANNOUNCEMENT' ||
  (p?.id || '').startsWith('demo-');

const FEED_PAGE_SIZE = 20;

function hasRecipientGroup(item) {
  const rel = item?.relationships?.field_recipient_group?.data;
  if (Array.isArray(rel)) return rel.length > 0;
  return Boolean(rel && rel.id);
}

function isPublicFeedPost(item) {
  if (hasRecipientGroup(item)) return false;
  const v = String(item.attributes?.field_visibility ?? '1');
  return v === '1' || v === '2';
}

function canViewFeedPost(post, viewer, followingMap = {}) {
  if (String(post?.visibility || '1') !== '3') return true;
  if (isPostOwner(post, viewer)) return true;
  const uuidKey = String(post?.authorUuid || '').trim().toLowerCase();
  const uidKey = post?.authorDrupalUid != null ? `uid:${post.authorDrupalUid}` : '';
  const nameKey = String(post?.author || '').trim().toLowerCase();
  const usernameKey = String(post?.authorUsername || '').trim().toLowerCase();
  return Boolean(
    (uuidKey && followingMap[uuidKey]) ||
    (uidKey && followingMap[uidKey]) ||
    (nameKey && followingMap[nameKey]) ||
    (usernameKey && followingMap[usernameKey])
  );
}

function mergeIncluded(json, usersMap, filesMap) {
  if (!json?.included) return;
  json.included.forEach((inc) => {
    if (inc.type === 'user--user') {
      const parsedName = inc.attributes?.display_name || inc.attributes?.name;
      const internalUid =
        inc.attributes?.drupal_internal__uid ??
        inc.meta?.drupal_internal__target_id ??
        null;
      const prev = typeof usersMap[inc.id] === 'object' ? usersMap[inc.id] : null;
      usersMap[inc.id] = {
        name: parsedName || prev?.name || 'Community Member',
        username: inc.attributes?.name || prev?.username || '',
        uid: internalUid ?? prev?.uid ?? null,
      };
    }
    if (inc.type === 'file--file' && inc.id) {
      filesMap[inc.id] = `${getApiUrl()}/post_image.php?file_id=${encodeURIComponent(inc.id)}`;
    }
  });
}

function buildCommentsGrouped(commentsJson, usersMap) {
  const grouped = {};
  if (!commentsJson?.data) return grouped;
  mergeIncluded(commentsJson, usersMap, {});
  commentsJson.data.forEach((c) => {
    const postId = c.relationships?.entity_id?.data?.id;
    if (!postId) return;
    if (!grouped[postId]) grouped[postId] = [];
    const text = (c.attributes?.field_comment_body?.value || c.attributes?.comment_body?.value || '').replace(/(<([^>]+)>)/gi, '');
    const commentUid = c.relationships?.uid?.data?.id;
    const commentMetaUid = c.relationships?.uid?.data?.meta?.drupal_internal__target_id ?? null;
    if (commentUid && commentMetaUid && usersMap[commentUid]) {
      usersMap[commentUid] = { ...usersMap[commentUid], uid: usersMap[commentUid].uid ?? commentMetaUid };
    } else if (commentUid && commentMetaUid && !usersMap[commentUid]) {
      usersMap[commentUid] = { name: 'Community Member', uid: commentMetaUid };
    }
    const authorEntry = commentUid ? usersMap[commentUid] : null;
    const authorName = (typeof authorEntry === 'object' ? authorEntry?.name : authorEntry) || 'Community Member';
    const authorDrupalUid = (typeof authorEntry === 'object' ? authorEntry?.uid : null) ?? commentMetaUid;
    grouped[postId].push({
      id: c.id,
      author: authorName,
      avatar: authorDrupalUid ? avatarProxyUrl({ uid: authorDrupalUid }) : null,
      initials: authorName.substring(0, 2).toUpperCase(),
      text,
      parentId: c.relationships?.pid?.data?.id || null,
      authorUuid: commentUid || null,
      authorDrupalUid: authorDrupalUid || null,
    });
  });
  return grouped;
}

function mapApiItemsToFeedPosts(items, ctx, currentLoggedUser) {
  const {
    usersMap, filesMap, commentsGroupedByPost, likesCountMap, likesUsersMap = {}, userLikesMap,
    followingMeta, feelingsMeta = {}, authorPrefs,
  } = ctx;

  return items.map((item, idx) => {
    const uid = item.relationships?.user_id?.data?.id;
    const metaUid = item.relationships?.user_id?.data?.meta?.drupal_internal__target_id ?? null;
    if (uid && metaUid) {
      const prev = typeof usersMap[uid] === 'object' ? usersMap[uid] : null;
      usersMap[uid] = {
        name: prev?.name || item.attributes?.field_author_name || 'Community Member',
        uid: prev?.uid ?? metaUid,
      };
    }
    const authorEntry = uid ? usersMap[uid] : null;
    const authorName =
      (typeof authorEntry === 'object' ? authorEntry?.name : authorEntry) ||
      item.attributes?.field_author_name ||
      'Community Member';
    const authorUsername = (typeof authorEntry === 'object' ? authorEntry?.username : '') || '';
    const authorKey = String(authorName || '').trim().toLowerCase();
    const authorDrupalUid = (typeof authorEntry === 'object' ? authorEntry?.uid : null) ?? metaUid;
    const role = authorName.toLowerCase() === 'admin' ? 'Administrator' : '';
    const postComments = commentsGroupedByPost[item.id] || [];
    const likesCount = likesCountMap[item.id] || 0;
    const likedBy = likesUsersMap[item.id] || [];

    let postImg = null;
    let postImgs = [];
    let postVideos = [];
    let imageIds = [];
    let videoIds = [];
    if (item.type === 'post--photo') {
      const fileRel = item.relationships?.field_post_image?.data;
      const rawImageIds = Array.isArray(fileRel)
        ? fileRel.map((r) => r?.id).filter(Boolean)
        : (fileRel?.id ? [fileRel.id] : []);
      const resolvedImgs = rawImageIds
        .map((fid) => ({ id: fid, url: filesMap[fid] }))
        .filter((x) => Boolean(x.url));
      imageIds = resolvedImgs.map((x) => x.id);
      postImgs = resolvedImgs.map((x) => x.url);
      postImg = postImgs.length > 0 ? postImgs[0] : null;

      const videoRel = item.relationships?.field_post_video?.data;
      const rawVideoIds = Array.isArray(videoRel)
        ? videoRel.map((r) => r?.id).filter(Boolean)
        : (videoRel?.id ? [videoRel.id] : []);
      const resolvedVideos = rawVideoIds
        .map((fid) => ({ id: fid, url: filesMap[fid] }))
        .filter((x) => Boolean(x.url));
      videoIds = resolvedVideos.map((x) => x.id);
      postVideos = resolvedVideos.map((x) => x.url);
    }

    const created = item.attributes?.created;
    return {
      id: item.id || `db-post-${idx}`,
      apiType: item.type || 'post--post',
      visibility: followingMeta[item.id] === 'following' || String(item.attributes?.field_visibility || '1') === '3'
        ? '3'
        : String(item.attributes?.field_visibility || '1'),
      author: authorName,
      authorUsername,
      authorUuid: uid || null,
      authorDrupalUid: authorDrupalUid || null,
      role,
      tag: null,
      avatar: authorDrupalUid ? avatarProxyUrl({ uid: authorDrupalUid }) : null,
      initials: authorName.substring(0, 2).toUpperCase(),
      time: created ? new Date(created).toLocaleString() : 'Recently',
      sortTs: created ? new Date(created).getTime() : 0,
      content: item.attributes?.field_post?.value || item.attributes?.body?.value || 'Shared an update',
      feeling: feelingsMeta[item.id] || null,
      image: postImg,
      images: postImgs,
      videos: postVideos,
      imageIds,
      videoIds,
      allowLikes: authorPrefs[authorKey]?.allow_likes !== false,
      allowComments: authorPrefs[authorKey]?.allow_comments !== false,
      userReaction: userLikesMap[item.id] ? 'like' : null,
      likesCount,
      likedBy,
      dislikesCount: 0,
      lovesCount: 0,
      commentsCount: postComments.length,
      comments: postComments,
    };
  });
}

function mergeFeedPosts(existing, incoming) {
  const byId = new Map();
  [...existing, ...incoming].forEach((p) => byId.set(p.id, p));
  return Array.from(byId.values()).sort((a, b) => (b.sortTs || 0) - (a.sortTs || 0));
}

async function fetchPostBatch(textOffset, photoOffset, limit) {
  const jsonHeaders = { Accept: 'application/vnd.api+json' };
  const [photoRes, postRes] = await Promise.all([
    fetch(`${getApiUrl()}/jsonapi/post/photo?include=user_id,field_post_image,field_post_video&sort=-created&page[limit]=${limit}&page[offset]=${photoOffset}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: jsonHeaders,
    }),
    fetch(`${getApiUrl()}/jsonapi/post/post?include=user_id&sort=-created&page[limit]=${limit}&page[offset]=${textOffset}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: jsonHeaders,
    }),
  ]);

  const usersMap = {};
  const filesMap = {};
  let photoItems = [];
  let textItems = [];

  if (photoRes.ok) {
    const photoJson = JSON.parse(await photoRes.text());
    mergeIncluded(photoJson, usersMap, filesMap);
    photoItems = photoJson.data || [];
  }
  if (postRes.ok) {
    const postJson = JSON.parse(await postRes.text());
    mergeIncluded(postJson, usersMap, filesMap);
    textItems = postJson.data || [];
  }

  const items = [...photoItems, ...textItems]
    .filter(isPublicFeedPost)
    .sort((a, b) => new Date(b.attributes?.created || 0) - new Date(a.attributes?.created || 0));

  return {
    items,
    textCount: textItems.length,
    photoCount: photoItems.length,
    usersMap,
    filesMap,
  };
}

// Auth is resolved from Drupal session via fetchCurrentSessionUser().

function MainMasterSocialFrontendContent() {

  /* ---------- Shell state ---------- */
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rawTopicParam = (searchParams.get('topic') || '').trim().replace(/^#/, '');
  const activeTopicKey = rawTopicParam ? `#${rawTopicParam.toLowerCase()}` : '';

  const { isMobile } = useResponsive();
  const [toastMsg, setToastMsg] = useState('');
  const [currentUser, setCurrentUser] = useState({ name: 'Guest', role: 'Member', initials: 'GU', avatar: null });

  /* ---------- Auth guard: open login first if not logged in ---------- */
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const checkSession = async () => {
      try {
        const me = await fetchCurrentSessionUser();
        if (cancelled) return;
        if (!me?.authenticated) {
          router.replace('/login');
          return;
        }
        setCurrentUser({
          name: me.name,
          username: me.username || me.name,
          role: me.role || 'Employee',
          initials: me.initials || (me.name || 'GU').substring(0, 2).toUpperCase(),
          avatar: me.avatar || null,
          uuid: me.uuid || null,
          uid: me.uid || null,
        });
        setAuthChecked(true);
      } catch {
        // Retry once before treating as transient failure (avoid kicking to /login on brief 5xx/network blips).
        try {
          const retryMe = await fetchCurrentSessionUser({ force: true });
          if (cancelled) return;
          if (!retryMe?.authenticated) {
            router.replace('/login');
            return;
          }
          setCurrentUser({
            name: retryMe.name,
            username: retryMe.username || retryMe.name,
            role: retryMe.role || 'Employee',
            initials: retryMe.initials || (retryMe.name || 'GU').substring(0, 2).toUpperCase(),
            avatar: retryMe.avatar || null,
            uuid: retryMe.uuid || null,
            uid: retryMe.uid || null,
          });
          setAuthChecked(true);
        } catch {
          if (!cancelled) {
            toast.error('Could not reach server to verify your session. Please try refreshing.');
          }
        }
      }
    };
    checkSession();
    return () => { cancelled = true; };
  }, [router]);

  useEffect(() => {
    const onSessionUpdated = async () => {
      try {
        const me = await fetchCurrentSessionUser({ force: true });
        if (!me?.authenticated) return;
        const uid = me.uid || null;
        const nextAvatar = uid
          ? avatarProxyUrl({ uid, v: Date.now() })
          : (me.avatar || null);
        setCurrentUser((prev) => ({
          ...prev,
          name: me.name || prev.name,
          username: me.username || prev.username,
          role: me.role || prev.role,
          initials: me.initials || prev.initials,
          avatar: nextAvatar,
          uuid: me.uuid || prev.uuid,
          uid: uid || prev.uid,
        }));
        if (uid != null) {
          const bump = (item) => {
            if (!item) return item;
            const itemUid = item.uid ?? item.authorDrupalUid ?? item.authorUid ?? item.drupalUid;
            if (itemUid == null || String(itemUid) !== String(uid)) return item;
            return { ...item, avatar: nextAvatar };
          };
          setPosts((prev) => (prev || []).map((p) => {
            const next = bump(p);
            if (!Array.isArray(next.comments)) return next;
            const mapTree = (nodes) => (nodes || []).map((c) => {
              const n = bump(c);
              return { ...n, replies: mapTree(n.replies) };
            });
            return { ...next, comments: mapTree(next.comments) };
          }));
        }
      } catch (_) { /* keep */ }
    };
    if (typeof window === 'undefined') return undefined;
    window.addEventListener('openserver:session-updated', onSessionUpdated);
    return () => window.removeEventListener('openserver:session-updated', onSessionUpdated);
  }, []);

  const [topRecognized, setTopRecognized] = useState([]);
  const [topRecognizedLoading, setTopRecognizedLoading] = useState(true);

  useEffect(() => {
    if (!authChecked) return undefined;
    const meKey = String(currentUser?.name || '').trim().toLowerCase();
    let cancelled = false;
    setTopRecognizedLoading(true);
    (async () => {
      try {
        const res = await fetch(`${getApiUrl()}/recognition_proxy.php`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const list = Array.isArray(json) ? json : (json.data || []);
        const byRecipient = new Map();
        list.forEach((r) => {
          const recName = String(r?.recipient || '').trim();
          if (!recName) return;
          const key = recName.toLowerCase();
          const prev = byRecipient.get(key) || {
            key,
            name: recName,
            awards: 0,
            likes: 0,
            latestBadge: '',
            latestDate: '',
          };
          prev.awards += 1;
          prev.likes += Number(r?.likes || 0);
          const d = String(r?.date || '');
          if (!prev.latestBadge || (d && d >= prev.latestDate)) {
            prev.latestBadge = String(r?.badge || '').trim();
            prev.latestDate = d;
          }
          byRecipient.set(key, prev);
        });
        const ranked = Array.from(byRecipient.values())
          .sort((a, b) => (
            b.awards - a.awards ||
            b.likes - a.likes ||
            String(b.latestDate).localeCompare(String(a.latestDate))
          ))
          .slice(0, 5);
        if (!cancelled) setTopRecognized(ranked);

        if (!meKey) return;
        const mine = list.filter((r) => String(r.recipient || '').trim().toLowerCase() === meKey);
        if (!mine.length) return;
        const seenRaw = typeof window !== 'undefined' ? window.localStorage.getItem('openserver_recognition_seen_v1') : '[]';
        let seen = [];
        try { seen = JSON.parse(seenRaw || '[]'); } catch (_) { seen = []; }
        const unseen = mine.find((r) => r.id && !seen.includes(r.id));
        if (unseen && !cancelled) setRecognitionGreeting(unseen);
      } catch (_) {
        if (!cancelled) setTopRecognized([]);
      } finally {
        if (!cancelled) setTopRecognizedLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authChecked, currentUser?.name]);

  /* ---------- Home state ---------- */
  const [events, setEvents] = useState([]);
  const [people, setPeople] = useState([]);
  const [peopleLoading, setPeopleLoading] = useState(true);
  const [followingPeople, setFollowingPeople] = useState({});
  const [requestedPeople, setRequestedPeople] = useState({});
  const [birthdays, setBirthdays] = useState([]);
  const [birthdaysLoading, setBirthdaysLoading] = useState(true);
  const [likesModal, setLikesModal] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  useEffect(() => {
    if (!authChecked) return undefined;
    let cancelled = false;
    setBirthdaysLoading(true);
    (async () => {
      try {
        const res = await fetch('/api/birthdays', { cache: 'no-store' });
        const json = res.ok ? await res.json() : { data: [] };
        if (!cancelled) setBirthdays(Array.isArray(json.data) ? json.data : []);
      } catch (_) {
        if (!cancelled) setBirthdays([]);
      } finally {
        if (!cancelled) setBirthdaysLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authChecked]);

  const [newPostText, setNewPostText] = useState('');
  const [selectedFeeling, setSelectedFeeling] = useState(null);
  const [showFeelingPicker, setShowFeelingPicker] = useState(false);
  const [feelingTab, setFeelingTab] = useState('feelings');
  const [feelingOptions, setFeelingOptions] = useState(FEELING_OPTIONS);
  const [postVisibility, setPostVisibility] = useState('1');
  const [isVisibilityMenuOpen, setIsVisibilityMenuOpen] = useState(false);
  const [editingPost, setEditingPost] = useState(null);
  const [newPostImages, setNewPostImages] = useState([]);
  const [newPostFiles, setNewPostFiles] = useState([]);
  const [newImageUrlInput, setNewImageUrlInput] = useState('');
  const [showMediaModal, setShowMediaModal] = useState(false);
  const [openCommentPostId, setOpenCommentPostId] = useState(null); // ✅ was 'p1' (demo)
  const [commentInputs, setCommentInputs] = useState({});
  /** { postId, commentId, author } when replying to a nested comment */
  const [replyTo, setReplyTo] = useState(null);
  const [likedAnimationPostId, setLikedAnimationPostId] = useState(null);
  const [posts, setPosts] = useState([]); // ✅ NO demo data anymore — only real DB posts
  const [recognitionGreeting, setRecognitionGreeting] = useState(null);
  const [textOffset, setTextOffset] = useState(0);
  const [photoOffset, setPhotoOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [publishingPost, setPublishingPost] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedReloadKey, setFeedReloadKey] = useState(0);
  const loadMoreRef = useRef(null);
  const feedContextRef = useRef(null);
  const loadingMoreRef = useRef(false);
  const textOffsetRef = useRef(0);
  const photoOffsetRef = useRef(0);
  const hasMoreRef = useRef(true);

  useEffect(() => {
    if (!authChecked) return;

    async function loadFeedMetadata() {
      const jsonHeaders = { Accept: 'application/vnd.api+json' };
      const settled = await Promise.allSettled([
        fetch(`${getApiUrl()}/jsonapi/comment/post_comment?include=uid,pid&sort=created&page[limit]=500`, {
          credentials: 'include',
          cache: 'no-store',
          headers: jsonHeaders,
        }),
        fetch(`${getApiUrl()}/likes_proxy.php?_cb=${Date.now()}`, {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch(`${getApiUrl()}/post_meta_proxy.php`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        }),
        fetch(`${getApiUrl()}/prefs_proxy.php?all=1`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        }),
        fetch(`${getApiUrl()}/feeling_proxy.php`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        }),
        fetch(`${getApiUrl()}/follow_proxy.php`, {
          credentials: 'include',
          cache: 'no-store',
        }),
      ]);

      const commentsRes = settled[0].status === 'fulfilled' ? settled[0].value : null;
      const likesRes = settled[1].status === 'fulfilled' ? settled[1].value : null;
      const metaRes = settled[2].status === 'fulfilled' ? settled[2].value : null;
      const prefsRes = settled[3].status === 'fulfilled' ? settled[3].value : null;
      const feelingRes = settled[4].status === 'fulfilled' ? settled[4].value : null;
      const followRes = settled[5].status === 'fulfilled' ? settled[5].value : null;

      const usersMap = {};
      const filesMap = {};
      let commentsGroupedByPost = {};
      if (commentsRes?.ok) {
        commentsGroupedByPost = buildCommentsGrouped(await commentsRes.json(), usersMap);
      }

      const currentLoggedUser = currentUser.name || 'admin';
      const currentLoggedUsername = currentUser.username || currentUser.name || '';
      const likesCountMap = {};
      const likesUsersMap = {};
      const userLikesMap = {};
      if (likesRes?.ok) {
        const likesJson = await likesRes.json();
        (likesJson.data || []).forEach((like) => {
          const postId = like.relationships?.entity_id?.data?.id;
          if (postId) {
            likesCountMap[postId] = (likesCountMap[postId] || 0) + 1;
            const likeUser = String(like.attributes?.username || 'anonymous').trim();
            if (!likesUsersMap[postId]) likesUsersMap[postId] = [];
            if (
              likeUser &&
              likeUser.toLowerCase() !== 'anonymous' &&
              !likesUsersMap[postId].some((u) => u.toLowerCase() === likeUser.toLowerCase())
            ) {
              likesUsersMap[postId].push(likeUser);
            }
            if (
              likeUser.toLowerCase() === currentLoggedUser.toLowerCase() ||
              (currentLoggedUsername && likeUser.toLowerCase() === currentLoggedUsername.toLowerCase())
            ) {
              userLikesMap[postId] = true;
            }
          }
        });
      }

      let followingMeta = {};
      if (metaRes?.ok) {
        try {
          const mj = await metaRes.json();
          followingMeta = mj.data || {};
        } catch (_) { /* keep empty */ }
      }

      let authorPrefs = {};
      if (prefsRes?.ok) {
        try {
          const pj = await prefsRes.json();
          authorPrefs = pj.data || {};
        } catch (_) { /* keep empty */ }
      }

      let feelingsMeta = {};
      if (feelingRes?.ok) {
        try {
          const fj = await feelingRes.json();
          feelingsMeta = fj.data || {};
          if (Array.isArray(fj.options) && fj.options.length > 0) {
            setFeelingOptions(fj.options);
          }
        } catch (_) { /* keep empty */ }
      }

      const nextFollows = {};
      const nextRequested = {};
      try {
        if (followRes?.ok) {
          const fJson = await followRes.json();
          const meUuid = (fJson.current_user?.uuid || currentUser.uuid || '').toLowerCase();
          const meUid = String(fJson.current_user?.uid || currentUser.uid || '');
          (fJson.data || []).forEach((row) => {
            const followerUuid = String(row.follower_uuid || '').toLowerCase();
            const followerUid = String(row.follower_uid || '');
            const isMine = (meUuid && followerUuid === meUuid) || (meUid && followerUid === meUid);
            if (!isMine) return;
            const targetUuid = (row.target_uuid || '').toLowerCase();
            const targetUid = String(row.target_uid || '').trim();
            const targetName = (row.target_name || '').toLowerCase();
            if (targetUuid) nextFollows[targetUuid] = true;
            if (targetUid) nextFollows[`uid:${targetUid}`] = true;
            if (targetName) nextFollows[targetName] = true;
          });
          (fJson.requests_sent || []).forEach((row) => {
            const targetUuid = (row.target_uuid || '').toLowerCase();
            const targetUid = String(row.target_uid || '').trim();
            const targetName = (row.target_name || '').toLowerCase();
            const targetAcct = (row.target_account_name || '').toLowerCase();
            if (targetUuid) nextRequested[targetUuid] = true;
            if (targetUid) nextRequested[`uid:${targetUid}`] = true;
            if (targetName) nextRequested[targetName] = true;
            if (targetAcct) nextRequested[targetAcct] = true;
          });
          setFollowingPeople(nextFollows);
          setRequestedPeople(nextRequested);
        }
      } catch (_) { /* sidebar follow state */ }

      feedContextRef.current = {
        usersMap,
        filesMap,
        commentsGroupedByPost,
        likesCountMap,
        likesUsersMap,
        userLikesMap,
        followingMeta,
        feelingsMeta,
        followingSet: nextFollows,
        authorPrefs,
        currentLoggedUser,
      };
    }

    async function loadInitialFeed() {
      setLoadingInitial(true);
      setPosts([]);
      setTextOffset(0);
      setPhotoOffset(0);
      textOffsetRef.current = 0;
      photoOffsetRef.current = 0;
      setHasMore(true);
      hasMoreRef.current = true;

      try {
        const [, batch] = await Promise.all([
          loadFeedMetadata(),
          fetchPostBatch(0, 0, FEED_PAGE_SIZE),
        ]);
        Object.assign(feedContextRef.current.usersMap, batch.usersMap);
        Object.assign(feedContextRef.current.filesMap, batch.filesMap);

        const mapped = mapApiItemsToFeedPosts(
          batch.items,
          feedContextRef.current,
          currentUser.name || 'admin',
        );
        setPosts(mapped);

        const nextTextOffset = FEED_PAGE_SIZE;
        const nextPhotoOffset = FEED_PAGE_SIZE;
        textOffsetRef.current = nextTextOffset;
        photoOffsetRef.current = nextPhotoOffset;
        setTextOffset(nextTextOffset);
        setPhotoOffset(nextPhotoOffset);

        const more = batch.textCount >= FEED_PAGE_SIZE || batch.photoCount >= FEED_PAGE_SIZE;
        setHasMore(more);
        hasMoreRef.current = more;
      } catch (err) {
        console.error('LOAD POSTS ERROR:', err);
        const msg = err?.message || 'Unknown error';
        if (!/aborted|cancel/i.test(msg)) {
          toast.error(`Failed to load posts: ${msg}`);
        }
      } finally {
        setLoadingInitial(false);
      }
    }

    loadInitialFeed();

    async function loadWidgetsData() {
      try {
        setPeopleLoading(true);
        const [evtSettled, usrSettled] = await Promise.allSettled([
          fetch(`${getApiUrl()}/jsonapi/node/event?sort=-created&page[limit]=15`),
          fetch(`${getApiUrl()}/jsonapi/user/user?sort=-created&page[limit]=10`, {
            credentials: 'include',
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' }
          }),
        ]);
        const evtRes = evtSettled.status === 'fulfilled' ? evtSettled.value : null;
        const usrRes = usrSettled.status === 'fulfilled' ? usrSettled.value : null;
        if (evtRes?.ok) {
          const evtJson = await evtRes.json();
          if (evtJson.data?.length > 0) {
            const now = new Date();
            const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            const apiEvents = evtJson.data
              .filter((item) => {
                const endRaw = item.attributes?.field_event_date_end?.value
                  || item.attributes?.field_event_date?.value
                  || item.attributes?.field_date?.value
                  || '';
                const ymd = String(endRaw).slice(0, 10);
                return !/^\d{4}-\d{2}-\d{2}$/.test(ymd) || ymd >= todayYmd;
              })
              .slice(0, 3)
              .map(item => {
              const rawDate = item.attributes?.field_event_date?.value
                || item.attributes?.field_date?.value
                || item.attributes?.created;
              const dt = rawDate ? new Date(rawDate) : new Date();
              const mon = dt.toLocaleString('en-US', { month: 'short' }).toUpperCase();
              const day = dt.getDate().toString().padStart(2, '0');
              const timeStr = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              const dateStr = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
              const loc = item.attributes?.field_location || item.attributes?.field_event_location || 'Online';
              return {
                id: item.id,
                m: mon,
                d: day,
                title: item.attributes?.title || 'Community Event',
                meta: `${dateStr} • ${timeStr}`,
                loc: loc
              };
            });
            setEvents(apiEvents);
          } else {
            setEvents([]);
          }
        } else {
          setEvents([]);
        }

        if (usrRes?.ok) {
          const usrJson = await usrRes.json();
          if (usrJson.data?.length > 0) {
            const colors = [
              { bg: C.primarySoft, c: C.primary },
              { bg: C.accentSoft, c: C.accent },
              { bg: C.successSoft, c: C.success },
              { bg: '#f1f5f9', c: '#334155' },
              { bg: '#e0f2fe', c: '#0369a1' }
            ];
            
const selfName = String(currentUser.name || '')
  .trim()
  .toLowerCase();

const selfUsername = String(currentUser.username || '')
  .trim()
  .toLowerCase();

const selfUid = String(currentUser.uid || '').trim();

const selfUuid = String(currentUser.uuid || '')
  .trim()
  .toLowerCase();

const apiPeople = usrJson.data
  .filter(u => {

    const username = String(
      u.attributes?.name || ''
    )
      .trim()
      .toLowerCase();

    const displayName = String(
      u.attributes?.display_name || ''
    )
      .trim()
      .toLowerCase();

    const uid = String(
      u.attributes?.drupal_internal__uid ??
      u.meta?.drupal_internal__target_id ??
      ''
    ).trim();

    const uuid = String(
      u.id || ''
    )
      .trim()
      .toLowerCase();

    // Remove Anonymous
    if (!username || username === 'anonymous') {
      return false;
    }

    // Remove logged-in user by display name
    if (selfName && displayName === selfName) {
      return false;
    }

    // Remove logged-in user by username
    if (selfUsername && username === selfUsername) {
      return false;
    }

    // Remove logged-in user by UID
    if (selfUid && uid === selfUid) {
      return false;
    }

    // Remove logged-in user by UUID
    if (selfUuid && uuid === selfUuid) {
      return false;
    }

    return true;
  })
              .slice(0, 20)
              .map((item, idx) => {
                const name = item.attributes.display_name || item.attributes.name;
                const username = item.attributes.name;
                const initials = name.substring(0, 2).toUpperCase();
                const uid =
                  item.attributes?.drupal_internal__uid ??
                  item.meta?.drupal_internal__target_id ??
                  null;
                return { id: item.id, uid, name, username, i: initials, avatar: uid ? avatarProxyUrl({ uid }) : null, ...colors[idx % colors.length] };
              });
            setPeople(apiPeople);
          } else {
            setPeople([]);
          }
        } else {
          setPeople([]);
        }
        setPeopleLoading(false);
      } catch (err) { }
    }
    loadWidgetsData();
  }, [authChecked, currentUser.name, currentUser.uuid, pathname, feedReloadKey]);

  const loadMorePosts = useCallback(async () => {
    if (loadingMoreRef.current || !hasMoreRef.current || !feedContextRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const batch = await fetchPostBatch(
        textOffsetRef.current,
        photoOffsetRef.current,
        FEED_PAGE_SIZE,
      );
      Object.assign(feedContextRef.current.usersMap, batch.usersMap);
      Object.assign(feedContextRef.current.filesMap, batch.filesMap);

      const mapped = mapApiItemsToFeedPosts(
        batch.items,
        feedContextRef.current,
        currentUser.name || 'admin',
      );
      setPosts((prev) => mergeFeedPosts(prev, mapped));

      textOffsetRef.current += FEED_PAGE_SIZE;
      photoOffsetRef.current += FEED_PAGE_SIZE;
      setTextOffset(textOffsetRef.current);
      setPhotoOffset(photoOffsetRef.current);

      const more = batch.textCount >= FEED_PAGE_SIZE || batch.photoCount >= FEED_PAGE_SIZE;
      hasMoreRef.current = more;
      setHasMore(more);
    } catch (err) {
      console.error('LOAD MORE POSTS ERROR:', err);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [currentUser.name]);

  useEffect(() => {
    if (!authChecked || loadingInitial || loadingMore || !hasMore) return undefined;

    // When filtering by #topic after refresh, keep loading older batches automatically until matches are found (or feed ends).
    if (activeTopicKey) {
      const activeFollowMap = {
        ...(feedContextRef.current?.followingSet || {}),
        ...followingPeople,
      };
      const topicMatchCount = posts.filter(
        (post) =>
          canViewFeedPost(post, currentUser, activeFollowMap) &&
          extractPostHashtags(post?.content || '').some(([k]) => k === activeTopicKey),
      ).length;
      if (topicMatchCount < 5) {
        loadMorePosts();
        return undefined;
      }
    }

    const el = loadMoreRef.current;
    if (!el) return undefined;

    const maybeLoadIfNearBottom = () => {
      if (loadingMoreRef.current || !hasMoreRef.current) return;
      const rect = el.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 300) {
        loadMorePosts();
      }
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) loadMorePosts();
      },
      { rootMargin: '300px' },
    );
    observer.observe(el);
    window.addEventListener('scroll', maybeLoadIfNearBottom, { passive: true });
    maybeLoadIfNearBottom();

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', maybeLoadIfNearBottom);
    };
  }, [authChecked, activeTopicKey, currentUser, followingPeople, hasMore, loadMorePosts, loadingInitial, loadingMore, posts]);

  const savePostsState = (updated) => {
    setPosts(updated);
  };
  const showToast = (msg) => {
    if (/fail|error|offline|not logged/i.test(msg)) toast.error(msg);
    else toast.success(msg);
  };

  const handlePostReaction = async (postId, type) => {
    const post = posts.find((p) => p.id === postId);
    if (!post) return;
    const isOwn = String(post.author || '').toLowerCase() === String(currentUser.name || '').toLowerCase();
    if (type === 'like' && post.allowLikes === false && !isOwn) {
      showToast('Likes are disabled on this post.');
      return;
    }

    const postTitle = post ? (post.content.length > 30 ? post.content.substring(0, 30) + '...' : post.content) : 'a post';
    const isRemoving = post.userReaction === type;

    const actorLabel = currentUser.name || currentUser.username || 'admin';
    const updated = posts.map((p) => {
      if (p.id !== postId) return p;
      let likes = p.likesCount, loves = p.lovesCount, dislikes = p.dislikesCount;
      let nextLikedBy = Array.isArray(p.likedBy) ? [...p.likedBy] : [];
      if (isRemoving) {
        if (type === 'like') {
          likes = Math.max(0, likes - 1);
          nextLikedBy = nextLikedBy.filter(
            (u) =>
              u.toLowerCase() !== actorLabel.toLowerCase() &&
              (!currentUser.username || u.toLowerCase() !== String(currentUser.username).toLowerCase())
          );
        }
        if (type === 'love') loves = Math.max(0, loves - 1);
        if (type === 'dislike') dislikes = Math.max(0, dislikes - 1);
        return { ...p, userReaction: null, likesCount: likes, likedBy: nextLikedBy, lovesCount: loves, dislikesCount: dislikes };
      }
      if (type === 'like') {
        likes++;
        if (actorLabel && !nextLikedBy.some((u) => u.toLowerCase() === actorLabel.toLowerCase())) {
          nextLikedBy.unshift(actorLabel);
        }
      }
      if (type === 'love') loves++; if (type === 'dislike') dislikes++;
      return { ...p, userReaction: type, likesCount: likes, likedBy: nextLikedBy, lovesCount: loves, dislikesCount: dislikes };
    });
    savePostsState(updated);

    if (type === 'like' && post.apiType) {
      try {
        const tokenRes = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
        const csrfToken = await tokenRes.text();

        const currentLoggedUser = currentUser.name || 'admin';

        if (isRemoving) {
          const delRes = await fetch(`${getApiUrl()}/likes_proxy.php?id=${encodeURIComponent(postId)}`, {
            method: 'DELETE', credentials: 'include',
            headers: {
              'X-CSRF-Token': csrfToken,
              'X-Logged-In-User': currentLoggedUser
            }
          });
          if (!delRes.ok) {
            savePostsState(posts);
            const errData = await delRes.json().catch(() => null);
            showToast(`Could not remove like: ${errData?.error || delRes.statusText}`);
            return;
          }
          showToast('Removed reaction');
        } else {
          const body = { data: { type: 'vote--like', relationships: { entity_id: { data: { type: post.apiType, id: postId } } } } };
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
          if (!res.ok) {
            const errData = await res.json().catch(() => null);
            const errMsg = errData?.error || errData?.errors?.[0]?.detail || res.statusText || 'Forbidden/Access Denied';
            showToast(`Like Database Error: ${errMsg}`);
            savePostsState(posts);
            return;
          }
          showToast('Reacted to post!');
        }
      } catch (e) {
        console.error('Like API failed', e);
        savePostsState(posts);
        showToast('Could not update reaction. Please try again.');
        return;
      }
    } else {
      showToast(isRemoving ? 'Removed reaction' : 'Reacted to post!');
    }

    const actionText = type === 'like' ? 'liked the post' : type === 'love' ? 'loved the post' : 'disliked the post';
    if (!isRemoving) {
      recordActivityLog(currentUser.name, actionText + ':', postTitle, 'like', post.image || null);
    }
   async function recordActivityLog(
    user,
    action,
    target,
    icon = 'zap',
     postImage = null
) {
    try {

        const cleanUser = String(user || 'Someone').trim();
        const cleanAction = String(action || 'performed an action').trim();
        const cleanTarget = String(target || '').trim();

        let text = `${cleanUser} ${cleanAction}`;

        if (cleanTarget) {
            text += ` "${cleanTarget}"`;
        }

        if (postImage) {
            text += ` [img:${postImage}]`;
        }

        console.log('ACTIVITY TEXT:', text);

        const res = await fetch(
            `${getApiUrl()}/activity_proxy.php`,
            {
                method: 'POST',

                credentials: 'include',

                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },

                body: JSON.stringify({
                    message: text,
                    output: text
                })
            }
        );

        const result = await res.json();

        console.log(
            'ACTIVITY CREATE RESPONSE:',
            result
        );

        if (!res.ok) {

            console.error(
                'Activity API error:',
                result
            );

            return false;
        }

        return true;

    } catch (error) {

        console.error(
            'Activity log failed:',
            error
        );

        return false;
    }
}
    if (!isRemoving && (type === 'like' || type === 'love')) {
      const isOwn = String(post.author || '').toLowerCase() === String(currentUser.name || '').toLowerCase();
      sendNotification('create_like_node_or_post', `${currentUser.name} ${actionText} "${postTitle}"`, isOwn ? null : post.authorDrupalUid);
    }
  };

  const handlePublishPost = async (e, override = null) => {
    e?.preventDefault();
    const rawText = override?.text != null ? String(override.text) : newPostText;
    const feelingToSave = selectedFeeling ? { ...selectedFeeling } : null;
    const trimmedRaw = String(rawText || '').trim();
    const filesToPost = override?.files != null ? override.files : newPostFiles;
    const reportProgress = typeof override?.onProgress === 'function' ? override.onProgress : null;

    if (!trimmedRaw && !feelingToSave && filesToPost.length === 0) {
      showToast('Please enter some text or select a photo/video.');
      return;
    }

    if (publishingPost) return;
    setPublishingPost(true);
    try {
      reportProgress?.({ label: 'Checking session…', percent: 0 });
      await assertAuthenticated(getApiUrl());

      reportProgress?.({ label: 'Preparing…', percent: 1 });
      const tokenRes = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
      const token = await tokenRes.text();
      const imageIds = [];
      const videoIds = [];

      const hasVideo = filesToPost.some((f) => isVideoFile(f));
      if (hasVideo) {
        reportProgress?.({ label: 'Preparing video…', percent: 2 });
        await ensurePostVideoField(getApiUrl());
      }

      if (filesToPost.length > 0) {
        const total = filesToPost.length;
        for (let i = 0; i < filesToPost.length; i += 1) {
          const file = filesToPost[i];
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
            const id = await uploadPostBinary(getApiUrl(), 'field_post_video', file, token, {
              onProgress: onFileProgress,
            });
            videoIds.push(id);
          } else {
            const id = await uploadPostBinary(getApiUrl(), 'field_post_image', file, token, {
              onProgress: onFileProgress,
            });
            imageIds.push(id);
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

      const isPhoto = imageIds.length > 0 || videoIds.length > 0;

      const body = {
        data: {
          type: isPhoto ? 'post--photo' : 'post--post',
          attributes: {
            field_post: {
              value: trimmedRaw || (videoIds.length ? 'Shared a video' : imageIds.length ? 'Shared an image' : 'Shared a feeling'),
              format: 'basic_html'
            },
            field_visibility: postVisibility === '3' ? '2' : postVisibility
          }
        }
      };

      if (isPhoto) {
        body.data.relationships = {};
        if (imageIds.length > 0) {
          body.data.relationships.field_post_image = {
            data: imageIds.map(id => ({
              type: 'file--file',
              id
            }))
          };
        }
        if (videoIds.length > 0) {
          body.data.relationships.field_post_video = {
            data: videoIds.map(id => ({
              type: 'file--file',
              id
            }))
          };
        }
      }

      reportProgress?.({ label: 'Publishing…', percent: 95 });
      const res = await fetch(`${getApiUrl()}/jsonapi/post/${isPhoto ? 'photo' : 'post'}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json', 'X-CSRF-Token': token },
        body: JSON.stringify(body)
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        console.error('Failed to post to API', errJson);
        let errMsg = errJson?.errors?.[0]?.detail || 'Unknown error occurred while posting.';
        if (/add post entities/i.test(errMsg)) {
          errMsg = 'Sign in again to upload';
        }
        const apiErr = new Error(errMsg);
        apiErr.__toasted = true;
        const friendly = friendlyMediaError(apiErr);
        setToastMsg(friendly);
        setTimeout(() => setToastMsg(''), 6000);
        throw apiErr;
      }

      const json = await res.json();
      reportProgress?.({ label: 'Uploaded!', percent: 100 });

      // Only clear composer / close modal after a successful create.
      setNewPostText('');
      setSelectedFeeling(null);
      setShowFeelingPicker(false);
      setNewPostImages([]);
      setNewPostFiles([]);
      setNewImageUrlInput('');
      setShowMediaModal(false);
      showToast('Post published successfully!');

      const preview =
        trimmedRaw ||
        (feelingToSave ? `${feelingToSave.emoji} ${feelingToSave.label}` : '') ||
        (videoIds.length ? 'Shared a video' : isPhoto ? 'Shared an image' : 'Shared an update');
      recordActivityLog(
        currentUser.name,
        'created a new post:',
        preview.length > 30 ? preview.substring(0, 30) + '...' : preview,
        'edit',
        null
      );
      notifyFollowers(
        'create_post_profile',
        `${currentUser.name} created a new post: "${preview.length > 30 ? preview.substring(0, 30) + '...' : preview}"`
      );
      notifyMentionedUsers({
        text: trimmedRaw,
        actorName: currentUser.name,
        actorUid: currentUser.uid,
        contextLabel: 'a post',
      });

      const realId = json.data?.id;
      if (realId && feelingToSave) {
        const feelingRes = await fetch(`${getApiUrl()}/feeling_proxy.php`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            id: realId,
            emoji: feelingToSave.emoji,
            label: feelingToSave.label,
            short: feelingToSave.short,
            group: feelingToSave.group,
          }),
        }).catch(() => null);
        if (!feelingRes || !feelingRes.ok) {
          showToast('Post saved, but pull open_social/feeling_proxy.php on server to save Feeling API.');
        }
      }
      if (realId && postVisibility === '3') {
        await fetch(`${getApiUrl()}/post_meta_proxy.php`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ id: realId, visibility: 'following' }),
        }).catch(() => {});
      }

      // Reload feed so media uses post_image.php URLs (not blob: previews).
      setFeedReloadKey((k) => k + 1);
    } catch (err) {
      console.error('API Error during post publish', err);
      if (!err?.__toasted) {
        const friendly = friendlyMediaError(err);
        setToastMsg(friendly);
        setTimeout(() => setToastMsg(''), 5000);
      }
      throw err;
    } finally {
      setPublishingPost(false);
    }
  };

  const handleAddComment = async (postId, parentCommentId = null) => {
    const text = commentInputs[postId];
    if (!text?.trim()) return;
    const post = posts.find((p) => p.id === postId);
    if (!post) return;
    const isOwn = String(post.author || '').toLowerCase() === String(currentUser.name || '').toLowerCase();
    if (post.allowComments === false && !isOwn) {
      showToast('Comments are disabled on this post.');
      return;
    }
    const parentId = parentCommentId || (replyTo?.postId === postId ? replyTo.commentId : null) || null;
    const tempCommentId = 'c-' + Date.now();
    const newComment = {
      id: tempCommentId,
      author: currentUser.name,
      avatar: currentUser.avatar || null,
      initials: currentUser.initials,
      text: text.trim(),
      parentId: parentId,
      authorUuid: currentUser.uuid || null,
      authorDrupalUid: currentUser.uid || null,
    };
    const updated = posts.map((p) => p.id === postId ? {
      ...p, commentsCount: p.commentsCount + 1,
      comments: [...(p.comments || []), newComment]
    } : p);
    savePostsState(updated);
    setCommentInputs({ ...commentInputs, [postId]: '' });
    setReplyTo(null);

    const emitCommentSideEffects = () => {
      showToast(parentId ? 'Reply added!' : 'Comment added!');
      recordActivityLog(
        currentUser.name,
        parentId ? 'replied on a comment:' : 'commented on the post:',
        text.length > 30 ? text.substring(0, 30) + '...' : text,
        'comment',
        post.image
      );
      sendNotification(
        'create_comment_author_node_post',
        `${currentUser.name} ${parentId ? 'replied on' : 'commented on'} a post: "${text.length > 30 ? text.substring(0, 30) + '...' : text}"`,
        isOwn ? null : post.authorDrupalUid
      );
      notifyMentionedUsers({
        text,
        actorName: currentUser.name,
        actorUid: currentUser.uid,
        contextLabel: 'a comment',
      });
      if (parentId) {
        const parentComment = (post.comments || []).find((c) => c.id === parentId);
        const parentAuthorUid = parentComment?.authorDrupalUid || parentComment?.uid || null;
        if (
          parentAuthorUid &&
          String(parentAuthorUid) !== String(post.authorDrupalUid || '') &&
          String(parentComment?.author || '').toLowerCase() !== String(currentUser.name || '').toLowerCase()
        ) {
          sendNotification(
            'create_comment_author_node_post',
            `${currentUser.name} replied to your comment: "${text.length > 30 ? text.substring(0, 30) + '...' : text}"`,
            parentAuthorUid
          );
        }
      }
    };

    const rollbackTempComment = () => {
      setPosts(prev => prev.map(p => p.id === postId ? {
        ...p, commentsCount: Math.max(0, p.commentsCount - 1),
        comments: (p.comments || []).filter(c => c.id !== tempCommentId)
      } : p));
    };

    if (post.apiType) {
      try {
        const tokenRes = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
        const csrfToken = await tokenRes.text();

        const postCommentForBundle = async (entityBundle) => {
          const relationships = {
            entity_id: { data: { type: entityBundle, id: postId } }
          };
          if (parentId) {
            relationships.pid = { data: { type: 'comment--post_comment', id: parentId } };
          }
          const body = {
            data: {
              type: 'comment--post_comment',
              attributes: {
                field_comment_body: { value: text.trim(), format: 'basic_html' },
                entity_type: 'post',
                field_name: 'field_post_comments'
              },
              relationships
            }
          };
          return fetch(`${getApiUrl()}/jsonapi/comment/post_comment`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/vnd.api+json',
              'Accept': 'application/vnd.api+json',
              'X-CSRF-Token': csrfToken
            },
            body: JSON.stringify(body)
          });
        };

        let res = await postCommentForBundle(post.apiType);
        let errData = !res.ok ? await res.json().catch(() => null) : null;
        let errMsg = errData?.errors?.[0]?.detail || res.statusText || '';

        if (!res.ok && /could not be found/i.test(errMsg)) {
          const altType = post.apiType === 'post--post' ? 'post--photo' : 'post--post';
          const altRes = await postCommentForBundle(altType);
          if (altRes.ok) {
            res = altRes;
            errData = null;
            errMsg = '';
          }
        }

        if (!res.ok) {
          rollbackTempComment();
          if (/could not be found/i.test(errMsg)) {
            showToast('This post is no longer available. Refreshing feed…');
            setFeedReloadKey((k) => k + 1);
          } else {
            showToast(`Backend Sync Failed: ${errMsg || 'Forbidden/Access Denied'}`);
          }
        } else {
          const json = await res.json();
          const realCommentId = json.data?.id;
          if (realCommentId) {
            setPosts(prev => prev.map(p => p.id === postId ? {
              ...p,
              comments: p.comments.map(c => c.id === tempCommentId ? { ...c, id: realCommentId } : c)
            } : p));
          }
          emitCommentSideEffects();
        }
      } catch (e) {
        console.error('Comment API failed', e);
        rollbackTempComment();
        showToast('Could not save comment. Check your connection and try again.');
      }
    } else {
      emitCommentSideEffects();
    }
  };

  const renderCommentThread = (comment, postId, depth = 0) => (
    <div key={comment.id} style={{ marginLeft: depth > 0 ? Math.min(depth * 18, 54) : 0 }}>
      <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
        <SafeAvatar
          src={comment.avatar}
          alt={comment.author}
          style={{ width: '28px', height: '28px', borderRadius: '50%' }}
          fallback={<div style={{ ...S.avatarBlue, width: '28px', height: '28px', fontSize: '10px' }}>{comment.initials || 'U'}</div>}
        />
        <div style={{ backgroundColor: depth > 0 ? C.primarySoft : '#f8fbff', padding: '8px 12px', borderRadius: '10px', flex: 1, borderLeft: depth > 0 ? `3px solid ${C.primarySoft}` : 'none' }}>
          <span style={{ fontWeight: 800, fontSize: '12px', display: 'block' }}>{comment.author}</span>
          <div style={{ fontSize: '13px', color: '#334155', marginTop: '2px', lineHeight: 1.45, wordBreak: 'break-word' }}>{renderContentWithTags(comment.text)}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '6px' }}>
            <button
              type="button"
              onClick={() => {
                setOpenCommentPostId(postId);
                setReplyTo({ postId, commentId: comment.id, author: comment.author });
              }}
              style={{
                background: 'none', border: 'none', padding: 0,
                color: C.primary, fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', gap: '4px'
              }}
            >
              <CornerDownRight size={12} /> Reply
            </button>
            {isCommentOwner(comment, currentUser, { allowAdmin: true }) && (
              <button
                type="button"
                title="Delete comment"
                aria-label="Delete comment"
                onClick={() => requestDeleteComment(postId, comment)}
                style={{
                  background: 'none', border: 'none', padding: '2px',
                  color: '#dc2626', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center'
                }}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>
      </div>
      {(comment.replies || []).length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
          {comment.replies.map((r) => renderCommentThread(r, postId, depth + 1))}
        </div>
      )}
    </div>
  );

 async function recordActivityLog(user, action, target, icon = 'zap', postImage = null) {
  try {
    let text = `${user} ${action} "${target}"`;

    if (postImage) {
      text += ` [img:${postImage}]`;
    }

    const res = await fetch(`${getApiUrl()}/activity_proxy.php`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        message: text,
        output: text
      })
    });

    const result = await res.json();

    console.log('ACTIVITY CREATE RESPONSE:', result);

    if (!res.ok) {
      console.error('Activity API error:', result);
    }

  } catch (err) {
    console.error('Activity log failed:', err);
  }
}

  const deletePost = (id) => {
    const post = posts.find((p) => p.id === id);
    if (!post) return;
    if (!isPostOwner(post, currentUser, { allowAdmin: true })) {
      showToast('You can only delete your own posts.');
      return;
    }
    setPendingDelete({ kind: 'post', post });
  };

  const requestDeleteComment = (postId, comment) => {
    if (!comment?.id) return;
    if (!isCommentOwner(comment, currentUser, { allowAdmin: true })) {
      showToast('You can only delete your own comments.');
      return;
    }
    setPendingDelete({ kind: 'comment', postId, comment });
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deletingBusy) return;
    setDeletingBusy(true);

    if (pendingDelete.kind === 'post') {
      const post = pendingDelete.post;
      const id = post.id;
      const previous = posts;
      const postTitle = post.content.length > 30 ? post.content.substring(0, 30) + '...' : post.content;
      savePostsState(posts.filter((p) => p.id !== id));

      try {
        if (post.apiType || post.id) {
          const res = await deletePostEntity({
            apiBase: getApiUrl(),
            id,
            type: post.apiType || 'post--post',
          });
          if (!res.ok && res.status !== 204) {
            savePostsState(previous);
            showToast('Could not delete post. Please try again.');
            return;
          }
          fetch(`${getApiUrl()}/feeling_proxy.php?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
            credentials: 'include',
          }).catch(() => {});
        }
        setPendingDelete(null);
        showToast('Post deleted');
        recordActivityLog(currentUser.name, 'deleted a post:', postTitle, 'delete');
      } catch (e) {
        console.error('Delete failed', e);
        savePostsState(previous);
        showToast('Could not delete post. Please try again.');
      } finally {
        setDeletingBusy(false);
      }
      return;
    }

    const { postId, comment } = pendingDelete;
    const previous = posts;
    savePostsState(posts.map((p) => {
      if (p.id !== postId) return p;
      const nextComments = removeCommentTreeFromList(p.comments || [], comment.id);
      return {
        ...p,
        comments: nextComments,
        commentsCount: nextComments.length,
      };
    }));

    try {
      if (comment.id && !String(comment.id).startsWith('c-')) {
        const res = await deleteCommentEntity({
          apiBase: getApiUrl(),
          id: comment.id,
          bundle: 'post_comment',
        });
        if (!res.ok && res.status !== 204) {
          savePostsState(previous);
          showToast('Could not delete comment. Please try again.');
          return;
        }
      }
      setPendingDelete(null);
      showToast('Comment deleted');
    } catch (e) {
      console.error('Comment delete failed', e);
      savePostsState(previous);
      showToast('Could not delete comment. Please try again.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handlePostEditSaved = (result) => {
    if (!editingPost) return;
    const targetId = editingPost.id;
    const nextImgs = Array.isArray(result.imageUrls) ? result.imageUrls : [];
    const nextVids = Array.isArray(result.videoUrls) ? result.videoUrls : [];
    savePostsState(
      posts.map((p) => {
        if (p.id !== targetId) return p;
        return {
          ...p,
          id: result.id || p.id,
          apiType: result.type || p.apiType,
          content: result.text ?? p.content,
          image: nextImgs[0] || null,
          images: nextImgs,
          videos: nextVids,
          imageIds: Array.isArray(result.imageIds) ? result.imageIds : [],
          videoIds: Array.isArray(result.videoIds) ? result.videoIds : [],
        };
      })
    );
    if (result.replacedId && result.id && result.id !== result.replacedId) {
      setFeedReloadKey((k) => k + 1);
    }
    setEditingPost(null);
  };

  const trends = ['#Innovation', '#CompanyNews', '#Leadership', '#Wellness', '#CustomerFirst', '#AI', '#Diversity'];

  const syncHomeFollowMaps = async () => {
    try {
      const fRes = await fetch(`${getApiUrl()}/follow_proxy.php`, { credentials: 'include', cache: 'no-store' });
      if (!fRes.ok) return;
      const fJson = await fRes.json();
      const meUuid = (fJson.current_user?.uuid || currentUser.uuid || '').toLowerCase();
      const meUid = String(fJson.current_user?.uid || currentUser.uid || '');
      const nextFollows = {};
      const nextRequested = {};
      (fJson.data || []).forEach((row) => {
        const followerUuid = String(row.follower_uuid || '').toLowerCase();
        const followerUid = String(row.follower_uid || '');
        if (!((meUuid && followerUuid === meUuid) || (meUid && followerUid === meUid))) return;
        const targetUuid = (row.target_uuid || '').toLowerCase();
        const targetUid = String(row.target_uid || '').trim();
        const targetName = (row.target_name || '').toLowerCase();
        if (targetUuid) nextFollows[targetUuid] = true;
        if (targetUid) nextFollows[`uid:${targetUid}`] = true;
        if (targetName) nextFollows[targetName] = true;
      });
      (fJson.requests_sent || []).forEach((row) => {
        const targetUuid = (row.target_uuid || '').toLowerCase();
        const targetUid = String(row.target_uid || '').trim();
        const targetName = (row.target_name || '').toLowerCase();
        const targetAcct = (row.target_account_name || '').toLowerCase();
        if (targetUuid) nextRequested[targetUuid] = true;
        if (targetUid) nextRequested[`uid:${targetUid}`] = true;
        if (targetName) nextRequested[targetName] = true;
        if (targetAcct) nextRequested[targetAcct] = true;
      });
      setFollowingPeople(nextFollows);
      setRequestedPeople(nextRequested);
      if (feedContextRef.current) {
        feedContextRef.current.followingSet = nextFollows;
      }
    } catch (_) { /* ignore */ }
  };

  useEffect(() => {
    if (!authChecked) return undefined;
    window.addEventListener('btl:follow-updated', syncHomeFollowMaps);
    return () => window.removeEventListener('btl:follow-updated', syncHomeFollowMaps);
  }, [authChecked, currentUser.uid, currentUser.uuid]);

  const handleFollowPerson = async (username) => {
    const key = username.toLowerCase();
    const personObj = people.find(p => (p.username || p.name).toLowerCase() === key);
    const targetUuid = personObj?.id;
    const uuidKey = (targetUuid || '').toLowerCase();
    const uidKey = personObj?.uid != null ? `uid:${String(personObj.uid).trim()}` : '';

    const isCurrentlyFollowing = Boolean(
      followingPeople[key] || (uuidKey && followingPeople[uuidKey]) || (uidKey && followingPeople[uidKey])
    );
    const isCurrentlyRequested = !isCurrentlyFollowing && Boolean(
      requestedPeople[key] || (uuidKey && requestedPeople[uuidKey]) || (uidKey && requestedPeople[uidKey])
    );
    const action = isCurrentlyFollowing ? 'unfollow' : isCurrentlyRequested ? 'cancel_request' : 'follow';

    const setKeyMap = (setter, val) => {
      setter((prev) => {
        const next = { ...prev };
        if (key) next[key] = val;
        if (uuidKey) next[uuidKey] = val;
        if (uidKey) next[uidKey] = val;
        return next;
      });
    };

    if (action === 'unfollow') {
      setKeyMap(setFollowingPeople, false);
    } else if (action === 'cancel_request') {
      setKeyMap(setRequestedPeople, false);
    } else {
      setKeyMap(setRequestedPeople, true);
    }

    if (targetUuid) {
      try {
        const res = await followUser({
          targetUuid,
          targetUid: personObj?.uid,
          targetName: username,
          action,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json().catch(() => ({}));
        if (json?.follow_status === 'following') {
          setKeyMap(setFollowingPeople, true);
          setKeyMap(setRequestedPeople, false);
        } else if (json?.follow_status === 'requested') {
          setKeyMap(setFollowingPeople, false);
          setKeyMap(setRequestedPeople, true);
        } else if (json?.follow_status === 'none') {
          setKeyMap(setFollowingPeople, false);
          setKeyMap(setRequestedPeople, false);
        }
      } catch (err) {
        console.error('Drupal follow sync failed:', err);
        setKeyMap(setFollowingPeople, isCurrentlyFollowing);
        setKeyMap(setRequestedPeople, isCurrentlyRequested);
      }
    }
  };


  if (!authChecked) return null;

  return (
    <AppShell>
      {recognitionGreeting && (
        <div
          role="dialog"
          aria-label="Recognition greeting"
          style={{
            position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 2000,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
          }}
          onClick={() => {
            try {
              const raw = window.localStorage.getItem('openserver_recognition_seen_v1');
              const seen = raw ? JSON.parse(raw) : [];
              if (recognitionGreeting.id && !seen.includes(recognitionGreeting.id)) {
                window.localStorage.setItem('openserver_recognition_seen_v1', JSON.stringify([...seen, recognitionGreeting.id]));
              }
            } catch (_) { /* ignore */ }
            setRecognitionGreeting(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#fff', borderRadius: 24, padding: '32px 28px', maxWidth: 440, width: '100%',
              textAlign: 'center', boxShadow: '0 24px 60px rgba(0,0,0,0.25)', position: 'relative',
            }}
          >
            <button
              aria-label="Dismiss greeting"
              onClick={() => {
                try {
                  const raw = window.localStorage.getItem('openserver_recognition_seen_v1');
                  const seen = raw ? JSON.parse(raw) : [];
                  if (recognitionGreeting.id && !seen.includes(recognitionGreeting.id)) {
                    window.localStorage.setItem('openserver_recognition_seen_v1', JSON.stringify([...seen, recognitionGreeting.id]));
                  }
                } catch (_) { /* ignore */ }
                setRecognitionGreeting(null);
              }}
              style={{ position: 'absolute', top: 12, right: 12, border: 'none', background: '#f1f5f9', borderRadius: 10, width: 32, height: 32, cursor: 'pointer' }}
            >
              <X size={16} />
            </button>
            <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#fef3c7', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
              <Trophy size={32} />
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: 22, color: C.heading }}>Congratulations!</h2>
            <p style={{ margin: '0 0 12px', color: C.muted, fontSize: 14, fontWeight: 600 }}>
              You were recognized{recognitionGreeting.sender ? ` by ${recognitionGreeting.sender}` : ''}
              {recognitionGreeting.badge ? ` — ${recognitionGreeting.badge}` : ''}.
            </p>
            {recognitionGreeting.message && (
              <p style={{ margin: 0, color: C.heading, fontSize: 15, lineHeight: 1.5 }}>"{recognitionGreeting.message}"</p>
            )}
          </div>
        </div>
      )}
      <div style={{ ...S.pageGrid, gridTemplateColumns: isMobile ? '1fr' : '1fr 360px', gap: isMobile ? '16px' : '24px' }}>
        {/* CENTER */}
        <div style={S.centerCol}>
          {activeTopicKey ? (
            <div style={{ ...S.card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <Link
                  href="/home"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '10px', border: `1px solid ${C.border}`, backgroundColor: C.bg, color: C.heading, textDecoration: 'none', fontSize: '13px', fontWeight: 700 }}
                >
                  <ArrowLeft size={15} /> Back to Feed
                </Link>
                <div>
                  <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: C.heading }}>#{rawTopicParam}</h1>
                  <div style={{ fontSize: '12px', color: C.muted, fontWeight: 500 }}>Posts tagged with #{rawTopicParam}</div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div style={S.hero}>
                <div>
                  <div style={S.heroKicker}>Good Morning, {currentUser.name.split(' ')[0]}!</div>
                  <h1 style={S.heroTitle}>Welcome back! Let&apos;s make today productive and impactful.</h1>
                  <div style={S.heroDate}>
                    {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0.9 }}>
                  <Globe size={72} color="#fff" strokeWidth={1.2} />
                </div>
              </div>

              {/* Composer */}
              <div style={S.card}>
                <div style={{ display: 'flex', gap: '14px', alignItems: 'center', marginBottom: '14px' }}>
                  {currentUser.avatar ? (
                    <SafeAvatar
                      src={currentUser.avatar}
                      alt={currentUser.name}
                      style={{ width: '48px', height: '48px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                      fallback={<div style={S.avatarBlue}>{currentUser.initials}</div>}
                    />
                  ) : (
                    <div style={S.avatarBlue}>{currentUser.initials}</div>
                  )}
                  <MentionInput value={newPostText} onChange={(e) => setNewPostText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handlePublishPost(e)}
                    placeholder="Share an update with your team... (type @ to mention)" style={S.composerInput} />
                </div>
                {selectedFeeling && (
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '5px 12px',
                        borderRadius: '999px',
                        backgroundColor: C.primarySoft,
                        border: `1px solid ${C.primary}33`,
                        color: C.primary,
                        fontSize: '12px',
                        fontWeight: 700,
                      }}
                    >
                      <span>{selectedFeeling.emoji}</span>
                      <span style={{ textTransform: 'capitalize' }}>{selectedFeeling.label}</span>
                      <button
                        type="button"
                        aria-label="Remove feeling"
                        onClick={() => setSelectedFeeling(null)}
                        style={{ border: 'none', background: 'transparent', color: C.primary, cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center' }}
                      >
                        <X size={13} />
                      </button>
                    </span>
                  </div>
                )}
                <div style={S.composerActions}>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', position: 'relative' }}>
                    <button type="button" onClick={() => setShowMediaModal(true)} style={S.chip}><Image size={14} style={{ marginRight: '5px' }} />Photo / Video</button>
                    <button
                      type="button"
                      onClick={() => setShowFeelingPicker((v) => !v)}
                      style={{
                        ...S.chip,
                        backgroundColor: selectedFeeling || showFeelingPicker ? C.primarySoft : S.chip.backgroundColor,
                        color: selectedFeeling || showFeelingPicker ? C.primary : S.chip.color,
                        borderColor: selectedFeeling || showFeelingPicker ? C.primary : S.chip.borderColor,
                      }}
                    >
                      <Smile size={14} style={{ marginRight: '5px' }} />Feeling / Activity
                    </button>
                    <button type="button" style={S.chip} onClick={() => setNewPostText((t) => (t && !t.endsWith(' ') ? `${t} @` : `${t || ''}@`))}><UserPlus size={14} style={{ marginRight: '5px' }} />Tag People</button>

                    {showFeelingPicker && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 8px)',
                          left: 0,
                          width: 'min(340px, 86vw)',
                          backgroundColor: '#fff',
                          border: `1px solid ${C.border}`,
                          borderRadius: '14px',
                          boxShadow: '0 16px 36px rgba(15, 23, 42, 0.14)',
                          padding: '12px',
                          zIndex: 120,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px' }}>
                          <div style={{ display: 'flex', gap: '6px' }}>
                            {['feelings', 'activities'].map((tab) => (
                              <button
                                key={tab}
                                type="button"
                                onClick={() => setFeelingTab(tab)}
                                style={{
                                  border: 'none',
                                  borderRadius: '8px',
                                  padding: '5px 10px',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  textTransform: 'capitalize',
                                  backgroundColor: feelingTab === tab ? C.primarySoft : '#f1f5f9',
                                  color: feelingTab === tab ? C.primary : C.muted,
                                }}
                              >
                                {tab}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            aria-label="Close feeling picker"
                            onClick={() => setShowFeelingPicker(false)}
                            style={{ border: 'none', background: 'transparent', color: C.muted, cursor: 'pointer', padding: '4px', display: 'inline-flex' }}
                          >
                            <X size={14} />
                          </button>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
                          {feelingOptions.filter((opt) => opt.group === feelingTab).map((opt) => {
                            const active = selectedFeeling?.label === opt.label;
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() => {
                                  setSelectedFeeling(opt);
                                  setShowFeelingPicker(false);
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  padding: '8px 10px',
                                  borderRadius: '10px',
                                  border: `1px solid ${active ? C.primary : C.borderLight}`,
                                  backgroundColor: active ? C.primarySoft : '#f8fafc',
                                  color: C.heading,
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                <span style={{ fontSize: '15px' }}>{opt.emoji}</span>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{opt.short}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ position: 'relative' }}>
                      <button
                        type="button"
                        onClick={() => setIsVisibilityMenuOpen(!isVisibilityMenuOpen)}
                        style={{
                          padding: '8px 16px', borderRadius: '20px', border: `1px solid ${C.border}`,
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
                          position: 'absolute', bottom: '100%', left: '0', marginBottom: '8px',
                          backgroundColor: '#fff', border: `1px solid ${C.border}`, borderRadius: '12px',
                          boxShadow: '0 10px 25px rgba(0,0,0,0.1)', overflow: 'hidden', minWidth: '180px', zIndex: 100
                        }}>
                          <div onClick={() => { setPostVisibility('1'); setIsVisibilityMenuOpen(false); }} style={{ padding: '12px 16px', cursor: 'pointer', borderBottom: `1px solid ${C.borderLight}`, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: postVisibility === '1' ? 700 : 500, backgroundColor: postVisibility === '1' ? C.primarySoft : '#fff', color: C.heading }}><Globe size={15} /> Public</div>
                          <div onClick={() => { setPostVisibility('3'); setIsVisibilityMenuOpen(false); }} style={{ padding: '12px 16px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: postVisibility === '3' ? 700 : 500, backgroundColor: postVisibility === '3' ? C.primarySoft : '#fff', color: C.heading }}><Users size={15} /> Followers</div>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={publishingPost}
                      onClick={handlePublishPost}
                      style={{ ...S.postBtn, display: 'inline-flex', alignItems: 'center', gap: '6px', opacity: publishingPost ? 0.75 : 1, cursor: publishingPost ? 'wait' : 'pointer' }}
                    >
                      {publishingPost && <Spinner size={14} />}
                      {publishingPost ? 'Posting…' : 'Post'}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Posts — ONLY real database posts now */}
          {loadingInitial && (
            <PageLoader label="Loading feed…" rows={3} variant="cards" />
          )}
          {(() => {
            const activeFollowMap = {
              ...(feedContextRef.current?.followingSet || {}),
              ...followingPeople,
            };
            const visiblePosts = posts.filter((post) => {
              if (!canViewFeedPost(post, currentUser, activeFollowMap)) return false;
              if (activeTopicKey) {
                return extractPostHashtags(post?.content || '').some(([k]) => k === activeTopicKey);
              }
              return true;
            });
            if (!loadingInitial && visiblePosts.length === 0) {
              const searchingTopic = Boolean(activeTopicKey && (hasMore || loadingMore));
              return (
                <div style={{ ...S.card, textAlign: 'center', padding: '40px 20px', color: C.muted }}>
                  <div style={{ fontSize: '36px', marginBottom: '8px' }}>{searchingTopic ? '🔎' : '📰'}</div>
                  <div style={{ fontWeight: 700, color: C.heading }}>
                    {searchingTopic
                      ? `Loading posts for #${rawTopicParam}…`
                      : activeTopicKey
                        ? `No posts found for #${rawTopicParam}`
                        : 'No posts yet'}
                  </div>
                  <div style={{ fontSize: '13px', marginTop: '4px' }}>
                    {searchingTopic
                      ? 'Scanning older posts in the feed…'
                      : activeTopicKey
                        ? 'Try another trending topic or return to all posts.'
                        : 'Be the first to share something!'}
                  </div>
                </div>
              );
            }
            return visiblePosts.map((post) => (
            <article
              key={post.id}
              id={`post-${post.id}`}
              style={S.card}
              onDoubleClick={(e) => {
                if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT' || e.target.tagName === 'A' || e.target.tagName === 'TEXTAREA') return;
                const isOwn = String(post.author || '').toLowerCase() === String(currentUser.name || '').toLowerCase();
                if (post.allowLikes === false && !isOwn) return;
                if (post.userReaction !== 'like') {
                  handlePostReaction(post.id, 'like');
                }
                setLikedAnimationPostId(post.id);
                setTimeout(() => setLikedAnimationPostId(null), 800);
              }}
            >
              <div style={S.postHead}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <SafeAvatar
                    src={post.avatar}
                    alt={post.author}
                    style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover' }}
                    fallback={<div style={S.avatarBlue}>{post.initials || 'CM'}</div>}
                  />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <a
                        href={`/profile?username=${encodeURIComponent(post.author)}`}
                        style={{ fontWeight: 800, fontSize: '14px', color: 'inherit', textDecoration: 'none', cursor: 'pointer' }}
                        onMouseEnter={(e) => e.currentTarget.style.textDecoration = 'underline'}
                        onMouseLeave={(e) => e.currentTarget.style.textDecoration = 'none'}
                      >
                        {post.author}
                      </a>
                      {post.role && <span style={S.roleTag}>{post.role}</span>}
                    </div>
                    <span style={{ fontSize: '11px', color: C.faint, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      {post.time} · {String(post.visibility || '1') === '3' ? <><Users size={11} /> Followers</> : <><Globe size={11} /> Public</>}
                    </span>
                  </div>
                </div>
                {isPostOwner(post, currentUser, { allowAdmin: true }) && (
                  <div style={{ marginLeft: 'auto', flexShrink: 0 }}>
                    <ActionMenu
                      ariaLabel="Post actions"
                      onEdit={() => {
                        const imgIds = Array.isArray(post.imageIds) ? post.imageIds : [];
                        const imgs = Array.isArray(post.images) ? post.images : (post.image ? [post.image] : []);
                        const vidIds = Array.isArray(post.videoIds) ? post.videoIds : [];
                        const vids = Array.isArray(post.videos) ? post.videos : [];
                        setEditingPost({
                          id: post.id,
                          type: post.apiType || 'post--post',
                          text: post.content || '',
                          images: imgIds.map((id, idx) => ({
                            id,
                            url: imgs[idx] || `${getApiUrl()}/post_image.php?file_id=${encodeURIComponent(id)}`,
                          })),
                          videos: vidIds.map((id, idx) => ({
                            id,
                            url: vids[idx] || `${getApiUrl()}/post_image.php?file_id=${encodeURIComponent(id)}`,
                          })),
                        });
                      }}
                      onDelete={() => deletePost(post.id)}
                    />
                  </div>
                )}
              </div>
              {post.tag && post.tag !== 'UPDATE' && post.tag !== 'NEW' && (
                <span style={S.badgePurple}>{post.tag}</span>
              )}
              {(() => {
                const parsed = parsePostFeeling(post.content);
                const postFeeling = post.feeling || parsed.feeling;
                const displayBody =
                  postFeeling && parsed.body === 'Shared a feeling' ? '' : parsed.body;
                return (
                  <>
                    {postFeeling && (
                      <div style={{ marginTop: '4px', marginBottom: displayBody ? '6px' : '10px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '4px 12px',
                            borderRadius: '999px',
                            backgroundColor: C.primarySoft,
                            color: C.primary,
                            fontSize: '12px',
                            fontWeight: 700,
                            textTransform: 'capitalize',
                          }}
                        >
                          <span>{postFeeling.emoji}</span>
                          <span>{postFeeling.label}</span>
                        </span>
                      </div>
                    )}
                    {displayBody ? (
                      <p style={S.postBody}>{renderContentWithTags(displayBody)}</p>
                    ) : null}
                  </>
                );
              })()}
              {((post.images?.length ? post.images : post.image ? [post.image] : []).length > 0 || (post.videos || []).length > 0) && (
                <div style={{ ...S.media, position: 'relative', cursor: 'pointer', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {(post.images?.length ? post.images : post.image ? [post.image] : []).map((img, idx) => (
                    <div key={`img-${idx}`} style={{ position: 'relative', flex: (post.images?.length || 0) + (post.videos?.length || 0) > 1 ? '1 1 45%' : '1 1 100%', minWidth: (post.images?.length || 0) + (post.videos?.length || 0) > 1 ? '220px' : '100%' }}>
                      <img src={img} alt="Media" style={{ ...S.mediaImg, width: '100%', height: (post.images?.length || 0) + (post.videos?.length || 0) > 1 ? '220px' : 'auto', objectFit: (post.images?.length || 0) + (post.videos?.length || 0) > 1 ? 'cover' : 'contain' }} />
                    </div>
                  ))}
                  {(post.videos || []).map((vid, idx) => {
                    const multi = (post.images?.length || 0) + (post.videos?.length || 0) > 1;
                    return (
                      <div
                        key={`vid-${idx}`}
                        style={{
                          position: 'relative',
                          flex: multi ? '1 1 45%' : '1 1 100%',
                          minWidth: multi ? '220px' : '100%',
                          display: 'flex',
                          justifyContent: 'center',
                          background: '#000',
                          borderRadius: 8,
                          overflow: 'hidden',
                        }}
                      >
                        <video
                          key={vid}
                          src={vid}
                          controls
                          playsInline
                          preload="metadata"
                          style={{
                            ...S.mediaImg,
                            width: multi ? '100%' : 'auto',
                            maxWidth: '100%',
                            maxHeight: multi ? '280px' : '70vh',
                            margin: '0 auto',
                            objectFit: 'contain',
                            background: '#000',
                            display: 'block',
                          }}
                        />
                      </div>
                    );
                  })}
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
              <div style={S.actions}>
                {(() => {
                  const isOwn = String(post.author || '').toLowerCase() === String(currentUser.name || '').toLowerCase();
                  const likesOn = post.allowLikes !== false || isOwn;
                  const commentsOn = post.allowComments !== false || isOwn;
                  return (
                    <>
                <div
                  style={
                    post.userReaction === 'like'
                      ? { display: 'inline-flex', alignItems: 'center', borderRadius: '8px', backgroundColor: C.primarySoft, opacity: likesOn ? 1 : 0.45 }
                      : { display: 'inline-flex', alignItems: 'center', borderRadius: '8px', backgroundColor: 'transparent', opacity: likesOn ? 1 : 0.45 }
                  }
                >
                  <button
                    type="button"
                    disabled={!likesOn}
                    onClick={() => likesOn && handlePostReaction(post.id, 'like')}
                    style={{
                      ...S.actionPill,
                      backgroundColor: 'transparent',
                      color: post.userReaction === 'like' ? C.primary : C.muted,
                      fontWeight: post.userReaction === 'like' ? 800 : 500,
                      padding: post.likesCount > 0 ? '8px 4px 8px 12px' : '8px 12px',
                      cursor: likesOn ? 'pointer' : 'not-allowed',
                    }}
                  >
                    <ThumbsUp size={15} fill={post.userReaction === 'like' ? C.primary : 'none'} style={{ marginRight: '6px' }} />
                    {likesOn ? (post.userReaction === 'like' ? 'Liked' : 'Like') : 'Likes off'}
                    {post.likesCount === 0 ? ' (0)' : ''}
                  </button>
                  {post.likesCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setLikesModal({ likers: post.likedBy || [], totalCount: post.likesCount })}
                      title="Click to see who liked this post"
                      style={{
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: post.userReaction === 'like' ? C.primary : C.muted,
                        padding: '8px 12px 8px 2px',
                        fontSize: '13px',
                        fontWeight: post.userReaction === 'like' ? 800 : 600,
                        cursor: 'pointer',
                      }}
                    >
                      ({post.likesCount})
                    </button>
                  )}
                </div>
                <button
                  disabled={!commentsOn}
                  onClick={() => commentsOn && setOpenCommentPostId(openCommentPostId === post.id ? null : post.id)}
                  style={{ ...S.actionPill, opacity: commentsOn ? 1 : 0.45, cursor: commentsOn ? 'pointer' : 'not-allowed' }}
                >
                  <MessageCircle size={15} style={{ marginRight: '6px' }} />
                  {commentsOn ? 'Comment' : 'Comments off'} ({post.commentsCount})
                </button>
                    </>
                  );
                })()}
              </div>
              {openCommentPostId === post.id && (
                <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: `1px solid ${C.borderLight}` }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '12px' }}>
                    {nestComments(post.comments || []).map((c) => renderCommentThread(c, post.id, 0))}
                  </div>
                  {replyTo?.postId === post.id && (
                    <div style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      marginBottom: '8px', padding: '6px 10px', borderRadius: '8px',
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
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <MentionInput value={commentInputs[post.id] || ''}
                      onChange={(e) => setCommentInputs({ ...commentInputs, [post.id]: e.target.value })}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddComment(post.id)}
                      dropdownPlacement="top"
                      placeholder={replyTo?.postId === post.id ? `Reply to ${replyTo.author}...` : 'Write a comment... (@ to mention)'}
                      style={S.textInput} />
                    <button onClick={() => handleAddComment(post.id)} style={S.postBtn}>
                      {replyTo?.postId === post.id ? 'Reply' : 'Send'}
                    </button>
                  </div>
                </div>
              )}
            </article>
          ));
          })()}
          {!loadingInitial && hasMore && (
            <div ref={loadMoreRef} style={{ padding: '24px', textAlign: 'center', color: C.muted, fontSize: '14px' }}>
              {loadingMore ? 'Loading more posts…' : ''}
            </div>
          )}
        </div>

        {/* RIGHT WIDGETS */}
        <div style={S.rightWidgets}>
          <div style={S.widgetCard}>
            <div style={S.widgetHead}>
              <span style={S.widgetTitle}>Trending Topics</span>
            </div>
            {(() => {
              const activeFollowMap = {
                ...(feedContextRef.current?.followingSet || {}),
                ...followingPeople,
              };
              const visibleForTrends = posts.filter((post) =>
                canViewFeedPost(post, currentUser, activeFollowMap)
              );
              const trendingTopics = computeTrendingTopics(visibleForTrends, 6);
              if (trendingTopics.length === 0) {
                return (
                  <div style={{ padding: '10px 0', fontSize: '13px', color: C.muted }}>
                    No trending topics yet. Add a <strong style={{ color: C.heading }}>#hashtag</strong> in a post!
                  </div>
                );
              }
              return trendingTopics.map((t, idx, arr) => {
                const isSelectedTopic = activeTopicKey === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      const slug = t.tag.replace(/^#/, '');
                      router.push(isSelectedTopic ? '/home' : `/home?topic=${encodeURIComponent(slug)}`);
                    }}
                    style={{
                      width: '100%',
                      background: isSelectedTopic ? C.primarySoft : 'transparent',
                      border: 'none',
                      borderBottom: idx < arr.length - 1 ? `1px solid ${C.borderLight}` : 'none',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '12px 8px',
                      fontSize: '14px',
                      fontWeight: isSelectedTopic ? 700 : 600,
                      color: C.heading,
                      cursor: 'pointer',
                      textAlign: 'left',
                      borderRadius: '8px',
                    }}
                  >
                    <span style={{ color: C.primary }}>{t.tag}</span>
                    <span style={{ color: C.muted, fontWeight: 500 }}>
                      {t.count} {t.count === 1 ? 'post' : 'posts'}
                    </span>
                  </button>
                );
              });
            })()}
          </div>

          <div style={S.widgetCard}>
            <div style={S.widgetHead}>
              <span style={S.widgetTitle}>Top Recognized</span>
              <a href="/recognition" style={{ fontSize: '12px', color: C.primary, fontWeight: 700, textDecoration: 'none' }}>View All</a>
            </div>
            {topRecognizedLoading ? (
              <div style={{ padding: '12px 0', fontSize: '13px', color: C.muted }}>Loading…</div>
            ) : topRecognized.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '14px 0', color: C.faint, fontSize: '13px' }}>
                <div style={{ marginBottom: '6px', display: 'flex', justifyContent: 'center' }}><Trophy size={26} color={C.faint} /></div>
                <div style={{ fontWeight: 600 }}>No recognitions yet</div>
                <a href="/recognition" style={{ fontSize: '11px', color: C.primary, fontWeight: 700, textDecoration: 'none', marginTop: '4px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  Give Recognition <ArrowRight size={13} />
                </a>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {topRecognized.map((item, idx) => {
                  const matchedPerson = people.find((p) => {
                    const pName = String(p.name || '').trim().toLowerCase();
                    const pUser = String(p.username || '').trim().toLowerCase();
                    return pName === item.key || pUser === item.key;
                  });
                  const profileHref = `/profile?username=${encodeURIComponent(matchedPerson?.username || item.name)}`;
                  const initials = item.name.slice(0, 2).toUpperCase();
                  return (
                    <a
                      key={item.key}
                      href={profileHref}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '6px 4px',
                        borderRadius: '10px',
                        textDecoration: 'none',
                        color: 'inherit',
                      }}
                    >
                      <div style={{ position: 'relative', flexShrink: 0 }}>
                        <div style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '50%',
                          background: idx === 0 ? 'linear-gradient(135deg, #f59e0b, #d97706)' : G.brand,
                          color: '#fff',
                          fontWeight: 800,
                          fontSize: '13px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}>
                          {initials}
                        </div>
                        <span style={{
                          position: 'absolute',
                          bottom: '-2px',
                          right: '-4px',
                          backgroundColor: '#ffffff',
                          color: idx === 0 ? '#b45309' : C.primary,
                          border: `1px solid ${C.border}`,
                          borderRadius: '999px',
                          fontSize: '9px',
                          fontWeight: 800,
                          padding: '1px 4px',
                          lineHeight: 1.1,
                        }}>
                          #{idx + 1}
                        </span>
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: C.heading, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.name}
                        </div>
                        <div style={{ fontSize: '11px', color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.latestBadge || 'Recognized Member'}
                        </div>
                      </div>
                      <span style={{
                        flexShrink: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        backgroundColor: C.primarySoft,
                        color: C.primary,
                        borderRadius: '999px',
                        padding: '3px 8px',
                        fontSize: '11px',
                        fontWeight: 700,
                      }}>
                        <Trophy size={11} /> {item.awards}
                      </span>
                    </a>
                  );
                })}
              </div>
            )}
          </div>

          <div style={S.widgetCard}>
            <div style={S.widgetHead}>
              <span style={S.widgetTitle}>Upcoming Birthdays</span>
              {!birthdaysLoading && birthdays.length > 0 && (
                <span style={{ fontSize: '12px', color: C.muted, fontWeight: 600 }}>{birthdays.length}</span>
              )}
            </div>
            {birthdaysLoading ? (
              <div style={{ padding: '12px 0', fontSize: '13px', color: C.muted }}>Loading…</div>
            ) : birthdays.length === 0 ? (
              <div style={{ padding: '12px 0', fontSize: '13px', color: C.muted }}>No upcoming birthdays</div>
            ) : (
              <div style={{ maxHeight: '320px', overflowY: birthdays.length > 8 ? 'auto' : undefined }}>
                {birthdays.map((b, idx, arr) => (
                  <div
                    key={b.id || `${b.name}-${b.day}`}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '12px',
                      padding: '10px 0',
                      borderBottom: idx < arr.length - 1 ? `1px solid ${C.borderLight}` : 'none',
                    }}
                  >
                    <div style={{ ...S.avatarBlue, width: '38px', height: '38px', fontSize: '13px' }}>
                      {(b.name || '?').charAt(0).toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: C.heading, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.name}</div>
                      <div style={{ fontSize: '11px', color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.role}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: C.primary, fontWeight: 600, flexShrink: 0 }}>
                      <Cake size={14} /> {b.date}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={S.widgetCard}>
            <div style={S.widgetHead}>
              <span style={S.widgetTitle}>People You May Know</span>
              <a href="/search" style={{ fontSize: '12px', color: C.primary, fontWeight: 700, textDecoration: 'none' }}>View All</a>
            </div>
            {peopleLoading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {[1, 2, 3].map(n => (
                  <div key={n} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '50%', background: 'linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%)', backgroundSize: '200% 100%', animation: 'shimmer 1.4s infinite', flexShrink: 0 }} />
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ height: '12px', borderRadius: '6px', background: 'linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%)', backgroundSize: '200% 100%', animation: 'shimmer 1.4s infinite', width: '70%' }} />
                      <div style={{ height: '10px', borderRadius: '6px', background: 'linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%)', backgroundSize: '200% 100%', animation: 'shimmer 1.4s infinite', width: '45%' }} />
                    </div>
                    <div style={{ width: '58px', height: '26px', borderRadius: '8px', background: 'linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%)', backgroundSize: '200% 100%', animation: 'shimmer 1.4s infinite', flexShrink: 0 }} />
                  </div>
                ))}
              </div>
            ) : people.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '18px 0', color: C.faint, fontSize: '13px' }}>
                <div style={{ marginBottom: '6px', display: 'flex', justifyContent: 'center' }}><Users size={30} color={C.faint} /></div>
                <div style={{ fontWeight: 600 }}>No users in database yet</div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {people.map((p) => (
                  <div key={p.id || p.i} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <a href={`/profile?username=${encodeURIComponent(p.username || p.name)}`} style={{ textDecoration: 'none', flexShrink: 0 }}>
                      <div style={{ width: '38px', height: '38px', borderRadius: '50%', backgroundColor: p.bg, color: p.c, fontWeight: 800, fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>{p.i}</div>
                    </a>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <a href={`/profile?username=${encodeURIComponent(p.username || p.name)}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: C.heading, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name || p.username}</div>
                        <div style={{ fontSize: '11px', color: C.faint, fontWeight: 600 }}>@{p.username || p.i.toLowerCase()}</div>
                      </a>
                    </div>
                    {(() => {
                      const kName = (p.username || p.name).toLowerCase();
                      const kUuid = (p.id || '').toLowerCase();
                      const kUid = p.uid != null ? `uid:${String(p.uid).trim()}` : '';
                      const isFol = Boolean(followingPeople[kName] || (kUuid && followingPeople[kUuid]) || (kUid && followingPeople[kUid]));
                      const isReq = !isFol && Boolean(requestedPeople[kName] || (kUuid && requestedPeople[kUuid]) || (kUid && requestedPeople[kUid]));
                      return (
                        <button
                          onClick={() => handleFollowPerson(p.username || p.name)}
                          style={{
                            flexShrink: 0,
                            border: (isFol || isReq) ? `1.5px solid ${C.borderLight}` : 'none',
                            background: (isFol || isReq) ? '#fff' : G.brand,
                            color: (isFol || isReq) ? C.heading : '#fff',
                            borderRadius: '14px', padding: '5px 12px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap'
                          }}
                        >
                          {isFol ? 'Following' : isReq ? 'Requested' : '+ Follow'}
                        </button>
                      );
                    })()}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={S.widgetCard}>
            <div style={S.widgetHead}>
              <span style={S.widgetTitle}>Upcoming Events</span>
              <a href="/events" style={{ fontSize: '12px', color: C.primary, fontWeight: 700, cursor: 'pointer', textDecoration: 'none' }}>View All</a>
            </div>
            {events.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '18px 0', color: C.faint, fontSize: '13px' }}>
                <div style={{ marginBottom: '6px', display: 'flex', justifyContent: 'center' }}><Calendar size={30} color={C.faint} /></div>
                <div style={{ fontWeight: 600 }}>No upcoming events</div>
                <a href="/events" style={{ fontSize: '11px', color: C.primary, fontWeight: 700, textDecoration: 'none', marginTop: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>Schedule one <ArrowRight size={14} /></a>
              </div>
            ) : (
              events.map((ev) => (
                <a key={ev.id || ev.title} href={ev.id ? `/events?eventId=${encodeURIComponent(ev.id)}` : '/events'} style={{ display: 'flex', gap: '12px', marginBottom: '14px', textDecoration: 'none', color: 'inherit' }}>
                  <div style={S.dateBox}><span style={S.dateM}>{ev.m}</span><span style={S.dateD}>{ev.d}</span></div>
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 800, color: C.heading }}>{ev.title}</div>
                    <div style={{ fontSize: '11px', color: C.muted }}>{ev.meta}</div>
                    <div style={{ fontSize: '11px', color: C.faint, display: 'flex', alignItems: 'center', gap: '4px' }}><MapPin size={11} /> {ev.loc}</div>
                  </div>
                </a>
              ))
            )}
          </div>
        </div>
      </div>

      <button onClick={() => setShowMediaModal(true)} style={{ ...S.fab, bottom: isMobile ? '88px' : '28px', right: isMobile ? '16px' : '28px' }} aria-label="New post"><Plus size={26} /></button>
      <MediaUploadModal
        open={showMediaModal}
        onClose={() => setShowMediaModal(false)}
        initialCaption={newPostText}
        showToast={showToast}
        onShare={async ({ files, caption, onProgress }) => {
          await handlePublishPost(null, { text: caption, files: files || [], onProgress });
        }}
      />
      <PostLikesModal
        open={Boolean(likesModal)}
        onClose={() => setLikesModal(null)}
        likers={likesModal?.likers || []}
        totalCount={likesModal?.totalCount || 0}
      />
      <EditPostModal
        open={Boolean(editingPost)}
        post={editingPost}
        onClose={() => setEditingPost(null)}
        onSaved={handlePostEditSaved}
      />
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete?.kind === 'comment' ? 'Delete Comment?' : 'Delete Post?'}
        message={
          pendingDelete?.kind === 'comment'
            ? 'Are you sure you want to delete this comment?'
            : 'Are you sure you want to delete this post? This action cannot be undone.'
        }
        confirmLabel="Delete"
        busy={deletingBusy}
        onConfirm={handleConfirmDelete}
        onCancel={() => { if (!deletingBusy) setPendingDelete(null); }}
      />
    </AppShell>
  );
}

export default function MainMasterSocialFrontend() {
  return (
    <Suspense fallback={<FullPageLoader label="Loading feed…" />}>
      <MainMasterSocialFrontendContent />
    </Suspense>
  );
}

/* ================= STYLES ================= */
const S = {
  wrap: { minHeight: '100vh', backgroundColor: C.bg, color: C.text, fontFamily: "var(--font-body), 'Inter', system-ui, sans-serif" },
  toast: { position: 'fixed', bottom: '24px', right: '24px', backgroundColor: C.heading, color: '#fff', padding: '14px 24px', borderRadius: '8px', fontWeight: 600, fontSize: '14px', zIndex: 9999, boxShadow: STheme.cardHover },
  pageGrid: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) 320px',
    gap: '20px',
    alignItems: 'start',
    width: '100%',
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '0',
    boxSizing: 'border-box',
    minWidth: 0,
  },
  centerCol: {
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
    minWidth: 0,
    width: '100%',
    boxSizing: 'border-box',
  },
  rightWidgets: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    minWidth: 0,
    width: '100%',
    boxSizing: 'border-box',
  },

  hero: { ...P.hero, borderRadius: '12px', padding: '28px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  heroKicker: { fontSize: '14px', color: 'rgba(255,255,255,0.9)', fontWeight: 600, marginBottom: '8px' },
  heroTitle: { fontSize: '22px', fontWeight: 700, color: '#fff', margin: '0 0 10px', maxWidth: '520px', lineHeight: 1.4 },
  heroDate: { fontSize: '13px', color: 'rgba(255,255,255,0.85)', fontWeight: 500 },

  card: { ...P.card, padding: '20px' },

  avatarBlue: { width: '48px', height: '48px', borderRadius: '50%', background: C.primary, color: '#fff', fontWeight: 700, fontSize: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  composerInput: { flex: 1, backgroundColor: '#fff', border: `1px solid ${C.border}`, borderRadius: '8px', padding: '12px 16px', fontSize: '14px', color: C.text, outline: 'none', boxSizing: 'border-box' },
  photoPanel: { padding: '16px', backgroundColor: C.primarySoft, borderRadius: '8px', border: `1px solid ${C.borderLight}`, marginBottom: '16px' },
  fileUploadBtn: { ...P.btnGhost, padding: '10px 16px', fontSize: '13px' },
  textInput: { flex: 1, backgroundColor: '#fff', border: `1px solid ${C.border}`, borderRadius: '8px', padding: '10px 14px', fontSize: '14px', color: C.text, outline: 'none', boxSizing: 'border-box' },

  composerActions: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', paddingTop: '14px', borderTop: `1px solid ${C.borderLight}` },
  chip: { backgroundColor: 'transparent', border: 'none', borderRadius: '8px', padding: '8px 12px', fontSize: '13px', fontWeight: 500, color: C.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' },
  postBtn: { ...P.btn, padding: '8px 20px', fontSize: '14px' },

  postHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' },
  roleTag: { fontSize: '11px', color: C.primary, backgroundColor: C.primarySoft, padding: '3px 8px', borderRadius: '6px', fontWeight: 600 },
  badgePurple: { display: 'inline-block', background: C.primary, color: '#fff', fontSize: '11px', fontWeight: 700, padding: '3px 10px', borderRadius: '6px', marginBottom: '12px', letterSpacing: '0.3px', textTransform: 'uppercase' },
  postBody: { fontSize: '15px', color: C.text, lineHeight: 1.6, marginBottom: '16px', whiteSpace: 'pre-line' },
  media: { borderRadius: '8px', overflow: 'hidden', marginBottom: '16px', maxHeight: '500px', backgroundColor: C.primarySoft, display: 'flex', justifyContent: 'center', alignItems: 'center' },
  mediaImg: { maxWidth: '100%', maxHeight: '500px', objectFit: 'contain', display: 'block' },

  actions: { display: 'flex', gap: '8px', paddingTop: '14px', borderTop: `1px solid ${C.borderLight}`, flexWrap: 'wrap' },
  actionPill: { backgroundColor: 'transparent', border: 'none', borderRadius: '8px', padding: '8px 12px', fontSize: '13px', fontWeight: 500, color: C.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' },

  widgetCard: { ...P.card, padding: '16px 18px' },
  widgetHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' },
  widgetTitle: { fontSize: '15px', fontWeight: 700, color: C.heading },
  dateBox: { display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '44px', padding: '6px 8px', borderRadius: '8px', backgroundColor: C.primary, color: '#fff' },
  dateM: { fontSize: '10px', fontWeight: 700, textTransform: 'uppercase' },
  dateD: { fontSize: '16px', fontWeight: 700 },

  fab: { position: 'fixed', bottom: '35px', right: '40px', width: '56px', height: '56px', borderRadius: '50%', background: C.primary, color: '#fff', border: 'none', cursor: 'pointer', boxShadow: STheme.cardHover, zIndex: 99, display: 'flex', alignItems: 'center', justifyContent: 'center' },
};