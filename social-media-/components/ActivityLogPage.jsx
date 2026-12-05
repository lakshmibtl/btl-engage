'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Clock, Zap, RefreshCw, ThumbsUp, MessageCircle, FileText, Users, CalendarDays, Lock, Heart } from 'lucide-react';
import useResponsive from '../lib/useResponsive';
import { C, G, P } from '../lib/theme';
import AppShell from './Appshell';
import { getApiUrl } from '../lib/config';
import { fetchCurrentSessionUser } from '../lib/session';

/* ----------------------------------------------------------------------
   Maps a Drupal Open Social activity `type` (e.g. "activity--activity")
   or its message text to a normalized category we can filter/icon on.
   Open Social activities usually carry a bundle-ish hint either in the
   `type` string itself or inside field_activity_output/message text
   (e.g. "liked your post", "commented on", "created a new post",
   "joined the group", "is attending an event"). We check both.
------------------------------------------------------------------------ */
const CATEGORY_RULES = [
    { key: 'like', label: 'Likes', Icon: ThumbsUp, color: C.primary, bg: C.primarySoft, match: /like|love|reaction/i },
    { key: 'comment', label: 'Comments', Icon: MessageCircle, color: '#06b6d4', bg: '#ecfeff', match: /comment|repl(y|ied)/i },
    { key: 'post', label: 'Posts', Icon: FileText, color: '#8b5cf6', bg: '#f5f3ff', match: /post|status|created a|published/i },
    { key: 'join', label: 'Joins', Icon: Users, color: '#22c55e', bg: '#f0fdf4', match: /join|member|group|follow/i },
    { key: 'event', label: 'Events', Icon: CalendarDays, color: '#f59e0b', bg: '#fffbeb', match: /event|attend/i },
    { key: 'login', label: 'Logins', Icon: Lock, color: C.muted, bg: '#f0ebff', match: /login|signed in/i },
    { key: 'delete', label: 'Deletions', Icon: FileText, color: '#ef4444', bg: '#fef2f2', match: /delet/i },
];

function categorize(drupalType, message) {
    const haystack = `${drupalType || ''} ${message || ''}`;
    for (const rule of CATEGORY_RULES) {
        if (rule.match.test(haystack)) return rule.key;
    }
    return 'other';
}

function categoryMeta(key) {
    return CATEGORY_RULES.find((r) => r.key === key) || { key: 'other', label: 'Other', Icon: Zap, color: '#5b5394', bg: '#f0ebff' };
}

function parseActivityMessage(message) {
    if (!message) return { userName: 'Unknown', action: '', detail: '', raw: '', imageUrl: null };

    let imageUrl = null;
    const imgMatch = message.match(/\[img:(.*?)\]/);
    if (imgMatch) {
        imageUrl = imgMatch[1];
    }

    const cleanMsg = message.replace(/\[img:.*?\]/, '').trim();

    const userNameMatch = cleanMsg.match(/^(\S+(?:\s+\S+?)?)\s+(liked|loved|disliked|commented|replied|created|published|deleted|started|unfollowed|joined|accepted|declined|New|Event|Profile)/i);
    let userName = 'Unknown';
    let action = '';
    let detail = cleanMsg;

    if (userNameMatch) {
        userName = userNameMatch[1];
        const afterName = cleanMsg.substring(userName.length).trim();
        const quotedMatch = afterName.match(/^(.*?)\s*"(.*)"$/s);
        if (quotedMatch) {
            action = quotedMatch[1].trim();
            detail = quotedMatch[2].trim();
        } else {
            action = afterName;
            detail = '';
        }
    } else {
        const quotedMatch = cleanMsg.match(/^(.*?)\s*"(.*)"$/s);
        if (quotedMatch) {
            action = quotedMatch[1].trim();
            detail = quotedMatch[2].trim();
        }
    }

    return { userName, action, detail, raw: cleanMsg, imageUrl };
}

const DRUPAL_ENDPOINT = `${getApiUrl()}/activity_proxy.php`;
const POLL_INTERVAL_MS = 15000; // auto-refresh so new likes/posts/comments show up without a manual reload

