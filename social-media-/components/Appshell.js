'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
    Home, User, Users, UsersRound, FileText, Zap, CalendarDays, BarChart3,
    Target, Award, Settings, MessageSquare, Lightbulb, Shield,
    Search, Bell, Menu, X, LogOut, CalendarClock, Heart, AtSign,
    MessageCircle, AlertTriangle, Cog, CheckCircle2, ArrowRight, UserPlus, Check,
} from 'lucide-react';
import useResponsive from '../lib/useResponsive';
import { C, G, S, P } from '../lib/theme';
import { getApiUrl } from '../lib/config';
import BrandLockup from './BrandLockup';
import { isAdminPortalRole, logoutDrupalSession } from '../lib/authRole';
import { fetchCurrentSessionUser, resetCurrentSessionUserCache, avatarProxyUrl, rewriteMediaUrl } from '../lib/session';
import { respondToFollowRequest, getFollowRequestInfo, toggleFollowBackFromNotification } from '../lib/drupalFollow';
import { resolveNotificationHref } from '../lib/notifications';

const RECENT_SEARCH_KEY = 'openserver_recent_searches';
const MAX_RECENT_SEARCHES = 6;

function loadRecentSearches() {
    if (typeof window === 'undefined') return [];
    try {
        const raw = JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) || '[]');
        return Array.isArray(raw) ? raw.slice(0, MAX_RECENT_SEARCHES) : [];
    } catch {
        return [];
    }
}

function saveRecentSearch(entry) {
    if (typeof window === 'undefined' || !entry) return;
    try {
        const prev = loadRecentSearches();
        const key = `${entry.type}:${entry.href || entry.label}`;
        const next = [
            entry,
            ...prev.filter((r) => `${r.type}:${r.href || r.label}` !== key),
        ].slice(0, MAX_RECENT_SEARCHES);
        localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
    } catch { /* ignore */ }
}

function isMessageNotification(n) {
    const type = String(n?.attributes?.notification_type || n?.type || '').toLowerCase();
    const text = String(n?.attributes?.text || n?.attributes?.field_activity_message || '').toLowerCase();
    return (
        type.includes('message') ||
        text.includes('sent you a message') ||
        text.includes('private message')
    );
}

function mapGroupResult(g) {
    const id = g.id || g.attributes?.drupal_internal__id || g.attributes?.id;
    const label = g.attributes?.label || g.attributes?.title || g.label || 'Community';
    const members = g.attributes?.members_count ?? g.attributes?.member_count ?? g.member_count;
    return {
        id: `g_${id || label}`,
        type: 'group',
        label,
        username: '',
        subtext: members != null ? `${members} members` : 'Community',
        href: id ? `/communities/${id}` : '/communities',
        avatar: null,
    };
}

function mapUserResult(u) {
    const uid = u.attributes?.drupal_internal__uid ?? u.attributes?.drupal_internal_uid ?? u.uid ?? null;
    const username = u.attributes?.name || u.attributes?.username || u.name || '';
    const label = u.attributes?.display_name || u.display_name || username || 'User';
    return {
        id: `u_${username || u.id || uid}`,
        type: 'user',
        label,
        username,
        subtext: 'Member',
        href: username ? `/profile?username=${encodeURIComponent(username)}` : '/profile',
        avatar: uid ? avatarProxyUrl({ uid }) : null,
    };
}

/* =====================================================================
   PERMISSION-BASED NAVIGATION
   Each item shows only if the user's role has this permission
   (the same permissions you grant in Admin Portal → User Roles → Permissions)
===================================================================== */
const NAV_ITEMS = [
    { label: 'Home', href: '/home', icon: Home, match: (p) => p === '/home', permission: null },
    {
        label: 'Users',
        href: '/users',
        icon: Users,
        match: (p) => p.includes('people') || p.includes('users'),
        roles: ['Administrator'],
        permission: null,
    },
    { label: 'Communities', href: '/communities', icon: UsersRound, match: (p) => p.includes('communities') || p.includes('groups'), permission: 'access group overview' },
    { label: 'Message', href: '/messages', icon: FileText, match: (p) => p.includes('messages'), permission: 'create private_message entities' },
    {
    label: 'Activity Log',
    href: '/activity',
    icon: Zap,
    match: (p) => p.includes('activity'),
    roles: ['Administrator'],
    permission: null,
},
    { label: 'Events', href: '/events', icon: CalendarDays, match: (p) => p.includes('event'), permission: 'access content' },
    { label: 'Poll', href: '/polls', icon: BarChart3, match: (p) => p.includes('poll'), permission: 'vote on polls' },
    { label: 'Recognition', href: '/recognition', icon: Award, match: (p) => p.includes('recognition'), permission: 'access content' },
    { label: 'Settings', href: '/settings', icon: Settings, match: (p) => p.includes('settings'), permission: null },
    { label: 'Innovation Ideas', href: '/innovation-ideas', icon: Lightbulb, match: (p) => p.includes('idea'), permission: 'access content' },
    { label: 'Admin Portal', href: '/admin', icon: Shield, match: (p) => p.includes('admin'), roles: ['Administrator'], permission: 'access administration pages' },
];

const BOTTOM_NAV_ITEMS = [
    { label: 'Home', href: '/home', icon: Home, match: (p) => p === '/home', permission: null },
    { label: 'Ideas', href: '/innovation-ideas', icon: Lightbulb, match: (p) => p.includes('idea'), permission: 'access content' },
    { label: 'Events', href: '/events', icon: CalendarDays, match: (p) => p.includes('event'), permission: 'access content' },
    { label: 'Communities', href: '/communities', icon: UsersRound, match: (p) => p.includes('communities') || p.includes('groups'), permission: 'access group overview' },
];

/* Fallback permission sets (used only if Drupal can't be reached) */
const DEFAULT_ROLE_PERMISSIONS = {
    employee: [
        'access content', 'access user profiles', 'search content', 'use text format basic_html',
        'add post entities', 'edit own post entities', 'delete own post entities',
        'view published post entities', 'view own unpublished post entities',
        'access comments', 'post comments', 'edit own comments', 'delete own comments',
        'access group overview', 'view group entities', 'join groups', 'leave groups',
        'flag follow_content', 'unflag follow_content', 'flag follow_user', 'unflag follow_user',
        'create private_message entities', 'view own private_message entities',
        'access social notifications', 'view own notification messages', 'access activity overview',
        'vote on content', 'vote on polls', 'access own votes',
    ],
    moderator: [
        'access content', 'access user profiles', 'search content', 'use text format basic_html',
        'add post entities', 'edit own post entities', 'edit any post entities', 'delete any post entities',
        'view published post entities', 'view unpublished post entities',
        'access comments', 'post comments', 'edit own comments', 'edit any comments', 'delete own comments', 'delete any comments', 'skip comment approval',
        'access group overview', 'view group entities', 'join groups', 'leave groups',
        'flag follow_content', 'unflag follow_content', 'flag follow_user', 'unflag follow_user',
        'flag report_content', 'unflag report_content', 'flag report_comment', 'unflag report_comment',
        'flag report_post', 'unflag report_post',
        'create private_message entities', 'view own private_message entities',
        'access social notifications', 'view own notification messages', 'access activity overview',
        'vote on content', 'vote on polls', 'access own votes',
    ],
};

/* =====================================================================
   NAV ACCESS CHECK — role + permission based
===================================================================== */
const canAccessNav = (item, role, perms, username) => {
    const currentRole = (role || '').trim().toLowerCase();

    // =====================================================
    // ROLE-RESTRICTED ITEMS
    // Users, Activity Log and Admin Portal
    // must ONLY be visible to Administrator
    // =====================================================
    if (item.roles) {
        return item.roles.some(
            (allowedRole) =>
                currentRole === allowedRole.trim().toLowerCase()
        );
    }

    // =====================================================
    // OPEN ITEMS
    // Home / Profile / Settings
    // =====================================================
    if (!item.permission) {
        return true;
    }

    // =====================================================
    // Permissions still loading
    // =====================================================
    if (perms === null) {
        return true;
    }

    // =====================================================
    // Permission based navigation
    // =====================================================
    if (Array.isArray(perms) && perms.includes('*')) {
        return true;
    }
    return perms.includes(item.permission);
};

const getInitials = (name) => {
    const n = (name || '').trim();
    if (!n) return '?';
    const parts = n.split(/\s+/);
    return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : n.slice(0, 2)).toUpperCase();
};