export default function ActivityLogPage() {

    const { isMobile } = useResponsive();
    const [toastMsg, setToastMsg] = useState('');
    const [currentUser, setCurrentUser] = useState({ name: 'Sarah Connor', role: 'Super Admin', initials: 'SC' });

    const [activities, setActivities] = useState([]);
    const [loading, setLoading] = useState(true);
    const [apiOnline, setApiOnline] = useState(false);
    const [activeFilter, setActiveFilter] = useState('all');
    const [lastSynced, setLastSynced] = useState(null);

    const showToast = (msg) => { setToastMsg(msg); setTimeout(() => setToastMsg(''), 2500); };

   const loadActivities = useCallback(async (isBackgroundRefresh = false) => {
    try {
        console.log('Activity API URL:', DRUPAL_ENDPOINT);

        const res = await fetch(DRUPAL_ENDPOINT, {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
           
        });

        console.log('Activity API status:', res.status);

        const text = await res.text();

        console.log('Activity API response:', text);

        if (!res.ok) {
            throw new Error(
                `Activity API HTTP ${res.status}: ${text}`
            );
        }

        const json = JSON.parse(text);

        // API request succeeded
        setApiOnline(true);

        const apiActivities = Array.isArray(json.data)
    ? json.data.map((item) => {

        const rawMsg =
            item.attributes?.field_activity_output ||
            item.attributes?.field_activity_message ||
            'New activity recorded';

        const cleanMsg = String(rawMsg)
            .replace(/<[^>]*>/gm, '')
            .replace(/&nbsp;/g, ' ')
            .trim();

        return {
            id: item.id,

            message: cleanMsg,

            actorName:
                item.attributes?.actor_name ||
                'Unknown user',

            commentText:
                item.attributes?.comment_text ||
                '',

            image:
                item.attributes?.image_url ||
                null,

            time: item.attributes?.created
                ? new Date(
                    item.attributes.created
                ).toLocaleString()
                : 'Recently',

            type: item.type || 'activity',

            category: categorize(
                item.type,
                cleanMsg
            ),

            timestamp: item.attributes?.created
                ? new Date(
                    item.attributes.created
                ).getTime()
                : Date.now(),
        };
    })
    : [];

        const merged = apiActivities.sort(
            (a, b) => b.timestamp - a.timestamp
        );

        if (merged.length > 0) {
            setActivities(merged);
        } else {
            setActivities([]);
        }

        setLastSynced(new Date());
        setLoading(false);

        if (isBackgroundRefresh) {
            showToast('Activity feed updated');
        }

    } catch (err) {

        console.error(
            'ACTIVITY API ERROR:',
            err
        );

        setApiOnline(false);
        setActivities([]);
        setLastSynced(new Date());
        setLoading(false);
    }

}, []);

    useEffect(() => {
        fetchCurrentSessionUser()
            .then((me) => {
                if (me?.authenticated && me.name) {
                    setCurrentUser({ ...me, initials: me.initials || me.name.substring(0, 2).toUpperCase() });
                }
            })
            .catch(() => {});

        loadActivities(false);

        // Poll so likes/posts/comments/updates keep streaming in automatically
        const interval = setInterval(() => loadActivities(true), POLL_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [loadActivities]);



    const filteredActivities = useMemo(() => {
        if (activeFilter === 'all') return activities;
        return activities.filter((a) => a.category === activeFilter);
    }, [activities, activeFilter]);

    const availableFilters = useMemo(() => {
        const present = new Set(activities.map((a) => a.category));
        return CATEGORY_RULES.filter((r) => present.has(r.key));
    }, [activities]);

    return (
        <AppShell>
            <style>{`
                .filter-chip:hover { background: #f0ebff !important; }
            `}</style>

            {toastMsg && <div style={S.toast}>{toastMsg}</div>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '800px' }}>
                    <div>
                        <h1 style={{ ...S.heroTitle, display: 'flex', alignItems: 'center', gap: '10px' }}><Zap size={24} color={C.primary} /> Activity Stream</h1>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                            <span style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: apiOnline ? '#22c55e' : '#f59e0b', display: 'inline-block' }} />
                            <p style={{ color: C.muted, fontSize: '13px', margin: 0 }}>
                                {loading
                                    ? 'Fetching live data from Drupal API...'
                                    : apiOnline
                                        ? `Live • synced ${lastSynced ? lastSynced.toLocaleTimeString() : ''}`
                                        : 'API unreachable — showing fallback data'}
                            </p>
                        </div>
                    </div>

                    {/* FILTER CHIPS */}
                    {availableFilters.length > 0 && (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button className="filter-chip" onClick={() => setActiveFilter('all')}
                                style={{ ...S.chip, ...(activeFilter === 'all' ? S.chipActive : {}) }}>
                                All
                            </button>
                            {availableFilters.map((f) => (
                                <button key={f.key} className="filter-chip" onClick={() => setActiveFilter(f.key)}
                                    style={{ ...S.chip, ...(activeFilter === f.key ? S.chipActive : {}) }}>
                                    <f.Icon size={14} style={{ marginRight: 5, verticalAlign: 'text-bottom' }} /> {f.label}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* TIMELINE */}
                    <div style={S.timelineContainer}>
                        {filteredActivities.map((act, idx) => {
                            const parsed = parseActivityMessage(act.message);
                            return (
                            <div key={act.id} style={S.timelineRow}>
                                <div style={S.timelineNode}>
                                    <div style={{ ...S.timelineDot, width: isMobile ? '36px' : '44px', height: isMobile ? '36px' : '44px' }}>
                                        {(() => {
                                            const meta = categoryMeta(act.category);
                                            const Icon = meta.Icon;
                                            const isLove = act.category === 'like' && /love/i.test(act.message);
                                            return isLove ? <Heart size={17} color="#f43f5e" /> : <Icon size={17} color={meta.color} />;
                                        })()}
                                    </div>
                                    {idx !== filteredActivities.length - 1 && <div style={S.timelineLine} />}
                                </div>
                                <div style={S.timelineCard}>
                                    <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                                        <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: categoryMeta(act.category).bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, border: `2px solid ${categoryMeta(act.category).color}` }}>
                                            <span style={{ fontSize: '14px', fontWeight: 800, color: categoryMeta(act.category).color }}>
                                                {parsed.userName.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase()}
                                            </span>
                                        </div>
                                        <div style={{ flex: 1 }}>
                                            <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e1b4b', marginBottom: '2px' }}>
                                                {act.actorName || parsed.userName}
                                            </div>
                                            <div style={{ fontSize: '13px', color: '#64748b', marginBottom: '4px' }}>
                                                {parsed.action}
                                            </div>
                                          {(act.commentText || parsed.detail) && (
                                                <div style={{ fontSize: '13px', color: '#334155', fontWeight: 500, lineHeight: 1.5, background: '#f8fafc', padding: '8px 12px', borderRadius: '8px', borderLeft: `3px solid ${categoryMeta(act.category).color}`, marginBottom: '6px' }}>
                                                    "{act.commentText || parsed.detail}"
                                                </div>
                                            )}
                                            <div style={S.timelineTime}>
                                                <Clock size={12} /> {act.time}
                                            </div>
                                        </div>
                                        {(parsed.imageUrl || act.image) && (
                                            <div style={{ flexShrink: 0 }}>
                                                <img src={parsed.imageUrl || act.image} alt="Activity" style={{ width: '70px', height: '70px', borderRadius: '10px', objectFit: 'cover', border: `2px solid ${categoryMeta(act.category).color}` }} />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                            );
                        })}
                        {!loading && filteredActivities.length === 0 && (
                            <div style={{ textAlign: 'center', padding: '40px', color: C.faint }}>
                                No activities found{activeFilter !== 'all' ? ` for "${categoryMeta(activeFilter).label}"` : ''}.
                            </div>
                        )}
                    </div>
                </div>
    </AppShell>
);
}

/* ================= STYLES ================= */
const S = {
    wrap: { minHeight: '100vh', backgroundColor: C.bg, color: C.heading, fontFamily: "var(--font-body), 'Inter', system-ui, sans-serif" },
    toast: { position: 'fixed', bottom: '24px', right: '24px', background: G.brand, color: '#fff', padding: '12px 20px', borderRadius: '10px', fontWeight: 700, fontSize: '13px', zIndex: 9999, boxShadow: '0 4px 14px rgba(0,0,0,0.15)' },
    sidebar: { position: 'fixed', top: '16px', left: '16px', bottom: '16px', width: '240px', boxSizing: 'border-box', backgroundColor: '#fbfcfe', border: `1px solid ${C.border}`, borderRadius: '18px', padding: '18px 12px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto', zIndex: 100, boxShadow: '0 2px 10px rgba(15,23,42,0.05)' },
    logo: { fontSize: '20px', fontWeight: 800, color: C.primary, letterSpacing: '0.3px', padding: '0 10px', flexShrink: 0 },
    nav: { display: 'flex', flexDirection: 'column', gap: '3px' },
    navItem: { display: 'flex', alignItems: 'center', gap: '12px', padding: '9px 12px', borderRadius: '8px', backgroundColor: 'transparent', color: C.text, fontSize: '14px', fontWeight: 500, border: 'none', cursor: 'pointer', textAlign: 'left', width: '100%', transition: 'background .15s, color .15s' },
    navActive: { background: C.primary, color: '#fff', fontWeight: 600, boxShadow: 'none' },
    sideFooter: { marginTop: 'auto', borderTop: `1px solid ${C.border}`, paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: 0 },
    avatarGrad: { width: '36px', height: '36px', borderRadius: '50%', background: 'linear-gradient(135deg,#10b981,#6366f1)', color: '#fff', fontWeight: 800, fontSize: '12.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    rightCol: { marginLeft: '280px', padding: '20px 24px 20px 0', display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1400px' },
    headerCard: { ...P.card, padding: '12px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
    searchWrap: { position: 'relative', width: '340px' },
    searchIcon: { position: 'absolute', left: '13px', top: '50%', transform: 'translateY(-50%)', opacity: 0.45, display: 'flex' },
    searchInput: { width: '100%', backgroundColor: '#f0ebff', border: `1px solid ${C.border}`, borderRadius: '12px', padding: '9px 14px 9px 38px', fontSize: '13px', outline: 'none', boxSizing: 'border-box' },
    iconBtn: { position: 'relative', width: '38px', height: '38px', borderRadius: '12px', border: `1px solid ${C.border}`, backgroundColor: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#334155' },
    badge: { position: 'absolute', top: '-5px', right: '-5px', backgroundColor: '#ef4444', color: '#fff', fontSize: '9px', fontWeight: 800, borderRadius: '50%', width: '16px', height: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #fff' },
    headerAvatar: { width: '38px', height: '38px', borderRadius: '50%', backgroundColor: '#4f6df5', color: '#fff', fontWeight: 800, fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center' },
    heroTitle: { fontSize: '24px', fontWeight: 800, color: '#1e1b4b', margin: '0 0 10px', maxWidth: '480px', lineHeight: 1.3 },
    chip: { padding: '6px 12px', borderRadius: '999px', border: `1px solid ${C.border}`, backgroundColor: '#fff', fontSize: '12.5px', fontWeight: 600, color: '#5b5394', cursor: 'pointer' },
    chipActive: { backgroundColor: G.brand, borderColor: G.brand, color: '#fff' },
    timelineContainer: { display: 'flex', flexDirection: 'column', gap: '4px' },
    timelineRow: { display: 'flex', gap: '20px', position: 'relative' },
    timelineNode: { display: 'flex', flexDirection: 'column', alignItems: 'center' },
    timelineDot: { width: '44px', height: '44px', borderRadius: '50%', backgroundColor: C.primarySoft, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `2px solid ${C.border}`, fontSize: '20px', zIndex: 2, flexShrink: 0 },
    timelineLine: { width: '2px', flex: 1, backgroundColor: C.border, minHeight: '20px' },
    timelineCard: { ...P.card, padding: '18px 22px', marginBottom: '12px' },
    timelineText: { fontSize: '14px', color: '#334155', lineHeight: 1.6, marginBottom: '8px', fontWeight: 500 },
    timelineTime: { fontSize: '12px', color: C.faint, fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }
};