function NavLink({ item, active, theme, badge }) {
    if (!item?.href || !item?.icon) return null;
    const [hover, setHover] = useState(false);
    const Icon = item.icon;
    return (
        <Link
            href={item.href}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            style={{
                display: 'flex', alignItems: 'center', gap: '12px',
                padding: '10px 14px', borderRadius: '8px', textDecoration: 'none',
                fontSize: '14px', fontWeight: active ? 600 : 500,
                color: active ? '#ffffff' : theme.navText,
                background: active ? C.primary : hover ? C.primarySoft : 'transparent',
                transition: 'background .2s',
            }}
        >
            <Icon size={18} strokeWidth={2} />
            <span style={{ flex: 1 }}>{item.label}</span>
            {badge > 0 && (
                <span style={{
                    backgroundColor: active ? 'rgba(255,255,255,0.25)' : C.primary,
                    color: '#fff', fontSize: '11px', fontWeight: 700,
                    borderRadius: '999px', padding: '2px 7px', minWidth: '20px', textAlign: 'center',
                }}>
                    {badge > 99 ? '99+' : badge}
                </span>
            )}
        </Link>
    );
}

export default function AppShell({ children }) {
    const pathname = usePathname() || '/';   /* ✅ now updates on every navigation */
    const router = useRouter();
    const handleLogout = async () => {
        try {
            await logoutDrupalSession();
        } catch (error) {
            console.error('Logout error:', error);
        }
        resetCurrentSessionUserCache();
        router.replace('/login');
    };
    const { isMobile, isTablet, isDesktop } = useResponsive();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [user, setUser] = useState({ name: '', role: 'Employee', avatar: null });
    const [isCheckingAuth, setIsCheckingAuth] = useState(true);
    const [queryUsername, setQueryUsername] = useState(null);
    const [nowLabel, setNowLabel] = useState('');

    /* ✅ NEW — the logged-in user's real Drupal permissions (null = loading) */
    const [userPermissions, setUserPermissions] = useState(null);

    useEffect(() => {
        const formatNow = () => {
            const d = new Date();
            const parts = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Asia/Kolkata',
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
            }).formatToParts(d);
            const get = (type) => parts.find((p) => p.type === type)?.value || '';
            const day = get('day');
            const month = get('month');
            const time = `${get('hour')}:${get('minute')} ${get('dayPeriod')}`.trim();
            if (isMobile) return `${day} ${month} · ${time}`;
            return `${get('weekday')}, ${day} ${month} ${get('year')} · ${time}`;
        };
        setNowLabel(formatNow());
        const id = setInterval(() => setNowLabel(formatNow()), 1000);
        return () => clearInterval(id);
    }, [isMobile]);

    useEffect(() => {
        setSidebarOpen(false);
    }, [pathname]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            setQueryUsername(params.get('username'));
        }
    }, [pathname]);

    useEffect(() => {
        const bootstrapUser = async () => {
            try {
                const me = await fetchCurrentSessionUser({ force: true });
                if (!me?.authenticated || !me.name) {
                    setIsCheckingAuth(false);
                    router.push('/login');
                    return;
                }
                const avatar = me.uid
                    ? avatarProxyUrl({ uid: me.uid, v: Date.now() })
                    : rewriteMediaUrl(me.avatar || null);
                setUser({ name: me.name, role: me.role || 'Employee', avatar, uuid: me.uuid || null, uid: me.uid || null });
                setIsCheckingAuth(false);
            } catch (e) {
                setIsCheckingAuth(false);
                router.push('/login');
            }
        };
        bootstrapUser();
    }, [pathname]);

    useEffect(() => {
        const onSessionUpdated = async () => {
            try {
                const me = await fetchCurrentSessionUser({ force: true });
                if (!me?.authenticated || !me.name) return;
                const avatar = me.uid
                    ? avatarProxyUrl({ uid: me.uid, v: Date.now() })
                    : rewriteMediaUrl(me.avatar || null);
                setUser({ name: me.name, role: me.role || 'Employee', avatar, uuid: me.uuid || null, uid: me.uid || null });
            } catch (_) { /* keep current user */ }
        };
        if (typeof window === 'undefined') return undefined;
        window.addEventListener('openserver:session-updated', onSessionUpdated);
        return () => window.removeEventListener('openserver:session-updated', onSessionUpdated);
    }, []);

    /* ✅ NEW — load the user's permissions from Drupal (roles_proxy.php) */
    useEffect(() => {
        const loadPermissions = async () => {
            const r = (user.role || '').toLowerCase();
            if (isAdminPortalRole(user.role, user.name)) {
                setUserPermissions(['*']);
                return;
            }
            try {
                const me = await fetchCurrentSessionUser();
                const storedRoles = (me?.roles || []).map((x) => (x || '').toLowerCase());
                const res = await fetch(`${getApiUrl()}/roles_proxy.php`, { credentials: 'include' });
                const json = res.ok ? await res.json() : { data: [] };
                const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                const ur = norm(user.role);
                const displayToDrupal = {
                    administrator: ['administrator', 'sitemanager'],
                    moderator: ['contentmanager'],
                    employee: ['authenticated', 'verified'],
                };
                const mappedIds = displayToDrupal[r] || [];

                const myRoles = (json.data || []).filter(role => {
                    const rid = (role.attributes?.drupal_internal__id || '').toLowerCase();
                    const ridNorm = norm(role.attributes?.drupal_internal__id);
                    const label = norm(role.attributes?.label);
                    if (storedRoles.includes(rid)) return true;
                    if (mappedIds.includes(rid)) return true;
                    if (!ur) return false;
                    return ridNorm === ur || label === ur;
                });

                if (myRoles.length > 0) {
                    const drupalPerms = [...new Set(myRoles.flatMap(role => role.attributes?.permissions || []))];
                    const fallback = DEFAULT_ROLE_PERMISSIONS[r] || DEFAULT_ROLE_PERMISSIONS.employee;
                    setUserPermissions([...new Set([...drupalPerms, ...fallback])]);
                } else {
                    // Drupal didn't return roles → use built-in fallback for the role name
                    setUserPermissions(DEFAULT_ROLE_PERMISSIONS[r] || DEFAULT_ROLE_PERMISSIONS.employee);
                }
            } catch (e) {
                setUserPermissions(DEFAULT_ROLE_PERMISSIONS[r] || DEFAULT_ROLE_PERMISSIONS.employee);
            }
        };
        if (user.name) loadPermissions();
    }, [user.name, user.role]);

    const [notifs, setNotifs] = useState([]);
    const [showNotifs, setShowNotifs] = useState(false);
    const [notifFilter, setNotifFilter] = useState('all');
    const [unreadCount, setUnreadCount] = useState(0);
    const [busyFollowNotifId, setBusyFollowNotifId] = useState(null);
    const messageUnreadCount = notifs.filter((n) => n.attributes?.unread && isMessageNotification(n)).length;
    const markingSeenRef = useRef(false);

    const [searchQuery, setSearchQuery] = useState('');
    const [searchPeople, setSearchPeople] = useState([]);
    const [searchGroups, setSearchGroups] = useState([]);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [searchLoading, setSearchLoading] = useState(false);
    const [searchHighlight, setSearchHighlight] = useState(-1);
    const [recentSearches, setRecentSearches] = useState([]);
    const [showUserMenu, setShowUserMenu] = useState(false);
    const [avatarBroken, setAvatarBroken] = useState(false);

    const searchContainerRef = useRef(null);
    const userMenuRef = useRef(null);
    const notifContainerRef = useRef(null);
    const searchInputRef = useRef(null);
    const allGroupsRef = useRef([]);
    const [suggestedPeople, setSuggestedPeople] = useState([]);
    const [suggestedGroups, setSuggestedGroups] = useState([]);

    useEffect(() => {
        setShowUserMenu(false);
        setShowNotifs(false);
        setIsSearchOpen(false);
        setSearchHighlight(-1);
        if (pathname === '/search' && typeof window !== 'undefined') {
            const q = new URLSearchParams(window.location.search).get('q') || '';
            setSearchQuery(q);
        }
    }, [pathname]);

    useEffect(() => {
        setAvatarBroken(false);
    }, [user.avatar]);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (searchContainerRef.current && !searchContainerRef.current.contains(event.target)) {
                setIsSearchOpen(false);
                setSearchHighlight(-1);
            }
            if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
                setShowUserMenu(false);
            }
            if (notifContainerRef.current && !notifContainerRef.current.contains(event.target)) {
                setShowNotifs(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside, { passive: true });
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, []);

    useEffect(() => {
        const onEsc = (e) => {
            if (e.key !== 'Escape') return;
            if (isSearchOpen) {
                setIsSearchOpen(false);
                setSearchHighlight(-1);
                searchInputRef.current?.blur();
                return;
            }
            if (showUserMenu) setShowUserMenu(false);
            if (showNotifs) setShowNotifs(false);
            setSidebarOpen(false);
        };
        document.addEventListener('keydown', onEsc);
        return () => document.removeEventListener('keydown', onEsc);
    }, [isSearchOpen, showUserMenu, showNotifs]);

    useEffect(() => {
        if (!showNotifs || typeof document === 'undefined') return undefined;
        const prevBodyOverflow = document.body.style.overflow;
        const prevHtmlOverflow = document.documentElement.style.overflow;
        const prevPosition = document.body.style.position;
        const prevTop = document.body.style.top;
        const prevLeft = document.body.style.left;
        const prevRight = document.body.style.right;
        const prevWidth = document.body.style.width;
        const scrollY = window.scrollY || window.pageYOffset || 0;

        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        if (isMobile) {
            document.body.style.position = 'fixed';
            document.body.style.top = `-${scrollY}px`;
            document.body.style.left = '0';
            document.body.style.right = '0';
            document.body.style.width = '100%';
        }
        return () => {
            document.documentElement.style.overflow = prevHtmlOverflow;
            document.body.style.overflow = prevBodyOverflow;
            document.body.style.position = prevPosition;
            document.body.style.top = prevTop;
            document.body.style.left = prevLeft;
            document.body.style.right = prevRight;
            document.body.style.width = prevWidth;
            if (isMobile && scrollY) {
                window.scrollTo(0, scrollY);
            }
        };
    }, [showNotifs, isMobile]);

    useEffect(() => {
        if (!isSearchOpen) return;
        setRecentSearches(loadRecentSearches());
        (async () => {
            try {
                const [me, usersRes, groupsRes] = await Promise.all([
                    fetchCurrentSessionUser(),
                    fetch(`${getApiUrl()}/users_proxy.php?limit=8`, { credentials: 'include', headers: { Accept: 'application/json' } }),
                    fetch(`${getApiUrl()}/groups_proxy.php`, { credentials: 'include', headers: { Accept: 'application/json' } }),
                ]);

                if (usersRes.ok) {
                    const usersJson = await usersRes.json();
                    const meName = (me.name || '').toLowerCase();
                    setSuggestedPeople(
                        (usersJson.data || [])
                            .map(mapUserResult)
                            .filter((u) => u.username && u.username.toLowerCase() !== meName && u.label.toLowerCase() !== meName)
                            .slice(0, 5)
                    );
                } else {
                    setSuggestedPeople([]);
                }

                if (groupsRes.ok) {
                    const groupsJson = await groupsRes.json();
                    const groups = (groupsJson.data || []).map(mapGroupResult);
                    allGroupsRef.current = groups;
                    setSuggestedGroups(groups.slice(0, 5));
                } else {
                    allGroupsRef.current = [];
                    setSuggestedGroups([]);
                }
            } catch (e) {
                setSuggestedPeople([]);
                setSuggestedGroups([]);
            }
        })();
    }, [isSearchOpen]);

    useEffect(() => {
        const q = searchQuery.trim();
        if (!q) {
            setSearchPeople([]);
            setSearchGroups([]);
            setSearchLoading(false);
            setSearchHighlight(-1);
            return undefined;
        }

        const controller = new AbortController();
        setSearchLoading(true);
        const timer = setTimeout(async () => {
            try {
                const res = await fetch(
                    `${getApiUrl()}/users_proxy.php?q=${encodeURIComponent(q)}&limit=8`,
                    { credentials: 'include', headers: { Accept: 'application/json' }, signal: controller.signal }
                );
                const json = res.ok ? await res.json() : { data: [] };
                const people = (json.data || []).map(mapUserResult);
                const ql = q.toLowerCase();
                const groups = (allGroupsRef.current.length
                    ? allGroupsRef.current
                    : suggestedGroups
                ).filter((g) => (g.label || '').toLowerCase().includes(ql)).slice(0, 6);
                if (!controller.signal.aborted) {
                    setSearchPeople(people);
                    setSearchGroups(groups);
                    setSearchHighlight(-1);
                }
            } catch (e) {
                if (e?.name === 'AbortError') return;
                setSearchPeople([]);
                setSearchGroups([]);
            } finally {
                if (!controller.signal.aborted) setSearchLoading(false);
            }
        }, 250);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [searchQuery, suggestedGroups]);

    const applyNotifInbox = (json) => {
        const items = Array.isArray(json?.data) ? json.data : [];
        items.sort((a, b) => {
            const dateA = new Date(a.attributes?.created || 0);
            const dateB = new Date(b.attributes?.created || 0);
            return dateB - dateA;
        });
        setNotifs(items);
        setUnreadCount(
            typeof json?.unread_count === 'number'
                ? json.unread_count
                : items.filter((n) => n.attributes?.unread).length
        );
    };

    const fetchNotifs = async ({ force = false } = {}) => {
        if (!user.name) return;
        if (!force && markingSeenRef.current) return;
        try {
            const response = await fetch(`${getApiUrl()}/notification_proxy.php`, {
                cache: 'no-store',
                credentials: 'include',
                headers: { Accept: 'application/json' },
            });
            if (!force && markingSeenRef.current) return;
            if (!response.ok) {
                setNotifs([]);
                setUnreadCount(0);
                return;
            }
            const json = await response.json();
            if (!force && markingSeenRef.current) return;
            applyNotifInbox(json);
        } catch (e) {
            if (!force && markingSeenRef.current) return;
            setNotifs([]);
            setUnreadCount(0);
        }
    };

    useEffect(() => {
        fetchNotifs();
        const interval = setInterval(() => fetchNotifs(), 15000);
        const onRefresh = () => fetchNotifs({ force: true });
        const onMessageSeen = () => {
            setNotifs((prev) => prev.map((n) => {
                if (!isMessageNotification(n)) return n;
                return {
                    ...n,
                    attributes: { ...n.attributes, unread: false, status: 2 },
                };
            }));
            setUnreadCount((prev) => {
                // Recompute from next fetch; optimistic: leave non-message unread.
                return prev;
            });
            fetchNotifs({ force: true });
        };
        if (typeof window !== 'undefined') {
            window.addEventListener('btl:notifs-refresh', onRefresh);
            window.addEventListener('btl:message-notifs-seen', onMessageSeen);
        }
        return () => {
            clearInterval(interval);
            if (typeof window !== 'undefined') {
                window.removeEventListener('btl:notifs-refresh', onRefresh);
                window.removeEventListener('btl:message-notifs-seen', onMessageSeen);
            }
        };
    }, [user.name]);

    const markNotificationsSeen = async () => {
        markingSeenRef.current = true;
        setUnreadCount(0);
        setNotifs((prev) => prev.map((n) => ({
            ...n,
            attributes: { ...n.attributes, unread: false, status: 2 },
        })));
        try {
            const response = await fetch(`${getApiUrl()}/notification_proxy.php`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify({ action: 'mark_seen' }),
            });
            if (!response.ok) {
                markingSeenRef.current = false;
                await fetchNotifs({ force: true });
                return false;
            }
            markingSeenRef.current = false;
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('btl:notifs-refresh'));
            }
            return true;
        } catch (e) {
            markingSeenRef.current = false;
            await fetchNotifs({ force: true });
            return false;
        }
    };

    const markSingleNotificationRead = async (notifId) => {
        if (!notifId) return;
        const target = notifs.find((item) => item.id === notifId);
        if (target && !target.attributes?.unread) return;
        setNotifs((prev) => prev.map((item) => (
            item.id === notifId
                ? { ...item, attributes: { ...item.attributes, unread: false, status: 2 } }
                : item
        )));
        setUnreadCount((prev) => Math.max(0, prev - 1));
        try {
            const response = await fetch(`${getApiUrl()}/notification_proxy.php`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify({ action: 'mark_seen', notification_id: notifId }),
            });
            const json = await response.json().catch(() => null);
            if (response.ok && typeof json?.unread_count === 'number') {
                setUnreadCount(json.unread_count);
            }
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('btl:notifs-refresh'));
            }
        } catch (_) { /* ignore */ }
    };
    const clearAllNotifications = async () => {
    if (notifs.length === 0) return;

    try {
        const response = await fetch(
            `${getApiUrl()}/notification_proxy.php`,
            {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify({
                    action: 'clear_all',
                }),
            }
        );

        const result = await response.json().catch(() => null);

        console.log('CLEAR ALL STATUS:', response.status);
        console.log('CLEAR ALL RESPONSE:', result);

        if (!response.ok) {
            throw new Error(
                result?.errors?.[0]?.detail ||
                'Unable to clear notifications'
            );
        }

        // Clear immediately from screen
        setNotifs([]);
        setUnreadCount(0);

    } catch (error) {
        console.error(
            'CLEAR ALL ERROR:',
            error
        );
    }
};

    const getNotifIcon = (typeOrText) => {
        const hay = (typeOrText || '').toLowerCase();
        if (hay.includes('follow')) return { Icon: UserPlus, bg: '#eef2ff', color: '#4f46e5' };
        if (hay.includes('event') || hay.includes('enroll')) return { Icon: CalendarClock, bg: '#eff6ff', color: '#6366f1' };
        if (hay.includes('poll')) return { Icon: BarChart3, bg: '#ecfeff', color: '#0891b2' };
        if (hay.includes('group') || hay.includes('join') || hay.includes('community')) return { Icon: UsersRound, bg: '#f0fdf4', color: '#22c55e' };
        if (hay.includes('private message') || hay.includes('message')) return { Icon: MessageSquare, bg: '#f5f3ff', color: '#8b5cf6' };
        if (hay.includes('report')) return { Icon: AlertTriangle, bg: '#fffbeb', color: '#f59e0b' };
        if (hay.includes('comment') || hay.includes('replied')) return { Icon: MessageCircle, bg: '#ecfeff', color: '#06b6d4' };
        if (hay.includes('like')) return { Icon: Heart, bg: '#fff1f2', color: '#f43f5e' };
        if (hay.includes('mention')) return { Icon: AtSign, bg: '#fdf2f8', color: '#ec4899' };
        if (hay.includes('background')) return { Icon: Cog, bg: '#faf8ff', color: C.muted };
        return { Icon: Bell, bg: '#f0ebff', color: '#5b5394' };
    };

    const handleFollowRequestAction = async (e, n, accept) => {
        e.stopPropagation();
        if (busyFollowNotifId === n.id) return;
        const { meta } = getFollowRequestInfo(n);
        if (!meta) return;
        setBusyFollowNotifId(n.id);
        const actorName = meta.follower_name || 'User';
        const res = await respondToFollowRequest({
            requestId: meta.request_id,
            followerUid: meta.follower_uid,
            followerUuid: meta.follower_uuid,
            followerName: actorName,
            accept,
        });
        setBusyFollowNotifId(null);
        if (res.ok) {
            const reverseStatus = res.data?.reverse_status || 'none';
            setNotifs((prev) => prev.map((item) => {
                if (item.id !== n.id) return item;
                return {
                    ...item,
                    attributes: {
                        ...item.attributes,
                        unread: false,
                        resolved: accept ? 'accepted' : 'declined',
                        meta: {
                            ...(item.attributes?.meta || {}),
                            status: accept ? 'accepted' : 'declined',
                            ...(accept ? { reverse_status: reverseStatus } : {}),
                        },
                        text: accept
                            ? `You accepted ${actorName}'s follow request`
                            : `You declined ${actorName}'s follow request`,
                    },
                };
            }));
        }
    };

    const handleFollowBackAction = async (e, n) => {
        e.stopPropagation();
        if (busyFollowNotifId === n.id) return;
        const { meta, reverseStatus } = getFollowRequestInfo(n);
        if (!meta) return;
        setBusyFollowNotifId(n.id);
        const res = await toggleFollowBackFromNotification(meta, reverseStatus);
        setBusyFollowNotifId(null);
        if (res.ok) {
            setNotifs((prev) => prev.map((item) => {
                if (item.id !== n.id) return item;
                return {
                    ...item,
                    attributes: {
                        ...item.attributes,
                        meta: {
                            ...(item.attributes?.meta || {}),
                            reverse_status: res.reverseStatus,
                        },
                    },
                };
            }));
        }
    };

    const handleNotifClick = async (n) => {
        setShowNotifs(false);
        await markSingleNotificationRead(n.id);
        const { meta } = getFollowRequestInfo(n);
        router.push(resolveNotificationHref(n, meta));
    };

  const handleClearAllNotifications = async () => {

    console.log('🔥 CLEAR ALL BUTTON CLICKED');

    try {

        const response = await fetch(
            `${getApiUrl()}/notification_proxy.php`,
            {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify({
                    action: 'clear_all'
                })
            }
        );

        console.log(
            '🔥 CLEAR ALL STATUS:',
            response.status
        );

        const result =
            await response.json().catch(() => null);

        console.log(
            '🔥 CLEAR ALL RESPONSE:',
            result
        );

        if (!response.ok || !result?.ok) {
            throw new Error(
                result?.error ||
                'Clear all failed'
            );
        }

        setNotifs([]);
        setUnreadCount(0);

        console.log(
            '✅ ALL NOTIFICATIONS CLEARED'
        );

    } catch (error) {

        console.error(
            '❌ CLEAR ALL ERROR:',
            error
        );
    }
};

    const toggleNotifs = async () => {
        const next = !showNotifs;
        setShowNotifs(next);
        if (next) {
            fetchNotifs({ force: true });
        }
    };

    const theme = { appBg: C.bg, cardBg: '#ffffff', border: C.border, text: C.heading, navText: C.text, subtext: C.muted, hover: C.primarySoft, inputBg: '#ffffff' };

    const activeItem = NAV_ITEMS.find((item) => {
        if (item.label === 'Users') {
            if (pathname.includes('people') || pathname.includes('users')) return true;
            if (pathname === '/profile' && queryUsername && queryUsername.toLowerCase() !== user.name.toLowerCase()) {
                return true;
            }
            return false;
        }
        return item.match(pathname);
    }) || NAV_ITEMS[0];

    const initials = getInitials(user.name);

    const flatSearchItems = searchQuery.trim()
        ? [
            { id: '__see_all__', type: 'see_all', label: searchQuery.trim(), href: `/search?q=${encodeURIComponent(searchQuery.trim())}` },
            ...searchPeople,
            ...searchGroups,
        ]
        : [
            ...recentSearches,
            ...suggestedPeople.map((u) => ({ ...u, id: u.id || `sug_${u.username || u.label}` })),
            ...suggestedGroups,
        ];

    const openSearchItem = (item) => {
        if (!item) return;
        setIsSearchOpen(false);
        setSearchHighlight(-1);
        if (item.type === 'see_all') {
            router.push(item.href);
            return;
        }
        saveRecentSearch({
            type: item.type,
            label: item.label,
            username: item.username,
            href: item.href,
            subtext: item.subtext,
            avatar: item.avatar || null,
        });
        setRecentSearches(loadRecentSearches());
        if (item.href) router.push(item.href);
    };

    const goSeeAllResults = () => {
        const q = searchQuery.trim();
        if (!q) return;
        setIsSearchOpen(false);
        router.push(`/search?q=${encodeURIComponent(q)}`);
    };

    const handleSearchKeyDown = (e) => {
        if (!isSearchOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            setIsSearchOpen(true);
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSearchHighlight((i) => Math.min(i + 1, Math.max(flatSearchItems.length - 1, 0)));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSearchHighlight((i) => Math.max(i - 1, -1));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (searchHighlight >= 0 && flatSearchItems[searchHighlight]) {
                openSearchItem(flatSearchItems[searchHighlight]);
            } else if (searchQuery.trim()) {
                goSeeAllResults();
            }
        }
    };

    const rowStyle = (active) => ({
        padding: '10px 12px',
        borderRadius: '10px',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        cursor: 'pointer',
        backgroundColor: active ? theme.hover : 'transparent',
        marginBottom: '2px',
    });

    const renderSearchAvatar = (item) => (
        <div style={{ width: '36px', height: '36px', borderRadius: item.type === 'group' ? '10px' : '50%', overflow: 'hidden', flexShrink: 0, background: item.type === 'group' ? 'linear-gradient(135deg,#10b981,#0ea5e9)' : G.brand, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 700 }}>
            {item.avatar ? (
                <img src={item.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            ) : item.type === 'group' ? (
                <UsersRound size={16} />
            ) : (
                (item.label || '?').charAt(0).toUpperCase()
            )}
        </div>
    );

    if (isCheckingAuth) {
        return <div style={{ minHeight: '100vh', backgroundColor: theme.appBg }} />;
    }

    return (
        <div style={{ minHeight: '100vh', boxSizing: 'border-box', backgroundColor: theme.appBg, fontFamily: "var(--font-body), 'Inter', system-ui, sans-serif" }}>

            {/* ============ SIDEBAR CONTENT (shared by desktop + mobile drawer) ============ */}
            {(() => {
                const sidebarContent = (
                    <>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 10px', marginBottom: '16px' }}>
                            <BrandLockup showWordmark={false} />
                            {!isDesktop && (
                                <button onClick={() => setSidebarOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: theme.subtext, padding: 4 }} aria-label="Close menu">
                                    <X size={18} />
                                </button>
                            )}
                        </div>
                        <nav style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {NAV_ITEMS.filter(item => canAccessNav(item, user.role, userPermissions, user.name)).map((item) => (
                                <NavLink
                                    key={item.label}
                                    item={item}
                                    active={activeItem === item}
                                    theme={theme}
                                    badge={item.label === 'Message' ? messageUnreadCount : 0}
                                />
                            ))}
                        </nav>
                        <div style={{
                            marginTop: '16px', padding: '16px', borderRadius: '12px',
                            background: G.hero, color: '#fff', textAlign: 'center',
                        }}>
                            <div style={{ fontSize: '14px', fontWeight: 700, marginBottom: '4px', lineHeight: 1.4 }}>
                                Connect &amp; Collaborate
                            </div>
                            <div style={{ fontSize: '12px', opacity: 0.85, marginBottom: '12px' }}>
                                Stay connected with your Brihaspathi team
                            </div>
                            <button
                                type="button"
                                onClick={() => router.push('/users')}
                                style={{
                                    width: '100%', padding: '8px 16px', borderRadius: '8px',
                                    border: '1px solid rgba(255,255,255,0.6)', background: 'rgba(255,255,255,0.15)',
                                    color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer',
                                }}
                            >
                                Follow Colleagues
                            </button>
                        </div>
                        <div style={{ marginTop: '12px', display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap', fontSize: '11px' }}>
                            {['Privacy', 'Terms', 'Help'].map((label) => (
                                <a key={label} href="#" style={{ color: C.muted, textDecoration: 'none' }}>{label}</a>
                            ))}
                        </div>
                        <div style={{ borderTop: `1px solid ${theme.border}`, marginTop: '12px', paddingTop: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <button
                                type="button"
                                onClick={() => { setSidebarOpen(false); router.push('/profile'); }}
                                aria-label="Open profile"
                                style={{
                                    flex: 1,
                                    minWidth: 0,
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '10px',
                                    padding: '6px',
                                    borderRadius: '10px',
                                    border: 'none',
                                    background: 'transparent',
                                    cursor: 'pointer',
                                    textAlign: 'left',
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = theme.hover; }}
                                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                            >
                                {user.avatar && !avatarBroken ? (
                                    <img
                                      src={user.avatar}
                                      alt={user.name}
                                      style={{ width: '38px', height: '38px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                                      onError={() => setAvatarBroken(true)}
                                    />
                                ) : (
                                    <div style={{ width: '38px', height: '38px', borderRadius: '50%', background: 'linear-gradient(135deg,#06b6d4,#6d28d9)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 800, flexShrink: 0 }}>{initials}</div>
                                )}
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: '13px', fontWeight: 800, color: theme.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</div>
                                    <div style={{ fontSize: '11px', color: theme.subtext }}>{user.role}</div>
                                </div>
                            </button>
                            <button
                                type="button"
                                onClick={() => { setSidebarOpen(false); handleLogout(); }}
                                title="Logout"
                                aria-label="Logout"
                                style={{
                                    width: '34px',
                                    height: '34px',
                                    borderRadius: '8px',
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#ef4444',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    flexShrink: 0,
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#fee2e2'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                            >
                                <LogOut size={16} />
                            </button>
                        </div>
                    </>
                );

                const headerContent = (
                    <>
                        {isMobile && !isSearchOpen ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setIsSearchOpen(true);
                                    setShowUserMenu(false);
                                    setShowNotifs(false);
                                    setTimeout(() => searchInputRef.current?.focus(), 50);
                                }}
                                aria-label="Search"
                                style={{
                                    marginLeft: 'auto',
                                    width: '36px',
                                    height: '36px',
                                    borderRadius: '8px',
                                    border: `1px solid ${theme.border}`,
                                    backgroundColor: theme.inputBg,
                                    color: theme.text,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    flexShrink: 0,
                                }}
                            >
                                <Search size={17} />
                            </button>
                        ) : (
                        <div
                            ref={searchContainerRef}
                            style={{
                                position: isMobile && isSearchOpen ? 'fixed' : 'relative',
                                inset: isMobile && isSearchOpen ? 0 : undefined,
                                flex: 1,
                                minWidth: 0,
                                maxWidth: isMobile ? '100%' : '560px',
                                zIndex: isMobile && isSearchOpen ? 400 : undefined,
                                background: isMobile && isSearchOpen ? '#fff' : undefined,
                                padding: isMobile && isSearchOpen ? '12px' : undefined,
                            }}
                        >
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    if (searchHighlight >= 0 && flatSearchItems[searchHighlight]) {
                                        openSearchItem(flatSearchItems[searchHighlight]);
                                    } else {
                                        goSeeAllResults();
                                    }
                                }}
                                style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', backgroundColor: theme.inputBg, border: `1px solid ${theme.border}`, borderRadius: '10px', padding: '10px 14px' }}
                            >
                                {isMobile && isSearchOpen && (
                                    <button type="button" onClick={() => { setIsSearchOpen(false); setSearchHighlight(-1); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: theme.subtext, padding: 0, display: 'flex' }} aria-label="Close search">
                                        <X size={18} />
                                    </button>
                                )}
                                <Search size={16} color={theme.subtext} />
                                <input
                                    ref={searchInputRef}
                                    type="text"
                                    placeholder="Search people and communities…"
                                    value={searchQuery}
                                    onChange={(e) => { setSearchQuery(e.target.value); setIsSearchOpen(true); setShowUserMenu(false); setShowNotifs(false); }}
                                    onFocus={() => { setIsSearchOpen(true); setShowUserMenu(false); setShowNotifs(false); }}
                                    onKeyDown={handleSearchKeyDown}
                                    autoComplete="off"
                                    style={{ border: 'none', outline: 'none', backgroundColor: 'transparent', width: '100%', fontSize: '13px', color: theme.text }}
                                />
                                {searchQuery && (
                                    <button type="button" onClick={() => { setSearchQuery(''); setSearchHighlight(-1); searchInputRef.current?.focus(); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: theme.subtext, padding: 0, display: 'flex' }} aria-label="Clear search">
                                        <X size={14} />
                                    </button>
                                )}
                            </form>
                            {isSearchOpen && (
                                <div style={{ position: isMobile ? 'relative' : 'absolute', top: isMobile ? '12px' : '100%', left: 0, right: 0, marginTop: isMobile ? 0 : '8px', backgroundColor: theme.cardBg, border: isMobile ? 'none' : `1px solid ${theme.border}`, borderRadius: isMobile ? 0 : '12px', boxShadow: isMobile ? 'none' : S.card, zIndex: 999, maxHeight: isMobile ? 'calc(100vh - 72px)' : '420px', overflowY: 'auto' }}>
                                    {!searchQuery.trim() ? (
                                        <div style={{ padding: '12px' }}>
                                            {recentSearches.length > 0 && (
                                                <div style={{ marginBottom: '10px' }}>
                                                    <div style={{ fontSize: '11px', fontWeight: 800, color: theme.subtext, textTransform: 'uppercase', letterSpacing: '0.5px', padding: '6px 8px 8px' }}>Recent</div>
                                                    {recentSearches.map((item, idx) => (
                                                        <div key={`recent_${item.href}_${idx}`} onClick={() => openSearchItem(item)} style={rowStyle(searchHighlight === idx)} onMouseEnter={() => setSearchHighlight(idx)}>
                                                            {renderSearchAvatar(item)}
                                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                                <div style={{ fontSize: '13px', fontWeight: 700, color: theme.text }}>{item.label}</div>
                                                                <div style={{ fontSize: '11px', color: theme.subtext }}>{item.type === 'group' ? 'Community' : (item.username ? `@${item.username}` : 'Recent')}</div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                            {suggestedPeople.length > 0 && (
                                                <div style={{ marginBottom: '10px' }}>
                                                    <div style={{ fontSize: '11px', fontWeight: 800, color: theme.subtext, textTransform: 'uppercase', letterSpacing: '0.5px', padding: '6px 8px 8px' }}>People you may know</div>
                                                    {suggestedPeople.map((u, i) => {
                                                        const idx = recentSearches.length + i;
                                                        return (
                                                            <div key={u.id || u.username} onClick={() => openSearchItem(u)} style={rowStyle(searchHighlight === idx)} onMouseEnter={() => setSearchHighlight(idx)}>
                                                                {renderSearchAvatar(u)}
                                                                <div style={{ flex: 1, minWidth: 0 }}>
                                                                    <div style={{ fontSize: '13px', fontWeight: 700, color: theme.text }}>{u.label}</div>
                                                                    <div style={{ fontSize: '11px', color: theme.subtext }}>@{u.username || u.label}</div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                            {suggestedGroups.length > 0 && (
                                                <div>
                                                    <div style={{ fontSize: '11px', fontWeight: 800, color: theme.subtext, textTransform: 'uppercase', letterSpacing: '0.5px', padding: '6px 8px 8px' }}>Communities</div>
                                                    {suggestedGroups.map((g, i) => {
                                                        const idx = recentSearches.length + suggestedPeople.length + i;
                                                        return (
                                                            <div key={g.id} onClick={() => openSearchItem(g)} style={rowStyle(searchHighlight === idx)} onMouseEnter={() => setSearchHighlight(idx)}>
                                                                {renderSearchAvatar(g)}
                                                                <div style={{ flex: 1, minWidth: 0 }}>
                                                                    <div style={{ fontSize: '13px', fontWeight: 700, color: theme.text }}>{g.label}</div>
                                                                    <div style={{ fontSize: '11px', color: theme.subtext }}>{g.subtext}</div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                            {!recentSearches.length && !suggestedPeople.length && !suggestedGroups.length && (
                                                <div style={{ padding: '20px', textAlign: 'center', color: theme.subtext, fontSize: '13px' }}>Start typing to find people or communities</div>
                                            )}
                                        </div>
                                    ) : (
                                        <div>
                                            <div
                                                onClick={goSeeAllResults}
                                                style={{ ...rowStyle(searchHighlight === 0), margin: '8px 8px 0', backgroundColor: searchHighlight === 0 ? theme.hover : '#f8faff', borderRadius: '10px' }}
                                                onMouseEnter={() => setSearchHighlight(0)}
                                            >
                                                <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: '#dbeafe', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                    <Search size={16} color={C.primary} />
                                                </div>
                                                <div style={{ flex: 1 }}>
                                                    <div style={{ fontSize: '13px', fontWeight: 800, color: C.primary }}>See all results for &quot;{searchQuery.trim()}&quot;</div>
                                                    <div style={{ fontSize: '11px', color: C.muted }}>People and communities</div>
                                                </div>
                                            </div>
                                            {searchLoading ? (
                                                <div style={{ padding: '16px', textAlign: 'center', color: theme.subtext, fontSize: '13px' }}>Searching…</div>
                                            ) : (
                                                <div style={{ padding: '8px' }}>
                                                    {searchPeople.length > 0 && (
                                                        <div style={{ marginBottom: '8px' }}>
                                                            <div style={{ fontSize: '11px', fontWeight: 800, color: theme.subtext, textTransform: 'uppercase', letterSpacing: '0.5px', padding: '6px 8px' }}>People</div>
                                                            {searchPeople.map((u, i) => {
                                                                const idx = 1 + i;
                                                                return (
                                                                    <div key={u.id} onClick={() => openSearchItem(u)} style={rowStyle(searchHighlight === idx)} onMouseEnter={() => setSearchHighlight(idx)}>
                                                                        {renderSearchAvatar(u)}
                                                                        <div style={{ flex: 1, minWidth: 0 }}>
                                                                            <div style={{ fontSize: '13px', fontWeight: 700, color: theme.text }}>{u.label}</div>
                                                                            <div style={{ fontSize: '11px', color: theme.subtext }}>@{u.username || u.label} • {u.subtext}</div>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                    {searchGroups.length > 0 && (
                                                        <div>
                                                            <div style={{ fontSize: '11px', fontWeight: 800, color: theme.subtext, textTransform: 'uppercase', letterSpacing: '0.5px', padding: '6px 8px' }}>Communities</div>
                                                            {searchGroups.map((g, i) => {
                                                                const idx = 1 + searchPeople.length + i;
                                                                return (
                                                                    <div key={g.id} onClick={() => openSearchItem(g)} style={rowStyle(searchHighlight === idx)} onMouseEnter={() => setSearchHighlight(idx)}>
                                                                        {renderSearchAvatar(g)}
                                                                        <div style={{ flex: 1, minWidth: 0 }}>
                                                                            <div style={{ fontSize: '13px', fontWeight: 700, color: theme.text }}>{g.label}</div>
                                                                            <div style={{ fontSize: '11px', color: theme.subtext }}>{g.subtext}</div>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                    {!searchPeople.length && !searchGroups.length && (
                                                        <div style={{ padding: '16px', textAlign: 'center', color: theme.subtext, fontSize: '13px' }}>No matches. Press Enter to search all results.</div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        )}

                        {!(isMobile && isSearchOpen) && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '4px' : '12px', flexShrink: 0, marginLeft: isMobile ? 0 : undefined }}>
                            {!isMobile && nowLabel && (
                                <div
                                    title={nowLabel}
                                    style={{
                                        fontSize: isMobile ? '11px' : '12px',
                                        fontWeight: 600,
                                        color: theme.subtext,
                                        whiteSpace: 'nowrap',
                                        letterSpacing: '0.01em',
                                        padding: isMobile ? '4px 0' : '6px 10px',
                                        borderRadius: '8px',
                                        backgroundColor: isMobile ? 'transparent' : theme.hover,
                                        lineHeight: 1.2,
                                        maxWidth: isMobile ? '96px' : 'none',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {nowLabel}
                                </div>
                            )}
                            <div ref={notifContainerRef} style={{ position: 'relative' }}>
                                <button onClick={toggleNotifs} style={{ position: 'relative', width: '38px', height: '38px', borderRadius: '8px', border: 'none', backgroundColor: showNotifs ? theme.hover : 'transparent', color: theme.text, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                                    <Bell size={18} />
                                    {unreadCount > 0 && (
                                        <span style={{ position: 'absolute', top: '-2px', right: '-2px', backgroundColor: C.primary, color: '#fff', fontSize: '10px', fontWeight: 700, borderRadius: '999px', padding: '2px 6px', minWidth: '18px', textAlign: 'center' }}>
                                            {unreadCount > 99 ? '99+' : unreadCount}
                                        </span>
                                    )}
                                </button>
                                {showNotifs && isMobile && (
                                    <div
                                        onClick={() => setShowNotifs(false)}
                                        style={{ position: 'fixed', inset: 0, zIndex: 998, backgroundColor: 'rgba(15,23,42,0.22)', touchAction: 'none' }}
                                    />
                                )}
                                {showNotifs && (
                                    <div style={{
                                        position: isMobile ? 'fixed' : 'absolute',
                                        top: isMobile ? '60px' : '48px',
                                        left: isMobile ? '12px' : undefined,
                                        right: isMobile ? '12px' : 0,
                                        width: isMobile ? 'auto' : '340px',
                                        maxWidth: isMobile ? 'calc(100vw - 24px)' : undefined,
                                        backgroundColor: theme.cardBg,
                                        border: `1px solid ${theme.border}`,
                                        borderRadius: '12px',
                                        boxShadow: '0 10px 25px -5px rgba(0,0,0,0.16)',
                                        zIndex: 999,
                                        maxHeight: isMobile ? 'calc(100dvh - 140px)' : '440px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        overflow: 'hidden',
                                        boxSizing: 'border-box',
                                    }}>
                                        <div
                                            style={{
                                                padding: '12px 16px 10px',
                                                borderBottom: `1px solid ${theme.border}`,
                                                flexShrink: 0,
                                            }}
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                                                <span style={{ fontWeight: 800, fontSize: '14px' }}>
                                                    Notifications
                                                </span>

                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    {notifs.length > 0 && unreadCount > 0 && (
                                                        <button
                                                            onClick={markNotificationsSeen}
                                                            style={{
                                                                background: 'none',
                                                                border: 'none',
                                                                color: C.primary,
                                                                fontSize: '11px',
                                                                fontWeight: 700,
                                                                cursor: 'pointer',
                                                                padding: 0,
                                                            }}
                                                        >
                                                            Mark all as read
                                                        </button>
                                                    )}

                                                    {notifs.length > 0 && (
                                                        <button
                                                            onClick={handleClearAllNotifications}
                                                            style={{
                                                                background: 'none',
                                                                border: 'none',
                                                                color: '#ef4444',
                                                                fontSize: '11px',
                                                                fontWeight: 700,
                                                                cursor: 'pointer',
                                                                padding: 0,
                                                            }}
                                                        >
                                                            Clear all
                                                        </button>
                                                    )}

                                                    <button
                                                        type="button"
                                                        aria-label="Close notifications"
                                                        onClick={() => setShowNotifs(false)}
                                                        style={{
                                                            background: theme.hover,
                                                            border: 'none',
                                                            color: theme.subtext,
                                                            width: '24px',
                                                            height: '24px',
                                                            borderRadius: '50%',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            cursor: 'pointer',
                                                            padding: 0,
                                                        }}
                                                    >
                                                        <X size={14} />
                                                    </button>
                                                </div>
                                            </div>
                                            {(() => {
                                                const unreadTotal = notifs.filter((x) => !!x.attributes?.unread).length;
                                                const readTotal = notifs.length - unreadTotal;
                                                return (
                                                    <div style={{ display: 'flex', gap: '6px' }}>
                                                        {[
                                                            { id: 'all', label: `All (${notifs.length})` },
                                                            { id: 'unread', label: `Unread (${unreadTotal})` },
                                                            { id: 'read', label: `Read (${readTotal})` },
                                                        ].map((tab) => {
                                                            const active = notifFilter === tab.id;
                                                            return (
                                                                <button
                                                                    key={tab.id}
                                                                    type="button"
                                                                    onClick={() => setNotifFilter(tab.id)}
                                                                    style={{
                                                                        padding: '4px 10px',
                                                                        borderRadius: '999px',
                                                                        border: active ? 'none' : `1px solid ${theme.border}`,
                                                                        backgroundColor: active ? C.primary : 'transparent',
                                                                        color: active ? '#fff' : theme.subtext,
                                                                        fontSize: '11px',
                                                                        fontWeight: 700,
                                                                        cursor: 'pointer',
                                                                    }}
                                                                >
                                                                    {tab.label}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                );
                                            })()}
                                        </div>
                                        <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
                                        {(() => {
                                            const filteredNotifs = notifs.filter((n) => {
                                                if (notifFilter === 'unread') return !!n.attributes?.unread;
                                                if (notifFilter === 'read') return !n.attributes?.unread;
                                                return true;
                                            });
                                            if (filteredNotifs.length === 0) {
                                                return (
                                                    <div style={{ padding: '22px 16px', textAlign: 'center', color: theme.subtext, fontSize: '13px' }}>
                                                        {notifFilter === 'unread'
                                                            ? 'No unread notifications'
                                                            : notifFilter === 'read'
                                                                ? 'No read notifications yet'
                                                                : 'No notifications yet'}
                                                    </div>
                                                );
                                            }
                                            return filteredNotifs.map(n => {
                                                const msg = n.attributes?.text
                                                    || n.attributes?.field_activity_message
                                                    || 'New activity in your network';
                                                const isRead = !n.attributes?.unread;
                                                const iconMeta = getNotifIcon(msg);
                                                const { isPending, resolved, reverseStatus } = getFollowRequestInfo(n);
                                                const isBusy = busyFollowNotifId === n.id;

                                                return (
                                                    <div
                                                        key={n.id}
                                                        onClick={() => handleNotifClick(n)}
                                                        style={{
                                                            padding: '12px 16px',
                                                            borderBottom: `1px solid ${theme.border}`,
                                                            display: 'flex',
                                                            gap: '12px',
                                                            alignItems: 'flex-start',
                                                            cursor: 'pointer',
                                                            backgroundColor: isRead ? theme.cardBg : C.primarySoft,
                                                            opacity: isRead ? 0.8 : 1,
                                                            transition: 'opacity 0.2s, background-color 0.2s',
                                                        }}
                                                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = theme.hover}
                                                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = isRead ? theme.cardBg : C.primarySoft}
                                                    >
                                                        <div style={{
                                                            width: '32px',
                                                            height: '32px',
                                                            borderRadius: '50%',
                                                            backgroundColor: iconMeta.bg,
                                                            color: iconMeta.color,
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            fontSize: '14px',
                                                            flexShrink: 0
                                                        }}>
                                                            <iconMeta.Icon size={15} strokeWidth={2.2} />
                                                        </div>
                                                        <div style={{ flex: 1, minWidth: 0 }}>
                                                            <div style={{ fontSize: '13px', color: theme.text, lineHeight: '1.4', fontWeight: isRead ? 500 : 700 }}>{msg}</div>
                                                            <div style={{ fontSize: '11px', color: theme.subtext, marginTop: '4px' }}>{n.attributes?.created ? new Date(n.attributes.created).toLocaleString() : 'Just now'}</div>
                                                            {isPending ? (
                                                                <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }} onClick={(e) => e.stopPropagation()}>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isBusy}
                                                                        onClick={(e) => handleFollowRequestAction(e, n, true)}
                                                                        style={{
                                                                            padding: '5px 12px',
                                                                            borderRadius: '8px',
                                                                            border: 'none',
                                                                            backgroundColor: C.primary,
                                                                            color: '#fff',
                                                                            fontSize: '12px',
                                                                            fontWeight: 700,
                                                                            cursor: isBusy ? 'not-allowed' : 'pointer',
                                                                            display: 'inline-flex',
                                                                            alignItems: 'center',
                                                                            gap: '4px',
                                                                            opacity: isBusy ? 0.7 : 1,
                                                                        }}
                                                                    >
                                                                        <Check size={13} /> Accept
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isBusy}
                                                                        onClick={(e) => handleFollowRequestAction(e, n, false)}
                                                                        style={{
                                                                            padding: '5px 12px',
                                                                            borderRadius: '8px',
                                                                            border: `1px solid ${theme.border}`,
                                                                            backgroundColor: 'transparent',
                                                                            color: theme.text,
                                                                            fontSize: '12px',
                                                                            fontWeight: 700,
                                                                            cursor: isBusy ? 'not-allowed' : 'pointer',
                                                                            opacity: isBusy ? 0.7 : 1,
                                                                        }}
                                                                    >
                                                                        Decline
                                                                    </button>
                                                                </div>
                                                            ) : resolved ? (
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }} onClick={(e) => e.stopPropagation()}>
                                                                    <span style={{
                                                                        display: 'inline-block',
                                                                        fontSize: '11px',
                                                                        fontWeight: 700,
                                                                        padding: '2px 8px',
                                                                        borderRadius: '999px',
                                                                        backgroundColor: resolved === 'accepted' ? '#ecfdf5' : '#f1f5f9',
                                                                        color: resolved === 'accepted' ? '#047857' : '#64748b',
                                                                    }}>
                                                                        {resolved === 'accepted' ? 'Accepted' : 'Declined'}
                                                                    </span>
                                                                    {resolved === 'accepted' && (
                                                                        <button
                                                                            type="button"
                                                                            disabled={isBusy}
                                                                            onClick={(e) => handleFollowBackAction(e, n)}
                                                                            style={{
                                                                                padding: '4px 10px',
                                                                                borderRadius: '8px',
                                                                                border: reverseStatus === 'none' ? 'none' : `1px solid ${theme.border}`,
                                                                                backgroundColor: reverseStatus === 'none' ? C.primary : 'transparent',
                                                                                color: reverseStatus === 'none' ? '#fff' : theme.text,
                                                                                fontSize: '11px',
                                                                                fontWeight: 700,
                                                                                cursor: isBusy ? 'not-allowed' : 'pointer',
                                                                                opacity: isBusy ? 0.7 : 1,
                                                                            }}
                                                                        >
                                                                            {reverseStatus === 'following' ? 'Following' : reverseStatus === 'requested' ? 'Requested' : 'Follow Back'}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            ) : null}
                                                        </div>
                                                        {!isRead && (
                                                            <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#6366f1', marginTop: '12px', flexShrink: 0 }}></div>
                                                        )}
                                                    </div>
                                                )
                                            });
                                        })()}
                                        </div>
                                        <div style={{
                                            padding: '10px 14px',
                                            borderTop: `1px solid ${theme.border}`,
                                            backgroundColor: theme.cardBg,
                                            textAlign: 'center',
                                            flexShrink: 0,
                                        }}>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setShowNotifs(false);
                                                    if (typeof window !== 'undefined') {
                                                        window.dispatchEvent(new CustomEvent('btl:settings-tab', { detail: 'all_notifications' }));
                                                    }
                                                    router.push('/settings?tab=all_notifications');
                                                }}
                                                style={{
                                                    width: '100%',
                                                    padding: '6px 10px',
                                                    borderRadius: '8px',
                                                    border: 'none',
                                                    backgroundColor: C.primarySoft,
                                                    color: C.primary,
                                                    fontSize: '12px',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: '6px',
                                                }}
                                            >
                                                View all notifications <ArrowRight size={13} />
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                            <Link href="/messages" style={{ width: '38px', height: '38px', borderRadius: '8px', border: 'none', backgroundColor: 'transparent', color: theme.text, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }} aria-label="Messages">
                                <MessageCircle size={18} />
                            </Link>
                            <div ref={userMenuRef} style={{ position: 'relative' }}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowNotifs(false);
                                        setIsSearchOpen(false);
                                        if (isMobile) {
                                            setShowUserMenu(false);
                                            router.push('/profile');
                                        } else {
                                            setShowUserMenu((v) => !v);
                                        }
                                    }}
                                    style={{ display: 'flex', alignItems: 'center', gap: '10px', border: 'none', background: !isMobile && showUserMenu ? theme.hover : 'transparent', borderRadius: '10px', padding: '4px 6px', cursor: 'pointer', color: 'inherit' }}
                                    aria-label={isMobile ? 'Open profile' : 'Account menu'}
                                    aria-expanded={!isMobile ? showUserMenu : undefined}
                                >
                                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', overflow: 'hidden', background: C.primary, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 700, flexShrink: 0 }}>
                                        {user.avatar && !avatarBroken ? (
                                            <img
                                              src={user.avatar}
                                              alt={user.name}
                                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                              onError={() => setAvatarBroken(true)}
                                            />
                                        ) : (
                                            initials
                                        )}
                                    </div>
                                    {!isMobile && (
                                        <div style={{ minWidth: 0, textAlign: 'left' }}>
                                            <div style={{ fontSize: '13px', fontWeight: 600, color: theme.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</div>
                                            <div style={{ fontSize: '11px', color: theme.subtext }}>{user.role}</div>
                                        </div>
                                    )}
                                </button>
                                {showUserMenu && (
                                    <div style={{ position: 'absolute', top: '48px', right: 0, width: '200px', backgroundColor: theme.cardBg, border: `1px solid ${theme.border}`, borderRadius: '12px', boxShadow: S.card, zIndex: 999, overflow: 'hidden' }}>
                                        <button
                                            type="button"
                                            onClick={() => { setShowUserMenu(false); router.push('/profile'); }}
                                            style={{ width: '100%', padding: '12px 14px', border: 'none', background: 'transparent', display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '13px', fontWeight: 700, color: theme.text }}
                                            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = theme.hover; }}
                                            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                                        >
                                            <User size={16} /> Profile
                                        </button>
                                        <div style={{ height: '1px', background: theme.border }} />
                                        <button
                                            type="button"
                                            onClick={() => { setShowUserMenu(false); handleLogout(); }}
                                            style={{ width: '100%', padding: '12px 14px', border: 'none', background: 'transparent', display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '13px', fontWeight: 700, color: '#ef4444' }}
                                            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = theme.hover; }}
                                            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                                        >
                                            <LogOut size={16} /> Logout
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                        )}
                    </>
                );

                /* ==================== DESKTOP / TABLET LAYOUT ==================== */
                if (isDesktop) {
                    return (
                        <div style={{ minHeight: '100vh', boxSizing: 'border-box', display: 'flex', width: '100%', backgroundColor: theme.appBg }}>
                            <aside style={{
                                ...P.card, width: '260px', flexShrink: 0, display: 'flex', flexDirection: 'column',
                                padding: '20px 14px', position: 'sticky', top: 0, height: '100vh',
                                boxSizing: 'border-box', borderRadius: 0, borderRight: `1px solid ${theme.border}`,
                                borderTop: 'none', borderBottom: 'none', borderLeft: 'none',
                            }}>
                                {sidebarContent}
                            </aside>

                            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                                <header style={{
                                    display: 'flex', alignItems: 'center', gap: '16px',
                                    padding: isTablet ? '12px 16px' : '12px 24px',
                                    backgroundColor: '#ffffff', borderBottom: `1px solid ${theme.border}`,
                                    position: 'sticky', top: 0, zIndex: 100,
                                }}>
                                    <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                                        {headerContent}
                                    </div>
                                </header>
                                <main style={{ flex: 1, minWidth: 0, maxWidth: '1200px', margin: '0 auto', width: '100%', padding: '20px 24px' }}>{children}</main>
                            </div>
                        </div>
                    );
                }

                /* ==================== MOBILE / COMPACT LAYOUT ==================== */
                return (
                    <div style={{ minHeight: '100vh', backgroundColor: theme.appBg, overflowX: 'clip' }}>
                        <header style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', backgroundColor: '#ffffff', borderBottom: `1px solid ${theme.border}`, position: 'sticky', top: 0, zIndex: 100, boxSizing: 'border-box', width: '100%' }}>
                            <BrandLockup compact />
                            {headerContent}
                        </header>

                        {sidebarOpen && (
                            <>
                                <div onClick={() => setSidebarOpen(false)} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.5)', zIndex: 200 }} />
                                <aside style={{
                                    ...P.card, position: 'fixed', top: 0, left: 0, bottom: 0,
                                    width: 'min(280px, 85vw)', zIndex: 201, display: 'flex', flexDirection: 'column',
                                    borderRadius: 0, padding: '20px 14px', boxSizing: 'border-box', overflowY: 'auto',
                                }}>
                                    {sidebarContent}
                                </aside>
                            </>
                        )}

                        <main style={{ padding: '14px 12px', boxSizing: 'border-box', width: '100%', maxWidth: '100%', overflowX: 'clip', minHeight: 'calc(100vh - 64px)', paddingBottom: 'calc(76px + env(safe-area-inset-bottom))' }}>{children}</main>

                        <nav style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 150, backgroundColor: '#ffffff', borderTop: `1px solid ${theme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-around', padding: '6px 4px', paddingBottom: 'calc(6px + env(safe-area-inset-bottom))' }}>
                            {BOTTOM_NAV_ITEMS.filter(item => canAccessNav(item, user.role, userPermissions, user.name)).map(item => {
                                const Icon = item.icon;
                                const isActive = item.match(pathname);
                                return (
                                    <Link key={item.label} href={item.href} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', padding: '6px 6px', borderRadius: '10px', textDecoration: 'none', color: isActive ? C.primary : theme.subtext, fontWeight: isActive ? 800 : 600, minWidth: 0 }}>
                                        <Icon size={20} strokeWidth={2.2} />
                                        <span style={{ fontSize: '10px', whiteSpace: 'nowrap' }}>{item.label}</span>
                                    </Link>
                                );
                            })}
                            <button onClick={() => setSidebarOpen(true)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', padding: '6px 10px', borderRadius: '10px', background: 'none', border: 'none', cursor: 'pointer', color: theme.subtext, fontWeight: 600 }}>
                                <Menu size={20} strokeWidth={2.2} />
                                <span style={{ fontSize: '10px' }}>Menu</span>
                            </button>
                        </nav>
                    </div>
                );
            })()}
        </div>
    );
}