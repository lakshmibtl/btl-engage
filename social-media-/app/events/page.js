'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import AppShell from '../../components/Appshell';
import {
  CalendarDays,
  Clock,
  Plus,
  X,
  Rocket,
  Pencil,
  Trash2,
  Check,
  Lightbulb,
  MapPin,
  Users,
  Eye,
  Tag,
  Search,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronDown
} from 'lucide-react';

import useResponsive from '../../lib/useResponsive';
import { C, G, S, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import { toast, apiErrorMessage } from '../../lib/toast';
import { isAdminPortalRole } from '../../lib/authRole';
import { fetchCurrentSessionUser } from '../../lib/session';
import { notifyFollowers } from '../../lib/notifications';
import { notifyMentionedUsers, renderMentionText, fetchMentionUsers } from '../../lib/mentions';
import MentionInput from '../../components/MentionInput';
import ConfirmDialog from '../../components/ConfirmDialog';
import ActionMenu from '../../components/ActionMenu';
import { RingLoader } from '../../components/PageLoader';

/** Build Drupal datetime value from date (YYYY-MM-DD) + time (HH:mm). */
function eventDateTimeValue(dateStr, timeStr, fallbackTime = '09:00') {
  const date = String(dateStr || '').trim();
  if (!date) return '';
  let time = String(timeStr || '').trim();
  if (!time) time = fallbackTime;
  // Accept HH:mm or HH:mm:ss
  if (/^\d{1,2}:\d{2}$/.test(time)) {
    time = `${time}:00`;
  } else if (!/^\d{1,2}:\d{2}:\d{2}$/.test(time)) {
    time = `${fallbackTime}:00`;
  }
  // Normalize to HH:mm:ss
  const parts = time.split(':');
  const hh = String(parts[0] || '0').padStart(2, '0');
  const mm = String(parts[1] || '0').padStart(2, '0');
  const ss = String(parts[2] || '0').padStart(2, '0');
  return `${date}T${hh}:${mm}:${ss}`;
}

function extractTimeFromIso(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const m = iso.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : '';
}


// ======================================================
// CSRF TOKEN
// ======================================================

async function getCsrfToken() {

  const response = await fetch(
    `${getApiUrl()}/session/token`,
    {
      credentials: 'include',
      cache: 'no-store',
    }
  );

  if (!response.ok) {
    throw new Error(
      'Could not get CSRF token'
    );
  }

  return response.text();
}


// ======================================================
// ACTIVITY LOG
// ======================================================

async function recordActivityLog(message) {

  try {

    const csrfToken =
      await getCsrfToken();

    await fetch(
      `${getApiUrl()}/jsonapi/activity/activity`,
      {
        method: 'POST',

        credentials: 'include',

        headers: {
          'Content-Type':
            'application/vnd.api+json',

          'Accept':
            'application/vnd.api+json',

          'X-CSRF-Token':
            csrfToken
        },

        body: JSON.stringify({
          data: {
            type:
              'activity--activity',

            attributes: {
              field_activity_message:
                message,

              field_activity_output:
                message
            }
          }
        })
      }
    );

  } catch (err) {

    console.error(
      'Failed to post activity to Drupal:',
      err
    );

  }

}


// ======================================================
// MONTHS
// ======================================================

const monthNames = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC'
];

/** Extract up to 3 uppercase avatar initial badges from an RSVP user array. */
function rsvpAvatarInitials(list = []) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 3)
    .map((att) => String(att?.name || att?.username || 'U').trim().substring(0, 2).toUpperCase());
}

/** Render overlapping mini avatar circles for attendance pills. */
function renderRsvpAvatarStack(avatars = [], palette = ['#10b981', '#ef4444', '#f59e0b']) {
  if (!Array.isArray(avatars) || avatars.length === 0) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      {avatars.slice(0, 3).map((initials, idx) => (
        <div
          key={idx}
          style={{
            width: '18px',
            height: '18px',
            borderRadius: '50%',
            backgroundColor: palette[idx % palette.length],
            color: '#ffffff',
            fontSize: '8px',
            fontWeight: '800',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '1.5px solid #ffffff',
            marginLeft: idx > 0 ? '-5px' : '0',
          }}
        >
          {initials}
        </div>
      ))}
    </div>
  );
}

/** Normalize time strings like "09:30:00" or "9:30" into "HH:MM". */
function normalizeTimeHm(t) {
  const m = String(t || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Compute human-readable duration from start/end date + time values, or null if incomplete/invalid. */
function calculateEventDuration(startDate, endDate, startTime, endTime) {
  const sHm = normalizeTimeHm(startTime);
  const eHm = normalizeTimeHm(endTime);
  if (!sHm || !eHm) return null;

  const parseMins = (hm) => {
    const [h, m] = hm.split(':').map(Number);
    return h * 60 + m;
  };

  let diffMins = null;
  const effEndDate = endDate || startDate;
  if (startDate && effEndDate) {
    const startMs = new Date(`${startDate}T${sHm}:00`).getTime();
    const endMs = new Date(`${effEndDate}T${eHm}:00`).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
      diffMins = Math.round((endMs - startMs) / 60000);
    }
  } else {
    diffMins = parseMins(eHm) - parseMins(sHm);
  }

  if (diffMins === null || diffMins <= 0) return '';

  const days = Math.floor(diffMins / 1440);
  const remAfterDays = diffMins % 1440;
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;

  const parts = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? 'hr' : 'hrs'}`);
  if (mins > 0) parts.push(`${mins} ${mins === 1 ? 'min' : 'mins'}`);
  return parts.join(' ');
}

/** Suggest a default end time (+1 hr within the same day) when start time is picked first. */
function suggestDefaultEndTime(startTime) {
  const sHm = normalizeTimeHm(startTime);
  if (!sHm) return '';
  const [h, m] = sHm.split(':').map(Number);
  const nextMins = Math.min(h * 60 + m + 60, 23 * 60 + 59);
  if (nextMins <= h * 60 + m) return '';
  return `${String(Math.floor(nextMins / 60)).padStart(2, '0')}:${String(nextMins % 60).padStart(2, '0')}`;
}

/** Return an inline hint when both times are filled but end is not after start. */
function getInvalidDurationHint(startDate, endDate, startTime, endTime) {
  if (!normalizeTimeHm(startTime) || !normalizeTimeHm(endTime)) return '';
  return calculateEventDuration(startDate, endDate, startTime, endTime) === ''
    ? 'End time is before start time (check AM/PM or End date).'
    : '';
}

/** Open native browser date/time picker when clicking anywhere on the input. */
function openNativePicker(e) {
  try {
    e.currentTarget?.showPicker?.();
  } catch (_) {
    // Ignore browsers where showPicker is unavailable or already open
  }
}

function getLocalTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalNowTimeHm() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

/** Return validation error message for past-dated or inverted event schedule, or null when valid. */
function validateEventSchedule({ startDate, endDate, startTime, endTime }) {
  const today = getLocalTodayIsoDate();
  if (!startDate) return 'Start date is required.';
  if (startDate < today) {
    return 'Past-dated events cannot be scheduled. Please select today or a future date.';
  }
  const effectiveEndDate = endDate || startDate;
  if (effectiveEndDate < today) {
    return 'End date cannot be in the past.';
  }
  if (effectiveEndDate < startDate) {
    return 'End date cannot be earlier than start date.';
  }
  if (startDate === today && startTime && startTime < getLocalNowTimeHm()) {
    return 'Start time cannot be in the past for today.';
  }
  if (effectiveEndDate === startDate && startTime && endTime && endTime <= startTime) {
    return 'End time must be after start time.';
  }
  return null;
}

/** Whether an event's end date/time is already in the past. */
function isPastEvent(evt) {
  if (!evt) return false;
  const endYmd = String(evt.endDate || evt.fullDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endYmd)) return false;
  const todayYmd = getLocalTodayIsoDate();
  if (endYmd < todayYmd) return true;
  if (endYmd > todayYmd) return false;
  const endHm = /^\d{2}:\d{2}$/.test(String(evt.endTime || ''))
    ? String(evt.endTime)
    : (/^\d{2}:\d{2}$/.test(String(evt.time || '')) ? String(evt.time) : '');
  return Boolean(endHm && endHm < getLocalNowTimeHm());
}


// ======================================================
// EVENTS PAGE
// ======================================================

export default function EventsPage() {

  const {
    isMobile
  } = useResponsive();


  // ====================================================
  // EVENTS
  // ====================================================

  const [
    events,
    setEvents
  ] = useState([]);


  const [
    loading,
    setLoading
  ] = useState(true);


  const [
    searchQuery,
    setSearchQuery
  ] = useState('');


  const [
    showCreateModal,
    setShowCreateModal
  ] = useState(false);


  const [
    editingEvent,
    setEditingEvent
  ] = useState(null);

  const [
    selectedEventId,
    setSelectedEventId
  ] = useState(null);


  // ====================================================
  // EDIT STATE
  // ====================================================

  const [
    editTitle,
    setEditTitle
  ] = useState('');


  const [
    editLocation,
    setEditLocation
  ] = useState('');


  const [
    editDate,
    setEditDate
  ] = useState('');


  const [
    editEndDate,
    setEditEndDate
  ] = useState('');


  const [
    editTime,
    setEditTime
  ] = useState('');

  const [
    editEndTime,
    setEditEndTime
  ] = useState('');


  const [
    editDuration,
    setEditDuration
  ] = useState('');


  const [
    editDescription,
    setEditDescription
  ] = useState('');


  const [
    editOrganizer,
    setEditOrganizer
  ] = useState('');


  const [
    editTag,
    setEditTag
  ] = useState('');


  const [deleteConfirmEvent, setDeleteConfirmEvent] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);


  const [
    editSaving,
    setEditSaving
  ] = useState(false);

  const [
    createSaving,
    setCreateSaving
  ] = useState(false);

  const DEFAULT_EVENT_DEPARTMENTS = [
    'All Departments',
    'HR',
    'Software / IT',
    'Engineering',
    'Operations',
    'Finance & Accounts',
    'Sales',
    'Marketing',
    'Management',
  ];

  const [departmentOptions, setDepartmentOptions] = useState(DEFAULT_EVENT_DEPARTMENTS);


  const [
    selectedCalendarDate,
    setSelectedCalendarDate
  ] = useState(null);

  const [selectedCalendarMonthFilter, setSelectedCalendarMonthFilter] = useState(false);
  const [calendarPickerOpen, setCalendarPickerOpen] = useState(false);

  const [calendarCursor, setCalendarCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth() };
  });

  const shiftCalendarMonth = (delta) => {
    setCalendarCursor((prev) => {
      const next = new Date(prev.year, prev.monthIndex + delta, 1);
      return { year: next.getFullYear(), monthIndex: next.getMonth() };
    });
    setSelectedCalendarDate(null);
    setSelectedCalendarMonthFilter(true);
  };

  const [
    viewingAttendeesEvent,
    setViewingAttendeesEvent
  ] = useState(null);

  const [attendeesTab, setAttendeesTab] = useState('attending');
  const [attendeesInitialTab, setAttendeesInitialTab] = useState('attending');
  const [attendeesSearch, setAttendeesSearch] = useState('');
  const [portalUsers, setPortalUsers] = useState([]);
  const [portalUsersLoading, setPortalUsersLoading] = useState(false);

  const openAttendanceModal = (evt, initialTab = 'attending') => {
    setAttendeesInitialTab(initialTab === 'not_attending' ? 'not_attending' : 'attending');
    setViewingAttendeesEvent(evt);
  };

  const [eventTab, setEventTab] = useState('upcoming');


  // ====================================================
  // CREATE FORM STATE
  // IMPORTANT: ALL EMPTY BY DEFAULT
  // ====================================================

  const [
    newTitle,
    setNewTitle
  ] = useState('');


  const [
    newLocation,
    setNewLocation
  ] = useState('');


  const [
    newDate,
    setNewDate
  ] = useState('');


  const [
    newEndDate,
    setNewEndDate
  ] = useState('');


  const [
    newTime,
    setNewTime
  ] = useState('');
const [
  newEndTime,
  setNewEndTime
] = useState('');

  const [
    newDuration,
    setNewDuration
  ] = useState('');


  const [
    newOrganizer,
    setNewOrganizer
  ] = useState('');


  const [
    newTag,
    setNewTag
  ] = useState('');


  const [
    newDescription,
    setNewDescription
  ] = useState('');


  const [
    newImage,
    setNewImage
  ] = useState('');

  /** Auto-compute Create and Edit durations whenever date or time values change. */
  useEffect(() => {
    const computed = calculateEventDuration(newDate, newEndDate, newTime, newEndTime);
    if (computed !== null) {
      setNewDuration(computed);
    }
  }, [newDate, newEndDate, newTime, newEndTime]);

  useEffect(() => {
    if (!editingEvent) return;
    const computed = calculateEventDuration(editDate, editEndDate, editTime, editEndTime);
    if (computed !== null) {
      setEditDuration(computed);
    }
  }, [editingEvent, editDate, editEndDate, editTime, editEndTime]);

  useEffect(() => {
    if (!viewingAttendeesEvent) return;
    setAttendeesTab(attendeesInitialTab || 'attending');
    setAttendeesSearch('');
    if (portalUsers.length > 0) return;
    let active = true;
    setPortalUsersLoading(true);
    fetchMentionUsers()
      .then((list) => {
        if (active && Array.isArray(list)) {
          setPortalUsers(list);
        }
      })
      .finally(() => {
        if (active) setPortalUsersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [viewingAttendeesEvent]);

  /** Clear all create-event form fields back to defaults. */
  const resetCreateForm = () => {
    setNewTitle('');
    setNewLocation('');
    setNewDate('');
    setNewEndDate('');
    setNewTime('');
    setNewEndTime('');
    setNewDuration('');
    setNewOrganizer(currentUser.name || '');
    setNewTag('');
    setNewDescription('');
    setNewImage('');
  };


  // ====================================================
  // CURRENT USER
  // ====================================================

  const [
    currentUser,
    setCurrentUser
  ] = useState({

    name: '',

    role: 'Employee',

    initials: '??',

    avatar: null

  });


  const [
    isAdmin,
    setIsAdmin
  ] = useState(false);


  // ====================================================
  // API ENDPOINT
  // ====================================================

  const API_ENDPOINT =
    `${getApiUrl()}/events_proxy.php`;


  // ====================================================
  // LOAD CURRENT USER
  // ====================================================

  useEffect(() => {

    fetchCurrentSessionUser()

      .then((me) => {

        if (!me?.authenticated) {
          return;
        }


        setIsAdmin(
          isAdminPortalRole(
            me.role,
            me.name
          )
        );


        setCurrentUser({
          uid:
            me.uid ?? null,

          uuid:
            me.uuid || null,

          username:
            me.username ||
            me.name ||
            '',

          name:
            me.name || '',

          role:
            me.role || 'Employee',

          initials:
            me.initials ||
            (
              me.name ||
              'U'
            )
              .substring(
                0,
                2
              )
              .toUpperCase(),

          avatar:
            me.avatar || null

        });


        // Automatically use logged-in
        // user as organizer.
        setNewOrganizer(
          me.name || ''
        );

      })

      .catch((err) => {

        console.error(
          'Current user error:',
          err
        );

      });

  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/hrms-employees', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !Array.isArray(json?.data)) return;
        const seen = new Map();
        DEFAULT_EVENT_DEPARTMENTS.forEach((dept) => {
          seen.set(dept.toLowerCase(), dept);
        });
        json.data.forEach((emp) => {
          const dept = String(emp?.department || '').trim();
          if (dept && !seen.has(dept.toLowerCase())) {
            seen.set(dept.toLowerCase(), dept);
          }
        });
        const rest = Array.from(seen.values())
          .filter((d) => d.toLowerCase() !== 'all departments')
          .sort((a, b) => a.localeCompare(b));
        setDepartmentOptions(['All Departments', ...rest]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!currentUser?.uid && !currentUser?.username && !currentUser?.name) return;
    setEvents((prev) => {
      const changed = prev.some(
        (evt) =>
          Boolean(evt.going) !== isUserAttendingEvent(evt) ||
          Boolean(evt.notGoing) !== isUserNotAttendingEvent(evt)
      );
      if (!changed) {
        return prev;
      }
      return prev.map((evt) => ({
        ...evt,
        going: isUserAttendingEvent(evt),
        notGoing: isUserNotAttendingEvent(evt),
      }));
    });
  }, [currentUser?.uid, currentUser?.username, currentUser?.name, events]);


  // ====================================================
  // TOAST
  // ====================================================

  const showToast =
    (msg) => {

      if (
        /fail|error|could not/i
          .test(msg)
      ) {

        toast.error(msg);

      } else {

        toast.success(msg);

      }

    };


  // ====================================================
  // STRIP HTML
  // ====================================================

  const stripHtml =
    (html = '') =>

      String(html || '')
        .replace(
          /<[^>]+>/g,
          ' '
        )
        .replace(
          /\s+/g,
          ' '
        )
        .trim();


  // ====================================================
  // FETCH EVENTS
  // ====================================================

  const fetchEventsFromAPI =
    async () => {

      setLoading(true);


      try {

        const [res, nodeOwnerRes] =
          await Promise.all([
            fetch(
              API_ENDPOINT,
              {
                method: 'GET',

                credentials:
                  'include',

                cache:
                  'no-store',

                headers: {
                  Accept:
                    'application/json'
                }

              }
            ),
            fetch(
              `${getApiUrl()}/jsonapi/node/event?page[limit]=200`,
              {
                method: 'GET',
                credentials: 'include',
                cache: 'no-store',
                headers: { Accept: 'application/vnd.api+json' },
              }
            ).catch(() => null),
          ]);

        const ownerByUuid = {};
        if (nodeOwnerRes?.ok) {
          const ownerJson = await nodeOwnerRes.json().catch(() => null);
          (ownerJson?.data || []).forEach((n) => {
            const rel = n?.relationships?.uid?.data;
            if (n?.id && rel) {
              ownerByUuid[String(n.id).toLowerCase()] = {
                ownerUid: rel.meta?.drupal_internal__target_id ?? null,
                ownerUuid: rel.id || null,
              };
            }
          });
        }


        if (!res.ok) {

          throw new Error(
            `Failed to load events: ${res.status}`
          );

        }


        const json =
          await res.json();


        const list =
          Array.isArray(
            json.data
          )
            ? json.data
            : [];


        const mapped =
          list.map(
            (item) => {

              const attrs =
                item.attributes ||
                item ||
                {};


              const rawDate =
                attrs
                  .field_event_date
                  ?.value ||

                attrs
                  .field_event_date ||

                attrs.created ||

                item.created;


              const dateObj =
                rawDate
                  ? new Date(rawDate)
                  : new Date();


              const year =
                dateObj.getFullYear();


              const monthIndex =
                dateObj.getMonth();


              const day =
                dateObj.getDate();


              const month =
                monthNames[
                  monthIndex
                ];


              const fullDate =
                `${year}-${String(
                  monthIndex + 1
                ).padStart(
                  2,
                  '0'
                )}-${String(
                  day
                ).padStart(
                  2,
                  '0'
                )}`;


              const endRaw =
                attrs
                  .field_event_date_end
                  ?.value ||

                attrs
                  .field_event_date_end ||

                '';


              const endDate =
                endRaw
                  ? String(
                      endRaw
                    ).slice(
                      0,
                      10
                    )
                  : fullDate;


              let time =
                attrs.field_time ||
                item.time ||
                '';

              // Prefer HH:mm from datetime fields for edit form inputs.
              const startTimeHm = extractTimeFromIso(String(rawDate || ''));
              const endTimeHm = extractTimeFromIso(String(endRaw || ''));
              if (startTimeHm && (!time || String(time).includes('M'))) {
                time = startTimeHm;
              }
              if (!time && startTimeHm) {
                time = startTimeHm;
              }


              const evtKey = String(item.uuid || item.id || '').toLowerCase();
              const nodeOwner = ownerByUuid[evtKey] || {};

              return {

                id:
                  item.id ||
                  item.uuid,

                uuid:
                  item.uuid ||
                  item.id,

                ownerUid:
                  item.ownerUid ??
                  attrs.ownerUid ??
                  nodeOwner.ownerUid ??
                  null,

                ownerUuid:
                  item.ownerUuid ||
                  attrs.ownerUuid ||
                  nodeOwner.ownerUuid ||
                  null,

                ownerName:
                  item.ownerName ||
                  attrs.ownerName ||
                  '',

                nid:
                  item.nid ||
                  null,

                created:
                  attrs.created ||
                  item.created ||
                  null,

                title:
                  attrs.title ||
                  item.title ||
                  'Event',

                description:
                  stripHtml(
                    attrs.body?.value ||
                    item.description ||
                    ''
                  ),

                location:
                  attrs.field_event_location ||
                  item.location ||
                  'Virtual Room',

                month,

                day,

                dateString:
                  `${month} ${day}`,

                fullDate,

                endDate,

                duration:
                  attrs.field_duration ||
                  item.duration ||
                  calculateEventDuration(fullDate, endDate, time || startTimeHm, endTimeHm) ||
                  '',

                time:
                  time || startTimeHm || '',

                endTime:
                  endTimeHm || '',

                fullDateTime:
                  String(rawDate || ''),

                endDateTime:
                  String(endRaw || ''),

                organizer:
                  attrs.field_organizer ||
                  item.organizer ||
                  '',

                tag:
                  attrs.field_tag ||
                  item.tag ||
                  '',

                attendeeUsers: Array.isArray(item.attendees) ? item.attendees : [],

                attendees: Array.isArray(item.attendees)
                  ? item.attendees.length
                  : Number(item.attendeeCount || 0),

                notAttendeeUsers: Array.isArray(item.notAttendees) ? item.notAttendees : [],

                notAttendingCount: Array.isArray(item.notAttendees)
                  ? item.notAttendees.length
                  : Number(item.notAttendingCount || 0),

                attendeeAvatars: rsvpAvatarInitials(item.attendees),

                notAttendeeAvatars: rsvpAvatarInitials(item.notAttendees),

                going: false,
                notGoing: false,

                image:
                  attrs.field_event_image ||
                  item.imageUrl ||
                  '',

                visibility:
                  attrs.field_content_visibility ||
                  item.visibility ||
                  'public'

              };

            }
          );


        mapped.sort(
          (a, b) => {

            const ta =
              new Date(
                a.created || 0
              ).getTime() ||
              (
                a.nid ||
                0
              );


            const tb =
              new Date(
                b.created || 0
              ).getTime() ||
              (
                b.nid ||
                0
              );


            return tb - ta;

          }
        );


        setEvents(
          mapped
        );

      }

      catch (error) {

        console.error(
          'Fetch events error:',
          error
        );


        toast.error(
          error.message ||
          'Could not load events'
        );


        setEvents([]);

      }

      finally {

        setLoading(false);

      }

    };


  // ====================================================
  // LOAD EVENTS
  // ====================================================

  useEffect(() => {

    fetchEventsFromAPI();

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const qId = params.get('eventId') || params.get('id');
      if (qId) {
        setSelectedEventId(qId);
      }
    }

  }, []);

  useEffect(() => {
    if (!selectedEventId) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSelectedEventId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedEventId]);


  const isUserInEventList = (list = []) => {
    const myUid = currentUser?.uid != null ? String(currentUser.uid) : '';
    const myUsername = String(currentUser?.username || '').trim().toLowerCase();
    const myName = String(currentUser?.name || '').trim().toLowerCase();
    return list.some((att) => {
      if (myUid && att?.uid != null && String(att.uid) === myUid) return true;
      const aUser = String(att?.username || '').trim().toLowerCase();
      const aName = String(att?.name || '').trim().toLowerCase();
      return (myUsername && (aUser === myUsername || aName === myUsername)) ||
        (myName && (aUser === myName || aName === myName));
    });
  };

  const isUserAttendingEvent = (evt) =>
    isUserInEventList(Array.isArray(evt?.attendeeUsers) ? evt.attendeeUsers : []);

  const isUserNotAttendingEvent = (evt) =>
    isUserInEventList(Array.isArray(evt?.notAttendeeUsers) ? evt.notAttendeeUsers : []);

  // ====================================================
  // RSVP
  // ====================================================

  const handleToggleGoing =
    async (eventId, targetStatus = null) => {
      const targetEvt = events.find((e) => e.id === eventId);
      if (!targetEvt) return;
      if (isPastEvent(targetEvt)) {
        showToast('Attendance cannot be changed for past events.');
        return;
      }

      const wasGoing = isUserAttendingEvent(targetEvt) || Boolean(targetEvt.going);
      const nextStatus = targetStatus || (wasGoing ? 'not_attending' : 'attending');
      const isGoingNow = nextStatus === 'attending';
      const isNotGoingNow = nextStatus === 'not_attending';

      const meEntry = {
        uid: currentUser?.uid ?? null,
        username: currentUser?.username || currentUser?.name || 'User',
        name: currentUser?.name || currentUser?.username || 'User',
      };

      const isMeEntry = (a) =>
        (meEntry.uid != null && String(a?.uid) === String(meEntry.uid)) ||
        String(a?.username || '').toLowerCase() === String(meEntry.username).toLowerCase();

      const prevAtt = Array.isArray(targetEvt.attendeeUsers) ? targetEvt.attendeeUsers : [];
      const prevNotAtt = Array.isArray(targetEvt.notAttendeeUsers) ? targetEvt.notAttendeeUsers : [];

      const nextList = isGoingNow
        ? [...prevAtt.filter((a) => !isMeEntry(a)), meEntry]
        : prevAtt.filter((a) => !isMeEntry(a));
      const nextNotList = isNotGoingNow
        ? [...prevNotAtt.filter((a) => !isMeEntry(a)), meEntry]
        : prevNotAtt.filter((a) => !isMeEntry(a));

      const nextAvatars = rsvpAvatarInitials(nextList);
      const nextNotAvatars = rsvpAvatarInitials(nextNotList);

      setEvents((prev) =>
        prev.map((evt) =>
          evt.id === eventId
            ? {
                ...evt,
                going: isGoingNow,
                notGoing: isNotGoingNow,
                attendeeUsers: nextList,
                attendees: nextList.length,
                notAttendeeUsers: nextNotList,
                notAttendingCount: nextNotList.length,
                attendeeAvatars: nextAvatars,
                notAttendeeAvatars: nextNotAvatars,
              }
            : evt
        )
      );

      showToast(
        isGoingNow
          ? '✓ Attending Confirmed!'
          : 'Marked as Not Attending'
      );

      try {
        const res = await fetch(
          `${API_ENDPOINT}?action=rsvp&id=${encodeURIComponent(targetEvt.uuid || eventId)}&status=${encodeURIComponent(nextStatus)}`,
          {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              action: 'rsvp',
              id: targetEvt.uuid || eventId,
              status: nextStatus,
            }),
          }
        );
        if (res.ok) {
          const json = await res.json().catch(() => null);
          const serverAttendees = json?.data?.attendees;
          const serverNotAttendees = json?.data?.notAttendees;
          if (Array.isArray(serverAttendees)) {
            const serverAvatars = rsvpAvatarInitials(serverAttendees);
            setEvents((prev) =>
              prev.map((evt) =>
                evt.id === eventId
                  ? {
                      ...evt,
                      attendeeUsers: serverAttendees,
                      attendees: serverAttendees.length,
                      ...(Array.isArray(serverNotAttendees)
                        ? {
                            notAttendeeUsers: serverNotAttendees,
                            notAttendingCount: serverNotAttendees.length,
                            notAttendeeAvatars: rsvpAvatarInitials(serverNotAttendees),
                            notGoing: Boolean(json?.notGoing),
                          }
                        : {}),
                      attendeeAvatars: serverAvatars,
                      going: Boolean(json?.going),
                    }
                  : evt
              )
            );
          }
        }
      } catch (_) {
        /* local state updated */
      }
    };


  // ====================================================
  // FILE UPLOAD
  // ====================================================

  const handleFileUpload =
    (e) => {

      const file =
        e.target.files?.[0];


      if (!file) {
        return;
      }


      const reader =
        new FileReader();


      reader.onload =
        (uploadEvent) => {

          setNewImage(
            uploadEvent
              .target
              .result
          );


          showToast(
            `✓ Image "${file.name}" uploaded!`
          );

        };


      reader.readAsDataURL(
        file
      );

    };


  // ====================================================
  // CREATE EVENT
  // ====================================================

  const handleCreateEventSubmit =
    async (e) => {

      e.preventDefault();


      // ----------------------------------------------
      // REQUIRED TITLE
      // ----------------------------------------------

      if (
        !newTitle.trim()
      ) {

        toast.error(
          'Event title is required'
        );

        return;

      }


      // ----------------------------------------------
      // REQUIRED START DATE
      // ----------------------------------------------

      if (!newDate) {

        toast.error(
          'Start date is required'
        );

        return;

      }

      const scheduleErr = validateEventSchedule({
        startDate: newDate,
        endDate: newEndDate,
        startTime: newTime,
        endTime: newEndTime,
      });
      if (scheduleErr) {
        toast.error(scheduleErr);
        return;
      }

      if (createSaving) return;
      setCreateSaving(true);

      try {

        // IMPORTANT:
        // Do NOT use today's date automatically.
        const startDate =
          newDate;


        // End date can remain empty.
        // If empty, use the start date.
        const endDate =
          newEndDate ||
          startDate;


        // ------------------------------------------
        // PAYLOAD
        // ------------------------------------------

        const payload = {

          data: {

            type:
              'node--event',

            attributes: {

              title:
                newTitle.trim(),

              body: {

                value:
                  newDescription.trim() ||
                  'Community event meeting.',

                format:
                  'basic_html'

              },

              field_content_visibility:
                'public',

              field_event_location:
                newLocation.trim(),

              field_event_date: {

                value:
                  eventDateTimeValue(startDate, newTime, '09:00')

              },

              field_event_date_end: {

                value:
                  eventDateTimeValue(endDate, newEndTime, '17:00')

              },

              // Display helpers for overlay
              field_time:
                newTime || '09:00',

              field_duration:
                calculateEventDuration(startDate, endDate, newTime, newEndTime) ||
                newDuration,

              field_organizer:
                newOrganizer.trim(),

              field_tag:
                newTag,

              field_event_image:
                newImage || null

            }

          }

        };


        console.log(
          'CREATE EVENT PAYLOAD:',
          payload
        );


        // ------------------------------------------
        // API REQUEST
        // ------------------------------------------

        const res =
          await fetch(
            API_ENDPOINT,
            {
              method: 'POST',

              credentials:
                'include',

              headers: {

                'Content-Type':
                  'application/json',

                Accept:
                  'application/json'

              },

              body:
                JSON.stringify(
                  payload
                )

            }
          );


        const json =
          await res
            .json()
            .catch(
              () => null
            );


        if (!res.ok) {

          throw new Error(
            apiErrorMessage(
              json,
              json?.message ||
              json?.error ||
              `Server returned ${res.status}`
            )
          );

        }


        // ------------------------------------------
        // SUCCESS
        // ------------------------------------------

        toast.success(
          'Event saved successfully'
        );


        recordActivityLog(
          `New event created: "${newTitle.trim()}"`
        );


        notifyFollowers(
          'create_event_community',

          `${currentUser.name} created a new event: "${newTitle.trim()}"`
        );

        notifyMentionedUsers({
          text: `${newTitle.trim()} ${newDescription.trim()}`,
          actorName: currentUser.name,
          actorUid: currentUser.uid,
          contextLabel: `the event "${newTitle.trim()}"`,
        });


        await fetchEventsFromAPI();


        resetCreateForm();

        setShowCreateModal(
          false
        );

      }

      catch (err) {

        console.error(
          'Create event error:',
          err
        );


        toast.error(
          err.message ||
          'Could not save event'
        );

      } finally {

        setCreateSaving(false);

      }

    };


  // ====================================================
  // OPEN EDIT
  // ====================================================

  const openEditEvent =
    (eventObj) => {

      setEditingEvent(
        eventObj
      );


      setEditTitle(
        eventObj.title ||
        ''
      );


      setEditLocation(
        eventObj.location ||
        ''
      );


      setEditDate(
        eventObj.fullDate ||
        ''
      );


      setEditEndDate(
        eventObj.endDate ||
        eventObj.fullDate ||
        ''
      );


      setEditTime(
        eventObj.time ||
        extractTimeFromIso(eventObj.fullDateTime || eventObj.startIso) ||
        ''
      );

      setEditEndTime(
        eventObj.endTime ||
        extractTimeFromIso(eventObj.endDateTime || eventObj.endIso) ||
        ''
      );


      setEditDuration(
        eventObj.duration ||
        ''
      );


      setEditDescription(
        eventObj.description ||
        ''
      );


      setEditOrganizer(
        eventObj.organizer ||
        currentUser.name ||
        ''
      );


      setEditTag(
        eventObj.tag ||
        ''
      );

    };


  // ====================================================
  // UPDATE EVENT
  // ====================================================

  const handleUpdateEvent =
    async (e) => {

      e?.preventDefault();


      if (!editingEvent) {
        return;
      }


      const startDate =
        editDate ||
        editingEvent.fullDate;

      const endDate =
        editEndDate ||
        startDate;

      const scheduleErr = validateEventSchedule({
        startDate,
        endDate,
        startTime: editTime,
        endTime: editEndTime,
      });
      if (scheduleErr) {
        toast.error(scheduleErr);
        return;
      }

      setEditSaving(true);


      try {


        const eventId =
          editingEvent.uuid ||
          editingEvent.id;


        const payload = {

          data: {

            type:
              'node--event',

            id:
              eventId,

            attributes: {

              title:
                editTitle.trim() ||
                editingEvent.title,

              body: {

                value:
                  editDescription.trim() ||
                  '',

                format:
                  'basic_html'

              },

              field_content_visibility:
                'public',

              field_event_location:
                (editLocation || '')
                  .trim() ||
                'Virtual Room',

              field_event_date: {

                value:
                  eventDateTimeValue(startDate, editTime, '09:00')

              },

              field_event_date_end: {

                value:
                  eventDateTimeValue(endDate, editEndTime, '17:00')

              },

              field_time:
                editTime ||
                editingEvent.time ||
                '09:00',

              field_duration:
                calculateEventDuration(startDate, endDate, editTime, editEndTime) ||
                editDuration ||
                editingEvent.duration,

              field_organizer:
                (editOrganizer || '')
                  .trim() ||
                currentUser.name,

              field_tag:
                (editTag || '')
                  .trim()

            }

          }

        };


        const res =
          await fetch(
            `${API_ENDPOINT}?id=${encodeURIComponent(
              eventId
            )}`,
            {
              method: 'PATCH',

              credentials:
                'include',

              headers: {

                'Content-Type':
                  'application/json',

                Accept:
                  'application/json'

              },

              body:
                JSON.stringify(
                  payload
                )

            }
          );


        const json =
          await res
            .json()
            .catch(
              () => null
            );


        if (!res.ok) {

          throw new Error(
            apiErrorMessage(
              json,
              json?.message ||
              json?.error ||
              `Server returned ${res.status}`
            )
          );

        }


        toast.success(
          'Event updated'
        );


        recordActivityLog(
          `Event updated: "${editTitle.trim()}"`
        );


        setEditingEvent(
          null
        );


        await fetchEventsFromAPI();

      }

      catch (err) {

        console.error(
          'Update event error:',
          err
        );


        toast.error(
          err.message ||
          'Could not update event'
        );

      }

      finally {

        setEditSaving(false);

      }

    };


  const canManageEvent = (evt) => {
    if (!evt) return false;
    if (isAdmin) return true;
    const myUid = currentUser?.uid != null ? String(currentUser.uid) : '';
    const myUuid = String(currentUser?.uuid || '').trim().toLowerCase();
    const myName = String(currentUser?.name || '').trim().toLowerCase();
    const myUsername = String(currentUser?.username || '').trim().toLowerCase();

    const evtOwnerUid = evt.ownerUid != null ? String(evt.ownerUid) : '';
    const evtOwnerUuid = String(evt.ownerUuid || '').trim().toLowerCase();
    const evtOwnerName = String(evt.ownerName || '').trim().toLowerCase();
    const evtOrg = String(evt.organizer || '').trim().toLowerCase();

    if (myUid && evtOwnerUid && myUid === evtOwnerUid) return true;
    if (myUuid && evtOwnerUuid && myUuid === evtOwnerUuid) return true;
    if (evtOwnerName && ((myName && evtOwnerName === myName) || (myUsername && evtOwnerName === myUsername))) return true;
    if (evtOrg && ((myName && evtOrg === myName) || (myUsername && evtOrg === myUsername))) return true;
    return false;
  };

  // ====================================================
  // DELETE EVENT
  // ====================================================

  const handleDeleteEvent = (uuid) => {
    if (!uuid) return;
    const matched = events.find((e) => e.id === uuid || e.uuid === uuid);
    setDeleteConfirmEvent({
      id: uuid,
      title: matched?.title || 'this scheduled event',
    });
  };

  const confirmDeleteEvent = async () => {
    const target = deleteConfirmEvent;
    if (!target?.id || deleteBusy) return;
    const uuid = target.id;
    const evtTitle = target.title || uuid;

    setDeleteBusy(true);
    try {
      const res = await fetch(
        `${API_ENDPOINT}?id=${encodeURIComponent(uuid)}`,
        {
          method: 'DELETE',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
          },
        }
      );

      if (!res.ok && res.status !== 204) {
        const json = await res.json().catch(() => null);
        throw new Error(
          apiErrorMessage(
            json,
            json?.message || json?.error || `Delete failed (${res.status})`
          )
        );
      }

      setDeleteConfirmEvent(null);
      setEvents((prev) => prev.filter((e) => e.id !== uuid && e.uuid !== uuid));
      if (selectedEvent && (selectedEvent.id === uuid || selectedEvent.uuid === uuid)) {
        setSelectedEventId(null);
      }

      toast.success('Event deleted');
      recordActivityLog(`Event deleted: "${evtTitle}"`);
      await fetchEventsFromAPI();
    } catch (err) {
      console.error('Delete event error:', err);
      toast.error(err.message || 'Could not delete event');
    } finally {
      setDeleteBusy(false);
    }
  };


  // ====================================================
  // CALENDAR
  // ====================================================

  const MONTH_NAMES = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const getEventYearMonthDay = (evt) => {
    const ymd = String(evt?.fullDate || '').slice(0, 10);
    const match = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      return {
        year: Number(match[1]),
        monthIndex: Number(match[2]) - 1,
        day: Number(match[3]),
      };
    }
    const parsed = new Date(evt?.fullDate || Date.now());
    return {
      year: parsed.getFullYear(),
      monthIndex: parsed.getMonth(),
      day: evt?.day ?? parsed.getDate(),
    };
  };

  const calendarYear = calendarCursor.year;
  const calendarMonthIndex = calendarCursor.monthIndex;
  const calendarMonthName = MONTH_NAMES[calendarMonthIndex];

  const nowDate = new Date();
  const isCurrentCalendarMonth =
    calendarYear === nowDate.getFullYear() &&
    calendarMonthIndex === nowDate.getMonth();

  const eventYears = events
    .map((evt) => getEventYearMonthDay(evt).year)
    .filter((y) => Number.isFinite(y));
  const minCalendarYear = Math.min(nowDate.getFullYear() - 2, calendarYear, ...(eventYears.length ? eventYears : [nowDate.getFullYear()]));
  const maxCalendarYear = Math.max(nowDate.getFullYear() + 5, calendarYear, ...(eventYears.length ? eventYears : [nowDate.getFullYear()]));
  const calendarYearOptions = Array.from(
    { length: maxCalendarYear - minCalendarYear + 1 },
    (_, i) => minCalendarYear + i
  );


  const daysInMonth =
    new Date(
      calendarYear,
      calendarMonthIndex + 1,
      0
    ).getDate();


  const firstDayOfMonth =
    new Date(
      calendarYear,
      calendarMonthIndex,
      1
    ).getDay();


  const calendarDays =
    Array.from(
      {
        length:
          daysInMonth
      },
      (_, i) =>
        i + 1
    );


  const highlightedDays = Array.from(
    new Set(
      events
        .map((evt) => getEventYearMonthDay(evt))
        .filter((d) => d.monthIndex === calendarMonthIndex && d.year === calendarYear)
        .map((d) => d.day)
    )
  );


  // ====================================================
  // FILTER
  // ====================================================

  const filteredEvents =
    events.filter(
      (evt) => {

        const matchesSearch =

          evt.title
            .toLowerCase()
            .includes(
              searchQuery
                .toLowerCase()
            ) ||

          evt.location
            .toLowerCase()
            .includes(
              searchQuery
                .toLowerCase()
            ) ||

          evt.organizer
            .toLowerCase()
            .includes(
              searchQuery
                .toLowerCase()
            );


        if (!matchesSearch) {
          return false;
        }


        if (selectedCalendarDate !== null) {
          const d = getEventYearMonthDay(evt);
          if (
            d.day !== selectedCalendarDate ||
            d.monthIndex !== calendarMonthIndex ||
            d.year !== calendarYear
          ) {
            return false;
          }
        } else if (selectedCalendarMonthFilter) {
          const d = getEventYearMonthDay(evt);
          if (
            d.monthIndex !== calendarMonthIndex ||
            d.year !== calendarYear
          ) {
            return false;
          }
        }


        return true;

      }
    );

  const monthEventsCount = events.filter((evt) => {
    const d = getEventYearMonthDay(evt);
    return d.monthIndex === calendarMonthIndex && d.year === calendarYear;
  }).length;

  const upcomingEvents = filteredEvents
    .filter((evt) => !isPastEvent(evt))
    .sort((a, b) => String(a.fullDate || '').localeCompare(String(b.fullDate || '')));

  const pastEvents = filteredEvents
    .filter((evt) => isPastEvent(evt))
    .sort((a, b) => String(b.fullDate || '').localeCompare(String(a.fullDate || '')));

  const visibleEvents = selectedCalendarDate !== null
    ? [...upcomingEvents, ...pastEvents]
    : selectedCalendarMonthFilter
      ? [...upcomingEvents, ...pastEvents]
      : (eventTab === 'past' ? pastEvents : upcomingEvents);


  // ====================================================
  // RENDER
  // ====================================================

  return (

    <AppShell>

      <main
        style={{
          display:
            'flex',

          flexDirection:
            'column',

          gap:
            '20px'
        }}
      >

        {/* ================================================= */}
        {/* PAGE TITLE */}
        {/* ================================================= */}

        <div
          style={{
            display:
              'flex',

            justifyContent:
              'space-between',

            alignItems:
              'flex-start',

            flexWrap:
              'wrap',

            gap:
              '12px'
          }}
        >

          <div>

            <h1
              style={{
                fontSize:
                  '24px',

                fontWeight:
                  '800',

                color:
                  C.heading,

                margin:
                  '0 0 4px 0',

                letterSpacing:
                  '-0.5px'
              }}
            >

              Events Calendar

            </h1>


            <p
              style={{
                fontSize:
                  '13px',

                color:
                  C.muted,

                margin:
                  0
              }}
            >

              Attend Town Halls,
              Department standups,
              and Wellness training sessions.

            </p>

          </div>


          {/* ================================================= */}
          {/* SCHEDULE BUTTON */}
          {/* ================================================= */}

          <button

            onClick={() => {

              resetCreateForm();

              setShowCreateModal(
                !showCreateModal
              );

            }}

            style={{
              ...P.btn,

              padding:
                '10px 20px',

              fontSize:
                '13px',

              display:
                'flex',

              alignItems:
                'center',

              gap:
                '8px'
            }}
          >

            <span>

              {showCreateModal

                ? (
                  <>
                    <X
                      size={14}
                    />

                    {' '}
                    Close Form
                  </>
                )

                : (
                  <>
                    <Plus
                      size={16}
                    />

                    {' '}
                    Schedule Event
                  </>
                )}

            </span>

          </button>

        </div>


        {/* ================================================= */}
        {/* CREATE EVENT FORM */}
        {/* ================================================= */}

        {showCreateModal && (

          <form
            onSubmit={
              handleCreateEventSubmit
            }

            style={{
              ...P.card,

              padding:
                '24px'
            }}
          >

            <h2
              style={{
                fontSize:
                  '18px',

                fontWeight:
                  '800',

                marginBottom:
                  '16px',

                color:
                  C.heading,

                display:
                  'flex',

                alignItems:
                  'center',

                gap:
                  '8px'
              }}
            >

              <CalendarDays
                size={20}
                color="#07518a"
              />

              Schedule a New Event

            </h2>


            {/* EVENT TITLE */}

            <div
              style={{
                marginBottom:
                  '14px'
              }}
            >

              <label
                style={{
                  display:
                    'block',

                  fontSize:
                    '12px',

                  fontWeight:
                    '700',

                  color:
                    '#0f172a',

                  marginBottom:
                    '6px'
                }}
              >

                Event Title

              </label>


              <input

                type="text"

                placeholder=
                  "e.g. Global Town Hall Q3 2026"

                value={
                  newTitle
                }

                onChange={(e) =>
                  setNewTitle(
                    e.target.value
                  )
                }

                style={{
                  width:
                    '100%',

                  backgroundColor:
                    '#ffffff',

                  border:
                    '1px solid #a99fd0',

                  borderRadius:
                    '10px',

                  padding:
                    '10px 14px',

                  fontSize:
                    '13px',

                  color:
                    C.heading,

                  outline:
                    'none',

                  boxSizing:
                    'border-box'
                }}

                required

              />

            </div>


            {/* DATE / TIME / DURATION / TAG */}

            <div
              style={{
                display:
                  'grid',

                gridTemplateColumns:
                  isMobile
                    ? '1fr'
                    : '1fr 1fr 1fr 1fr',

                gap:
                  '14px',

                marginBottom:
                  '14px'
              }}
            >

              {/* START DATE */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      '12px',

                    fontWeight:
                      '700',

                    color:
                      '#0f172a',

                    marginBottom:
                      '6px'
                  }}
                >

                  From date

                </label>


                <input

                  type="date"
                  min={getLocalTodayIsoDate()}
                  onClick={openNativePicker}

                  value={
                    newDate
                  }

                  onChange={(e) => {
                    const val = e.target.value;
                    setNewDate(val);
                    const nextEnd = (!newEndDate || newEndDate < val) ? val : newEndDate;
                    if (nextEnd !== newEndDate) setNewEndDate(nextEnd);
                    const computed = calculateEventDuration(val, nextEnd, newTime, newEndTime);
                    if (computed !== null) setNewDuration(computed);
                  }}

                  style={{
                    width:
                      '100%',

                    backgroundColor:
                      '#ffffff',

                    border:
                      '1px solid #a99fd0',

                    borderRadius:
                      '10px',

                    padding:
                      '9px 14px',

                    fontSize:
                      '13px',

                    color:
                      C.heading,

                    outline:
                      'none',

                    boxSizing:
                      'border-box',

                    fontFamily:
                      'inherit'
                  }}

                  required

                />

              </div>


              {/* END DATE */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      '12px',

                    fontWeight:
                      '700',

                    color:
                      '#0f172a',

                    marginBottom:
                      '6px'
                  }}
                >

                  End date

                </label>


                <input

                  type="date"
                  min={newDate || getLocalTodayIsoDate()}
                  onClick={openNativePicker}

                  value={
                    newEndDate
                  }

                  onChange={(e) => {
                    const val = e.target.value;
                    setNewEndDate(val);
                    const computed = calculateEventDuration(newDate, val, newTime, newEndTime);
                    if (computed !== null) setNewDuration(computed);
                  }}

                  style={{
                    width:
                      '100%',

                    backgroundColor:
                      '#ffffff',

                    border:
                      '1px solid #a99fd0',

                    borderRadius:
                      '10px',

                    padding:
                      '9px 14px',

                    fontSize:
                      '13px',

                    color:
                      C.heading,

                    outline:
                      'none',

                    boxSizing:
                      'border-box',

                    fontFamily:
                      'inherit'
                  }}

                />

              </div>


              {/* TIME */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      '12px',

                    fontWeight:
                      '700',

                    color:
                      '#0f172a',

                    marginBottom:
                      '6px'
                  }}
                >

                  Start Time

                </label>


                <input

                  type="time"
                  onClick={openNativePicker}

                  value={
                    newTime
                  }

                  onChange={(e) => {
                    const val = e.target.value;
                    setNewTime(val);
                    let effEndTime = newEndTime;
                    if (!effEndTime) {
                      const suggested = suggestDefaultEndTime(val);
                      if (suggested) {
                        effEndTime = suggested;
                        setNewEndTime(suggested);
                      }
                    }
                    const computed = calculateEventDuration(newDate, newEndDate, val, effEndTime);
                    if (computed !== null) setNewDuration(computed);
                  }}

                  style={{
                    width:
                      '100%',

                    backgroundColor:
                      '#ffffff',

                    border:
                      '1px solid #a99fd0',

                    borderRadius:
                      '10px',

                    padding:
                      '10px 14px',

                    fontSize:
                      '13px',

                    color:
                      C.heading,

                    outline:
                      'none',

                    boxSizing:
                      'border-box'
                  }}

                />

              </div>
              {/* END TIME */}

<div>

  <label
    style={{
      display: 'block',
      fontSize: '12px',
      fontWeight: '700',
      color: '#0f172a',
      marginBottom: '6px'
    }}
  >
    End Time
  </label>

  <input
    type="time"
    onClick={openNativePicker}
    value={newEndTime}
    onChange={(e) => {
      const val = e.target.value;
      setNewEndTime(val);
      const computed = calculateEventDuration(newDate, newEndDate, newTime, val);
      if (computed !== null) setNewDuration(computed);
    }}
    style={{
      width: '100%',
      backgroundColor: '#ffffff',
      border: '1px solid #a99fd0',
      borderRadius: '10px',
      padding: '10px 14px',
      fontSize: '13px',
      color: C.heading,
      outline: 'none',
      boxSizing: 'border-box'
    }}
  />

</div>


              {/* DURATION */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      '12px',

                    fontWeight:
                      '700',

                    color:
                      '#0f172a',

                    marginBottom:
                      '6px'
                  }}
                >

                  Duration

                </label>


                <input

                  type="text"

                  placeholder=
                    "Auto-calculated from start & end time"

                  value={
                    newDuration
                  }

                  onChange={(e) =>
                    setNewDuration(
                      e.target.value
                    )
                  }

                  style={{
                    width:
                      '100%',

                    backgroundColor:
                      '#ffffff',

                    border:
                      '1px solid #a99fd0',

                    borderRadius:
                      '10px',

                    padding:
                      '10px 14px',

                    fontSize:
                      '13px',

                    color:
                      C.heading,

                    outline:
                      'none',

                    boxSizing:
                      'border-box'
                  }}

                />

                {(() => {
                  const hint = getInvalidDurationHint(newDate, newEndDate, newTime, newEndTime);
                  return hint ? (
                    <div style={{ fontSize: 11, color: '#b45309', marginTop: 4, fontWeight: 600 }}>
                      {hint}
                    </div>
                  ) : null;
                })()}

              </div>


              {/* TAG */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      '12px',

                    fontWeight:
                      '700',

                    color:
                      '#0f172a',

                    marginBottom:
                      '6px'
                  }}
                >

                  Department / Tag

                </label>


                <input

                  type="text"

                  list="event-departments-list"

                  placeholder=
                    "Select or type department (e.g. HR, Software / IT)"

                  value={
                    newTag
                  }

                  onChange={(e) =>
                    setNewTag(
                      e.target.value
                    )
                  }

                  style={{
                    width:
                      '100%',

                    backgroundColor:
                      '#ffffff',

                    border:
                      '1px solid #a99fd0',

                    borderRadius:
                      '10px',

                    padding:
                      '10px 14px',

                    fontSize:
                      '13px',

                    color:
                      C.heading,

                    outline:
                      'none',

                    boxSizing:
                      'border-box'
                  }}

                />

              </div>

            </div>


            {/* LOCATION + ORGANIZER */}

            <div
              style={{
                display:
                  'grid',

                gridTemplateColumns:
                  isMobile
                    ? '1fr'
                    : '1fr 1fr',

                gap:
                  '14px',

                marginBottom:
                  '14px'
              }}
            >

              {/* LOCATION */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      '12px',

                    fontWeight:
                      '700',

                    color:
                      '#0f172a',

                    marginBottom:
                      '6px'
                  }}
                >

                  Location / Room

                </label>


                <input

                  type="text"

                  placeholder=
                    "e.g. Main Conference Hall / Zoom"

                  value={
                    newLocation
                  }

                  onChange={(e) =>
                    setNewLocation(
                      e.target.value
                    )
                  }

                  style={{
                    width:
                      '100%',

                    backgroundColor:
                      '#ffffff',

                    border:
                      '1px solid #a99fd0',

                    borderRadius:
                      '10px',

                    padding:
                      '10px 14px',

                    fontSize:
                      '13px',

                    color:
                      C.heading,

                    outline:
                      'none',

                    boxSizing:
                      'border-box'
                  }}

                />

              </div>


              {/* ORGANIZER */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      '12px',

                    fontWeight:
                      '700',

                    color:
                      '#0f172a',

                    marginBottom:
                      '6px'
                  }}
                >

                  Organizer Name

                </label>


                <input

                  type="text"

                  placeholder=
                    "e.g. Amanda Brooks"

                  value={
                    newOrganizer
                  }

                  onChange={(e) =>
                    setNewOrganizer(
                      e.target.value
                    )
                  }

                  style={{
                    width:
                      '100%',

                    backgroundColor:
                      '#ffffff',

                    border:
                      '1px solid #a99fd0',

                    borderRadius:
                      '10px',

                    padding:
                      '10px 14px',

                    fontSize:
                      '13px',

                    color:
                      C.heading,

                    outline:
                      'none',

                    boxSizing:
                      'border-box'
                  }}

                />

              </div>

            </div>


            {/* DESCRIPTION */}

            <div
              style={{
                marginBottom:
                  '16px'
              }}
            >

              <label
                style={{
                  display:
                    'block',

                  fontSize:
                    '12px',

                  fontWeight:
                    '700',

                  color:
                    '#0f172a',

                  marginBottom:
                    '6px'
                }}
              >

                Event Summary & Description

              </label>


              <MentionInput

                multiline

                placeholder=
                  "Provide overview details... (type @ to mention)"

                value={
                  newDescription
                }

                onChange={(e) =>
                  setNewDescription(
                    e.target.value
                  )
                }

                rows={3}

                style={{
                  width:
                    '100%',

                  backgroundColor:
                    '#ffffff',

                  border:
                    '1px solid #a99fd0',

                  borderRadius:
                    '10px',

                  padding:
                    '10px 14px',

                  fontSize:
                    '13px',

                  color:
                    C.heading,

                  outline:
                    'none',

                  boxSizing:
                    'border-box'
                }}

              />

            </div>


            {/* IMAGE */}

            <div
              style={{
                marginBottom:
                  '20px'
              }}
            >

              <label
                style={{
                  display:
                    'block',

                  fontSize:
                    '12px',

                  fontWeight:
                    '700',

                  color:
                    '#0f172a',

                  marginBottom:
                    '6px'
                }}
              >

                Event Cover Image

              </label>


              <div
                style={{
                  display:
                    'flex',

                  gap:
                    '12px',

                  alignItems:
                    'center',

                  backgroundColor:
                    '#f8fafc',

                  padding:
                    '12px',

                  borderRadius:
                    '12px',

                  border:
                    '1px dashed #a99fd0'
                }}
              >

                <input

                  type="file"

                  accept="image/*"

                  onChange={
                    handleFileUpload
                  }

                  style={{
                    fontSize:
                      '13px',

                    color:
                      '#0f172a'
                  }}

                />


                {newImage && (

                  <img

                    src={
                      newImage
                    }

                    alt="Preview"

                    style={{
                      width:
                        '60px',

                      height:
                        '60px',

                      borderRadius:
                        '8px',

                      objectFit:
                        'cover',

                      border:
                        '1px solid #a99fd0'
                    }}

                  />

                )}

              </div>

            </div>


            {/* SUBMIT */}

            <button

              type="submit"

              disabled={createSaving}

              style={{
                ...P.btn,

                padding:
                  '10px 24px',

                fontSize:
                  '13px',

                display:
                  'flex',

                alignItems:
                  'center',

                gap:
                  '6px',

                opacity:
                  createSaving
                    ? 0.7
                    : 1,

                cursor:
                  createSaving
                    ? 'wait'
                    : 'pointer'
              }}
            >

              {createSaving ? (
                <Loader2
                  size={15}
                  style={{ animation: 'spin 1s linear infinite' }}
                />
              ) : (
                <Rocket
                  size={15}
                />
              )}

              {createSaving ? 'Scheduling…' : 'Schedule Event'}

            </button>

          </form>

        )}


        {/* ================================================= */}
        {/* CONTENT GRID */}
        {/* ================================================= */}

        <div
          style={{
            display:
              'grid',

            gridTemplateColumns:
              isMobile
                ? 'minmax(0, 1fr)'
                : 'minmax(0, 1fr) 300px',

            width:
              '100%',

            gap:
              isMobile
                ? '16px'
                : '24px',

            alignItems:
              'start'
          }}
        >

          {/* ================================================= */}
          {/* EVENTS LIST */}
          {/* ================================================= */}

          <div
            style={{
              display:
                'flex',

              flexDirection:
                'column',

              gap:
                '16px',

              minWidth:
                0,

              width:
                '100%'
            }}
          >

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h2
                  style={{
                    fontSize: '15px',
                    fontWeight: '800',
                    color: C.heading,
                    margin: 0
                  }}
                >
                  {selectedCalendarDate !== null
                    ? `Events for ${calendarMonthName} ${selectedCalendarDate}, ${calendarYear}`
                    : selectedCalendarMonthFilter
                      ? `Events for ${calendarMonthName} ${calendarYear}`
                      : (eventTab === 'past' ? 'Past Events' : 'All Upcoming Events')}
                </h2>

                {selectedCalendarDate === null && !selectedCalendarMonthFilter && (
                  <div
                    style={{
                      display: 'inline-flex',
                      backgroundColor: '#f1f5f9',
                      borderRadius: '999px',
                      padding: '3px',
                      gap: '2px',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setEventTab('upcoming')}
                      style={{
                        border: 'none',
                        borderRadius: '999px',
                        padding: '5px 12px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        backgroundColor: eventTab === 'upcoming' ? '#ffffff' : 'transparent',
                        color: eventTab === 'upcoming' ? C.primary : C.muted,
                        boxShadow: eventTab === 'upcoming' ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
                      }}
                    >
                      Upcoming ({upcomingEvents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setEventTab('past')}
                      style={{
                        border: 'none',
                        borderRadius: '999px',
                        padding: '5px 12px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        backgroundColor: eventTab === 'past' ? '#ffffff' : 'transparent',
                        color: eventTab === 'past' ? C.heading : C.muted,
                        boxShadow: eventTab === 'past' ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
                      }}
                    >
                      Past Events ({pastEvents.length})
                    </button>
                  </div>
                )}
              </div>


              {(selectedCalendarDate !== null || selectedCalendarMonthFilter) && (

                <button

                  onClick={() => {
                    setSelectedCalendarDate(null);
                    setSelectedCalendarMonthFilter(false);
                  }}

                  style={{
                    backgroundColor:
                      '#f1f5f9',

                    border:
                      'none',

                    borderRadius:
                      '12px',

                    padding:
                      '4px 12px',

                    fontSize:
                      '11px',

                    fontWeight:
                      '700',

                    color:
                      '#07518a',

                    cursor:
                      'pointer'
                  }}
                >

                  Clear Filter
                  {' '}
                  (Show All)

                </button>

              )}

            </div>


            {/* LOADING */}

            {loading ? (

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <RingLoader label="Loading events…" />

                {[1, 2, 3].map((sk) => (
                  <div
                    key={sk}
                    style={{
                      ...P.card,
                      padding: 0,
                      overflow: 'hidden',
                      display: 'flex',
                      minHeight: '140px',
                    }}
                  >
                    <div
                      style={{
                        width: isMobile ? '74px' : '92px',
                        flexShrink: 0,
                        background: 'linear-gradient(90deg, #dbeafe 25%, #eff6ff 50%, #dbeafe 75%)',
                        backgroundSize: '400px 100%',
                        animation: 'shimmer 1.4s infinite',
                      }}
                    />
                    <div style={{ flex: 1, padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ height: '16px', width: '55%', borderRadius: '6px', background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)', backgroundSize: '400px 100%', animation: 'shimmer 1.4s infinite' }} />
                      <div style={{ height: '12px', width: '82%', borderRadius: '6px', background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)', backgroundSize: '400px 100%', animation: 'shimmer 1.4s infinite' }} />
                      <div style={{ height: '12px', width: '48%', borderRadius: '6px', background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)', backgroundSize: '400px 100%', animation: 'shimmer 1.4s infinite' }} />
                      <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                        <div style={{ height: '28px', width: '92px', borderRadius: '8px', background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)', backgroundSize: '400px 100%', animation: 'shimmer 1.4s infinite' }} />
                        <div style={{ height: '28px', width: '84px', borderRadius: '8px', background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)', backgroundSize: '400px 100%', animation: 'shimmer 1.4s infinite' }} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

            ) : visibleEvents.length === 0 ? (

              <div
                style={{
                  ...P.card,

                  padding:
                    '40px',

                  textAlign:
                    'center'
                }}
              >

                <div
                  style={{
                    fontSize:
                      '40px',

                    marginBottom:
                      '12px',

                    display:
                      'flex',

                    justifyContent:
                      'center'
                  }}
                >

                  <CalendarDays
                    size={40}
                    color="#a99fd0"
                  />

                </div>


                <h3
                  style={{
                    fontSize:
                      '16px',

                    fontWeight:
                      '800',

                    color:
                      C.heading,

                    marginBottom:
                      '4px'
                  }}
                >

                  {selectedCalendarDate === null && !selectedCalendarMonthFilter && eventTab === 'past'
                    ? 'No Past Events'
                    : 'No Events Scheduled'}

                </h3>


                <p
                  style={{
                    fontSize:
                      '13px',

                    color:
                      C.muted
                  }}
                >

                  {selectedCalendarDate === null && !selectedCalendarMonthFilter && eventTab === 'past'
                    ? 'Completed events will appear here after their date passes.'
                    : 'Select another month or date on the calendar or schedule a new event.'}

                </p>

              </div>

            ) : (

              visibleEvents.map(
                (evt) => (

                  <div

                    key={
                      evt.id
                    }

                    onClick={() =>
                      setSelectedEventId(
                        evt.id
                      )
                    }

                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedEventId(evt.id);
                      }
                    }}

                    style={{
                      ...P.card,

                      display:
                        'flex',

                      flexDirection:
                        isMobile
                          ? 'column'
                          : 'row',

                      width:
                        '100%',

                      minWidth:
                        0,

                      boxSizing:
                        'border-box',

                      overflow:
                        'hidden',

                      cursor:
                        'pointer',

                      transition:
                        'transform 0.2s ease, boxShadow 0.2s ease'
                    }}
                  >

                    {/* DATE */}

                    <div
                      style={{
                        width:
                          isMobile
                            ? '100%'
                            : '84px',

                        boxSizing:
                          'border-box',

                        background:
                          G.hero,

                        color:
                          '#ffffff',

                        display:
                          'flex',

                        flexDirection:
                          isMobile
                            ? 'row'
                            : 'column',

                        alignItems:
                          'center',

                        justifyContent:
                          'center',

                        padding:
                          isMobile
                            ? '10px 16px'
                            : '16px 8px',

                        flexShrink:
                          0,

                        gap:
                          isMobile
                            ? '8px'
                            : 0
                      }}
                    >

                      <span
                        style={{
                          fontSize:
                            '11px',

                          fontWeight:
                            '800',

                          letterSpacing:
                            '1px',

                          opacity:
                            0.9
                        }}
                      >

                        {evt.month}

                      </span>


                      <span
                        style={{
                          fontSize:
                            '24px',

                          fontWeight:
                            '900',

                          lineHeight:
                            '1'
                        }}
                      >

                        {evt.day}

                      </span>

                    </div>


                    {/* EVENT CONTENT */}

                    <div
                      style={{
                        padding:
                          isMobile
                            ? '14px'
                            : '16px 20px',

                        flex:
                          1,

                        minWidth:
                          0,

                        display:
                          'flex',

                        flexDirection:
                          'column',

                        justifyContent:
                          'space-between',

                        gap:
                          '12px'
                      }}
                    >

                      <div>

                        {/* TITLE */}

                        <div
                          style={{
                            display:
                              'flex',

                            justifyContent:
                              'space-between',

                            alignItems:
                              'flex-start',

                            marginBottom:
                              '6px'
                          }}
                        >

                          <h3
                            style={{
                              fontSize:
                                '16px',

                              fontWeight:
                                '800',

                              color:
                                C.heading,

                              margin:
                                0
                            }}
                          >

                            {evt.title}

                          </h3>


                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            {evt.tag && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: '800',
                                  color: C.primary,
                                  backgroundColor: C.primarySoft,
                                  padding: '3px 8px',
                                  borderRadius: '6px',
                                }}
                              >
                                {evt.tag}
                              </span>
                            )}
                            {canManageEvent(evt) && (
                              <ActionMenu
                                ariaLabel="Event actions"
                                stopPropagation
                                onEdit={() => openEditEvent(evt)}
                                onDelete={() => handleDeleteEvent(evt.uuid || evt.id)}
                              />
                            )}
                          </div>

                        </div>


                        {/* DESCRIPTION */}

                        <div
                          style={{
                            fontSize:
                              '12px',

                            color:
                              C.muted,

                            lineHeight:
                              '1.5',

                            margin:
                              '0 0 10px 0',

                            whiteSpace:
                              'pre-wrap'
                          }}
                        >
                          {renderMentionText(String(evt.description || '').replace(/(<([^>]+)>)/gi, ''))}
                        </div>


                        {/* TIME */}

                        <div
                          style={{
                            display:
                              'flex',

                            flexWrap:
                              'wrap',

                            gap:
                              '14px',

                            fontSize:
                              '11px',

                            color:
                              C.muted,

                            fontWeight:
                              '600'
                          }}
                        >

                          {(evt.duration ||
                            evt.time) && (

                            <span
                              style={{
                                display:
                                  'flex',

                                alignItems:
                                  'center',

                                gap:
                                  '4px'
                              }}
                            >

                              <Clock
                                size={11}
                              />

                              {evt.duration}

                              {evt.duration &&
                                evt.time
                                ? ' | '
                                : ''}

                              {evt.time}

                            </span>

                          )}

                          {evt.location && (
                            <span
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              <MapPin size={11} />
                              {evt.location}
                            </span>
                          )}

                        </div>

                      </div>


                      {/* FOOTER */}

                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: '10px',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          paddingTop: '12px',
                          borderTop: '1px solid #f1f5f9',
                        }}
                      >
                        {/* ATTENDANCE STATS */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAttendanceModal(evt, 'attending');
                            }}
                            title="View attending people"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              border: '1px solid #dbeafe',
                              background: '#eff6ff',
                              borderRadius: '999px',
                              padding: '4px 10px',
                              cursor: 'pointer',
                            }}
                          >
                            {renderRsvpAvatarStack(evt.attendeeAvatars)}
                            <span style={{ fontSize: '11px', color: C.primary, fontWeight: '700' }}>
                              {evt.attendees} attending
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAttendanceModal(evt, 'not_attending');
                            }}
                            title="View not attending people"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              border: (evt.notAttendingCount || 0) > 0 ? '1px solid #fecaca' : '1px solid #e2e8f0',
                              background: (evt.notAttendingCount || 0) > 0 ? '#fef2f2' : '#f8fafc',
                              borderRadius: '999px',
                              padding: '4px 10px',
                              cursor: 'pointer',
                            }}
                          >
                            {renderRsvpAvatarStack(evt.notAttendeeAvatars, ['#dc2626', '#f59e0b', '#64748b'])}
                            <span style={{ fontSize: '11px', color: (evt.notAttendingCount || 0) > 0 ? '#b91c1c' : C.muted, fontWeight: '700' }}>
                              {evt.notAttendingCount || 0} not attending
                            </span>
                          </button>
                        </div>

                        {/* ACTIONS */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                          {isPastEvent(evt) ? (
                            <span
                              title="Attendance is locked for past events"
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                backgroundColor: '#f1f5f9',
                                color: C.muted,
                                border: '1px solid #cbd5e1',
                                borderRadius: '999px',
                                padding: '5px 12px',
                                fontSize: '11px',
                                fontWeight: '700',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                cursor: 'not-allowed',
                              }}
                            >
                              {evt.going ? <><Check size={11} /> Attended</> : 'Ended'}
                            </span>
                          ) : (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                backgroundColor: '#f1f5f9',
                                borderRadius: '999px',
                                padding: '2px',
                                border: '1px solid #e2e8f0',
                                gap: '2px',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleGoing(evt.id, 'attending')}
                                style={{
                                  backgroundColor: evt.going ? C.primary : 'transparent',
                                  color: evt.going ? '#ffffff' : C.heading,
                                  border: 'none',
                                  borderRadius: '999px',
                                  padding: '5px 12px',
                                  fontSize: '11px',
                                  fontWeight: '700',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                {evt.going && <Check size={11} />}
                                Attending
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleGoing(evt.id, 'not_attending')}
                                style={{
                                  backgroundColor: evt.notGoing ? '#dc2626' : 'transparent',
                                  color: evt.notGoing ? '#ffffff' : C.muted,
                                  border: 'none',
                                  borderRadius: '999px',
                                  padding: '5px 12px',
                                  fontSize: '11px',
                                  fontWeight: '700',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                {evt.notGoing && <Check size={11} />}
                                Not Attending
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEventId(evt.id);
                            }}
                            style={{
                              backgroundColor: '#ffffff',
                              color: C.primary,
                              border: '1px solid #cbd5e1',
                              borderRadius: '999px',
                              padding: '5px 12px',
                              fontSize: '11px',
                              fontWeight: '700',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Eye size={11} />
                            View Details
                          </button>
                        </div>

                      </div>

                    </div>


                    {/* IMAGE */}

                    {evt.image && (

                      <div
                        style={{
                          width:
                            isMobile
                              ? '100%'
                              : '160px',

                          height:
                            isMobile
                              ? '140px'
                              : '100%',

                          flexShrink:
                            0,

                          borderLeft:
                            isMobile
                              ? 'none'
                              : `1px solid ${C.border}`,

                          borderTop:
                            isMobile
                              ? `1px solid ${C.border}`
                              : 'none',

                          overflow:
                            'hidden'
                        }}
                      >

                        <img

                          src={
                            evt.image
                          }

                          alt={
                            evt.title
                          }

                          style={{
                            width:
                              '100%',

                            height:
                              '100%',

                            objectFit:
                              'cover'
                          }}

                        />

                      </div>

                    )}

                  </div>

                )
              )

            )}

          </div>


          {/* ================================================= */}
          {/* CALENDAR */}
          {/* ================================================= */}

          <div
            style={{
              ...P.card,

              width:
                '100%',

              minWidth:
                0,

              boxSizing:
                'border-box',

              padding:
                isMobile
                  ? '14px'
                  : '20px'
            }}
          >

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '16px',
              }}
            >
              <button
                type="button"
                aria-label="Choose month and year"
                onClick={() => setCalendarPickerOpen((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '15px',
                  fontWeight: 800,
                  color: C.heading,
                  backgroundColor: calendarPickerOpen ? C.primarySoft : '#f8fafc',
                  border: `1px solid ${calendarPickerOpen ? C.primary : C.borderLight}`,
                  borderRadius: '10px',
                  padding: '6px 10px',
                  cursor: 'pointer',
                  lineHeight: 1.2,
                }}
              >
                <span>{calendarPickerOpen ? calendarYear : `${calendarMonthName} ${calendarYear}`}</span>
                <ChevronDown
                  size={15}
                  style={{
                    color: calendarPickerOpen ? C.primary : C.muted,
                    transform: calendarPickerOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 0.15s ease',
                  }}
                />
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                <button
                  type="button"
                  aria-label={calendarPickerOpen ? 'Previous year' : 'Previous month'}
                  title={calendarPickerOpen ? 'Previous year' : 'Previous month'}
                  onClick={() => {
                    if (calendarPickerOpen) {
                      setCalendarCursor((prev) => ({ ...prev, year: prev.year - 1 }));
                    } else {
                      shiftCalendarMonth(-1);
                    }
                  }}
                  style={{
                    width: '28px',
                    height: '28px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '8px',
                    border: `1px solid ${C.borderLight}`,
                    backgroundColor: '#fff',
                    color: C.heading,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  aria-label={calendarPickerOpen ? 'Next year' : 'Next month'}
                  title={calendarPickerOpen ? 'Next year' : 'Next month'}
                  onClick={() => {
                    if (calendarPickerOpen) {
                      setCalendarCursor((prev) => ({ ...prev, year: prev.year + 1 }));
                    } else {
                      shiftCalendarMonth(1);
                    }
                  }}
                  style={{
                    width: '28px',
                    height: '28px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '8px',
                    border: `1px solid ${C.borderLight}`,
                    backgroundColor: '#fff',
                    color: C.heading,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>

            {calendarPickerOpen ? (
              <div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '8px',
                  }}
                >
                  {MONTH_NAMES.map((name, idx) => {
                    const monthCount = events.filter((evt) => {
                      const d = getEventYearMonthDay(evt);
                      return d.year === calendarYear && d.monthIndex === idx;
                    }).length;
                    const isActiveMonth =
                      idx === calendarMonthIndex &&
                      selectedCalendarMonthFilter &&
                      selectedCalendarDate === null;
                    const isCurrentViewing = idx === calendarMonthIndex;

                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => {
                          setCalendarCursor({ year: calendarYear, monthIndex: idx });
                          setSelectedCalendarDate(null);
                          setSelectedCalendarMonthFilter(true);
                          setCalendarPickerOpen(false);
                        }}
                        style={{
                          padding: '10px 6px',
                          borderRadius: '10px',
                          border: isActiveMonth
                            ? `1.5px solid ${C.primary}`
                            : isCurrentViewing
                              ? `1px solid ${C.primary}`
                              : `1px solid ${C.borderLight}`,
                          background: isActiveMonth
                            ? G.brand
                            : monthCount > 0
                              ? '#f8fafc'
                              : '#ffffff',
                          color: isActiveMonth ? '#ffffff' : C.heading,
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: '3px',
                        }}
                      >
                        <span>{name.slice(0, 3)}</span>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 600,
                            color: isActiveMonth
                              ? 'rgba(255,255,255,0.85)'
                              : monthCount > 0
                                ? C.primary
                                : C.faint,
                          }}
                        >
                          {monthCount > 0 ? `${monthCount} event${monthCount === 1 ? '' : 's'}` : '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {(selectedCalendarMonthFilter || selectedCalendarDate !== null || !isCurrentCalendarMonth) && (
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setCalendarCursor({ year: now.getFullYear(), monthIndex: now.getMonth() });
                      setSelectedCalendarDate(null);
                      setSelectedCalendarMonthFilter(false);
                      setCalendarPickerOpen(false);
                    }}
                    style={{
                      width: '100%',
                      marginTop: '10px',
                      padding: '7px 10px',
                      borderRadius: '8px',
                      border: `1px solid ${C.borderLight}`,
                      backgroundColor: '#f8fafc',
                      color: C.primary,
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Reset to Today (Show All)
                  </button>
                )}
              </div>
            ) : (
              <>
            {/* DAYS HEADER */}

            <div
              style={{
                display:
                  'grid',

                gridTemplateColumns:
                  'repeat(7, 1fr)',

                gap:
                  '4px',

                textAlign:
                  'center',

                fontSize:
                  '10px',

                fontWeight:
                  '700',

                color:
                  C.faint,

                marginBottom:
                  '8px'
              }}
            >

              <span>Sun</span>
              <span>Mon</span>
              <span>Tue</span>
              <span>Wed</span>
              <span>Thu</span>
              <span>Fri</span>
              <span>Sat</span>

            </div>


            {/* DAYS */}

            <div
              style={{
                display:
                  'grid',

                gridTemplateColumns:
                  'repeat(7, 1fr)',

                gap:
                  '4px',

                textAlign:
                  'center'
              }}
            >

              {Array.from({
                length:
                  firstDayOfMonth
              }).map(
                (_, i) => (

                  <div
                    key={
                      `empty-${i}`
                    }
                  />

                )
              )}


              {calendarDays.map(
                (d) => {

                  const isEventDay =
                    highlightedDays
                      .includes(d);


                  const isSelected =
                    selectedCalendarDate ===
                    d;


                  return (

                    <button

                      key={
                        d
                      }

                      onClick={() =>
                        setSelectedCalendarDate(
                          isSelected
                            ? null
                            : d
                        )
                      }

                      style={{
                        height:
                          '32px',

                        display:
                          'flex',

                        flexDirection:
                          'column',

                        alignItems:
                          'center',

                        justifyContent:
                          'center',

                        borderRadius:
                          '16px',

                        border:
                          isSelected
                            ? '2px solid #07518a'
                            : isEventDay
                              ? `1px solid ${C.border}`
                              : 'none',

                        backgroundColor:
                          isSelected
                            ? G.brand
                            : isEventDay
                              ? '#e2e8f0'
                              : 'transparent',

                        color:
                          isSelected
                            ? '#ffffff'
                            : isEventDay
                              ? '#1e293b'
                              : '#334155',

                        fontSize:
                          '11px',

                        fontWeight:
                          isEventDay ||
                          isSelected
                            ? '800'
                            : '600',

                        cursor:
                          'pointer',

                        position:
                          'relative'
                      }}
                    >

                      <span>
                        {d}
                      </span>


                      {isEventDay &&
                        !isSelected && (

                          <span
                            style={{
                              width:
                                '3px',

                              height:
                                '3px',

                              borderRadius:
                                '50%',

                              backgroundColor:
                                '#07518a',

                              marginTop:
                                '1px'
                            }}
                          />

                        )}

                    </button>

                  );

                }
              )}

            </div>
              </>
            )}


            {/* LEGEND */}

            <div
              style={{
                marginTop:
                  '16px',

                paddingTop:
                  '12px',

                borderTop:
                  '1px solid #f1f5f9',

                fontSize:
                  '10px',

                color:
                  C.muted,

                textAlign:
                  'center',

                lineHeight:
                  '1.4',

                display:
                  'flex',

                alignItems:
                  'center',

                justifyContent:
                  'center',

                gap:
                  '4px'
              }}
            >

              <Lightbulb
                size={11}
              />

              Click highlighted dates to view scheduled occurrences.

            </div>

          </div>

        </div>

      </main>


      {/* ================================================= */}
      {/* FLOATING BUTTON */}
      {/* ================================================= */}

      <button

        onClick={() =>
          setShowCreateModal(
            true
          )
        }

        aria-label=
          "Schedule new event"

        style={{
          position:
            'fixed',

          bottom:
            isMobile
              ? '84px'
              : '28px',

          right:
            isMobile
              ? '16px'
              : '28px',

          width:
            isMobile
              ? '52px'
              : '48px',

          height:
            isMobile
              ? '52px'
              : '48px',

          borderRadius:
            '50%',

          background:
            G.brand,

          color:
            '#fff',

          border:
            'none',

          fontSize:
            '24px',

          display:
            'flex',

          alignItems:
            'center',

          justifyContent:
            'center',

          cursor:
            'pointer',

          boxShadow:
            S.card,

          zIndex:
            999
        }}
      >

        <Plus
          size={24}
        />

      </button>


      {/* ================================================= */}
      {/* EVENT DETAILS MODAL */}
      {/* ================================================= */}

      {(() => {
        const selectedEvent =
          selectedEventId
            ? events.find(
                (e) =>
                  e.id === selectedEventId ||
                  e.uuid === selectedEventId
              ) || null
            : null;
        if (!selectedEvent) return null;
        const canManage = canManageEvent(selectedEvent);
        const modalNode = (
          <div
            onClick={() => setSelectedEventId(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15,23,42,0.55)',
              backdropFilter: 'blur(3px)',
              zIndex: 10000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: isMobile ? '12px' : 20,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                background: '#fff',
                borderRadius: isMobile ? 16 : 18,
                width: '100%',
                maxWidth: 620,
                maxHeight: isMobile ? 'calc(100dvh - 24px)' : '90vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 24px 48px rgba(15,23,42,0.25)',
              }}
            >
              <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', overflowX: 'hidden' }}>
              {selectedEvent.image && (
                <div style={{ position: 'relative', width: '100%', maxHeight: isMobile ? 170 : 240, overflow: 'hidden', borderBottom: `1px solid ${C.border}` }}>
                  <img
                    src={selectedEvent.image}
                    alt={selectedEvent.title}
                    style={{ width: '100%', height: isMobile ? 160 : 220, objectFit: 'cover', display: 'block' }}
                  />
                  <button
                    type="button"
                    aria-label="Close event details"
                    onClick={() => setSelectedEventId(null)}
                    style={{
                      position: 'absolute',
                      top: 10,
                      right: 10,
                      border: 'none',
                      background: 'rgba(255,255,255,0.92)',
                      color: C.heading,
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      boxShadow: '0 2px 8px rgba(15,23,42,0.2)',
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              )}

              <div style={{ padding: isMobile ? 16 : 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 10 : 14, minWidth: 0 }}>
                    <div
                      style={{
                        width: isMobile ? 48 : 56,
                        height: isMobile ? 48 : 56,
                        borderRadius: 12,
                        background: G.hero,
                        color: '#fff',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1 }}>
                        {selectedEvent.month}
                      </span>
                      <span style={{ fontSize: isMobile ? 18 : 20, fontWeight: 900, lineHeight: 1 }}>
                        {selectedEvent.day}
                      </span>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                        {selectedEvent.tag && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 800,
                              color: C.primary,
                              backgroundColor: C.primarySoft,
                              padding: '2px 8px',
                              borderRadius: 4,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <Tag size={10} />
                            {selectedEvent.tag}
                          </span>
                        )}
                        {selectedEvent.visibility && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              color: '#475569',
                              backgroundColor: '#f1f5f9',
                              padding: '2px 8px',
                              borderRadius: 4,
                              textTransform: 'capitalize',
                            }}
                          >
                            {selectedEvent.visibility}
                          </span>
                        )}
                      </div>
                      <h2 style={{ margin: 0, fontSize: isMobile ? 18 : 20, fontWeight: 800, color: C.heading, wordBreak: 'break-word' }}>
                        {selectedEvent.title}
                      </h2>
                    </div>
                  </div>

                  {!selectedEvent.image && (
                  <button
                    type="button"
                    aria-label="Close event details"
                    onClick={() => setSelectedEventId(null)}
                    style={{
                      border: 'none',
                      background: '#f1f5f9',
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <X size={16} />
                  </button>
                  )}
                </div>

                {/* META GRID */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
                    gap: 12,
                    padding: 14,
                    borderRadius: 12,
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    marginBottom: 18,
                    fontSize: 13,
                    color: '#334155',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <CalendarDays size={15} color={C.primary} style={{ marginTop: 2, flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>Date & Time</div>
                      <div style={{ fontWeight: 600 }}>
                        {selectedEvent.fullDate}
                        {selectedEvent.time ? ` at ${selectedEvent.time}` : ''}
                      </div>
                      {(selectedEvent.endDate && selectedEvent.endDate !== selectedEvent.fullDate) || selectedEvent.endTime ? (
                        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                          Ends: {selectedEvent.endDate || selectedEvent.fullDate}
                          {selectedEvent.endTime ? ` at ${selectedEvent.endTime}` : ''}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <Clock size={15} color={C.primary} style={{ marginTop: 2, flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>Duration</div>
                      <div style={{ fontWeight: 600 }}>
                        {selectedEvent.duration ||
                          calculateEventDuration(
                            selectedEvent.fullDate,
                            selectedEvent.endDate,
                            selectedEvent.time,
                            selectedEvent.endTime
                          ) ||
                          'Not specified'}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <MapPin size={15} color={C.primary} style={{ marginTop: 2, flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>Location</div>
                      <div style={{ fontWeight: 600 }}>{selectedEvent.location || 'Virtual Room'}</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <Users size={15} color={C.primary} style={{ marginTop: 2, flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>Attendance</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => openAttendanceModal(selectedEvent, 'attending')}
                          style={{
                            fontWeight: 700,
                            color: C.primary,
                            background: 'transparent',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            fontSize: 13,
                          }}
                        >
                          {selectedEvent.attendees} attending
                        </button>
                        <span style={{ color: C.muted, fontSize: 12 }}>·</span>
                        <button
                          type="button"
                          onClick={() => openAttendanceModal(selectedEvent, 'not_attending')}
                          style={{
                            fontWeight: 700,
                            color: C.muted,
                            background: 'transparent',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            fontSize: 13,
                          }}
                        >
                          {selectedEvent.notAttendingCount || 0} not attending
                        </button>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <Tag size={15} color={C.primary} style={{ marginTop: 2, flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>Department</div>
                      <div style={{ fontWeight: 600 }}>{selectedEvent.tag || 'All Departments'}</div>
                    </div>
                  </div>
                </div>

                {/* FULL DESCRIPTION */}
                <div style={{ marginBottom: 4 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: C.heading, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Event Details
                  </div>
                  <div
                    style={{
                      fontSize: 14,
                      lineHeight: 1.65,
                      color: '#334155',
                      whiteSpace: 'pre-wrap',
                      background: '#ffffff',
                      wordBreak: 'break-word',
                    }}
                  >
                    {selectedEvent.description
                      ? renderMentionText(String(selectedEvent.description).replace(/(<([^>]+)>)/gi, ''))
                      : 'No description provided for this event.'}
                  </div>
                </div>
              </div>
              </div>

              {/* PINNED MODAL ACTIONS FOOTER */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  padding: isMobile ? '12px 16px' : '14px 24px',
                  borderTop: '1px solid #e2e8f0',
                  backgroundColor: '#fafbfc',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {isPastEvent(selectedEvent) ? (
                      <span
                        title="Attendance is locked for past events"
                        style={{
                          backgroundColor: '#f1f5f9',
                          color: C.muted,
                          border: '1px solid #cbd5e1',
                          borderRadius: 16,
                          padding: '8px 16px',
                          fontSize: 12,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: 'not-allowed',
                        }}
                      >
                        {selectedEvent.going ? <><Check size={13} /> Attended</> : 'Event Ended'}
                      </span>
                    ) : (
                    <>
                    <button
                      type="button"
                      onClick={() => handleToggleGoing(selectedEvent.id, 'attending')}
                      style={{
                        backgroundColor: selectedEvent.going ? G.brand : '#f8fafc',
                        color: selectedEvent.going ? '#ffffff' : '#0f172a',
                        border: selectedEvent.going ? 'none' : '1px solid #cbd5e1',
                        borderRadius: 16,
                        padding: '8px 16px',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      {selectedEvent.going && <Check size={13} />} Attending
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleGoing(selectedEvent.id, 'not_attending')}
                      style={{
                        backgroundColor: selectedEvent.notGoing ? '#fef2f2' : '#f8fafc',
                        color: selectedEvent.notGoing ? '#b91c1c' : C.muted,
                        border: selectedEvent.notGoing ? '1px solid #fecaca' : '1px solid #cbd5e1',
                        borderRadius: 16,
                        padding: '8px 16px',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      {selectedEvent.notGoing && <Check size={13} />} Not Attending
                    </button>
                    </>
                    )}

                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEventId(null);
                            openEditEvent(selectedEvent);
                          }}
                          style={{
                            backgroundColor: '#f1f5f9',
                            border: 'none',
                            borderRadius: 12,
                            padding: '8px 12px',
                            fontSize: 12,
                            fontWeight: 700,
                            color: '#334155',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <Pencil size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleDeleteEvent(selectedEvent.uuid || selectedEvent.id);
                          }}
                          style={{
                            backgroundColor: '#fee2e2',
                            border: 'none',
                            borderRadius: 12,
                            padding: '8px 12px',
                            fontSize: 12,
                            fontWeight: 700,
                            color: '#dc2626',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedEventId(null)}
                    style={{
                      padding: '8px 16px',
                      borderRadius: 10,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#334155',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      marginLeft: 'auto',
                    }}
                  >
                    Close
                  </button>
              </div>
            </div>
          </div>
        );
        return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
      })()}

      {/* ================================================= */}
      {/* EDIT EVENT MODAL */}
      {/* ================================================= */}

      {editingEvent && (() => {
        const editModalNode = (
        <div
          style={{
            position:
              'fixed',

            inset:
              0,

            background:
              'rgba(15,23,42,0.45)',

            zIndex:
              10000,

            display:
              'flex',

            alignItems:
              'center',

            justifyContent:
              'center',

            padding:
              isMobile ? 12 : 20
          }}
        >

          <form
            onSubmit={
              handleUpdateEvent
            }

            style={{
              background:
                '#fff',

              borderRadius:
                16,

              width:
                '100%',

              maxWidth:
                560,

              maxHeight:
                isMobile ? 'calc(100dvh - 24px)' : '90vh',

              overflowY:
                'auto',

              WebkitOverflowScrolling:
                'touch',

              padding:
                isMobile ? 16 : 24,

              boxShadow:
                '0 20px 40px rgba(0,0,0,0.15)'
            }}
          >

            <div
              style={{
                display:
                  'flex',

                justifyContent:
                  'space-between',

                alignItems:
                  'center',

                marginBottom:
                  16
              }}
            >

              <h3
                style={{
                  margin:
                    0,

                  fontSize:
                    18,

                  fontWeight:
                    800,

                  color:
                    C.heading
                }}
              >

                Edit Event

              </h3>


              <button

                type="button"

                onClick={() =>
                  setEditingEvent(
                    null
                  )
                }

                style={{
                  border:
                    'none',

                  background:
                    'transparent',

                  cursor:
                    'pointer'
                }}
              >

                <X
                  size={18}
                />

              </button>

            </div>


            <div
              style={{
                display:
                  'flex',

                flexDirection:
                  'column',

                gap:
                  12
              }}
            >

              {/* TITLE */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      12,

                    fontWeight:
                      700,

                    marginBottom:
                      4
                  }}
                >

                  Title

                </label>


                <input

                  required

                  value={
                    editTitle
                  }

                  onChange={(e) =>
                    setEditTitle(
                      e.target.value
                    )
                  }

                  style={{
                    width:
                      '100%',

                    padding:
                      '10px 12px',

                    borderRadius:
                      8,

                    border:
                      '1px solid #a99fd0',

                    boxSizing:
                      'border-box'
                  }}

                />

              </div>


              {/* DESCRIPTION */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      12,

                    fontWeight:
                      700,

                    marginBottom:
                      4
                  }}
                >

                  Description

                </label>


                <MentionInput

                  multiline

                  value={
                    editDescription
                  }

                  onChange={(e) =>
                    setEditDescription(
                      e.target.value
                    )
                  }

                  rows={3}

                  style={{
                    width:
                      '100%',

                    padding:
                      '10px 12px',

                    borderRadius:
                      8,

                    border:
                      '1px solid #a99fd0',

                    boxSizing:
                      'border-box'
                  }}

                />

              </div>


              {/* LOCATION */}

              <div>

                <label
                  style={{
                    display:
                      'block',

                    fontSize:
                      12,

                    fontWeight:
                      700,

                    marginBottom:
                      4
                  }}
                >

                  Location

                </label>


                <input

                  value={
                    editLocation
                  }

                  onChange={(e) =>
                    setEditLocation(
                      e.target.value
                    )
                  }

                  style={{
                    width:
                      '100%',

                    padding:
                      '10px 12px',

                    borderRadius:
                      8,

                    border:
                      '1px solid #a99fd0',

                    boxSizing:
                      'border-box'
                  }}

                />

              </div>


              {/* DATES */}

              <div
                style={{
                  display:
                    'grid',

                  gridTemplateColumns:
                    '1fr 1fr',

                  gap:
                    12
                }}
              >

                <div>

                  <label
                    style={{
                      display:
                        'block',

                      fontSize:
                        12,

                      fontWeight:
                        700,

                      marginBottom:
                        4
                    }}
                  >

                    Start date

                  </label>


                  <input

                    type="date"
                    min={getLocalTodayIsoDate()}
                    onClick={openNativePicker}

                    value={
                      editDate
                    }

                    onChange={(e) => {
                      const val = e.target.value;
                      setEditDate(val);
                      const computed = calculateEventDuration(val, editEndDate, editTime, editEndTime);
                      if (computed !== null) setEditDuration(computed);
                    }}

                    style={{
                      width:
                        '100%',

                      padding:
                        '10px 12px',

                      borderRadius:
                        8,

                      border:
                        '1px solid #a99fd0',

                      boxSizing:
                        'border-box'
                    }}

                  />

                </div>


                <div>

                  <label
                    style={{
                      display:
                        'block',

                      fontSize:
                        12,

                      fontWeight:
                        700,

                      marginBottom:
                        4
                    }}
                  >

                    End date

                  </label>


                  <input

                    type="date"
                    min={editDate || getLocalTodayIsoDate()}
                    onClick={openNativePicker}

                    value={
                      editEndDate
                    }

                    onChange={(e) => {
                      const val = e.target.value;
                      setEditEndDate(val);
                      const computed = calculateEventDuration(editDate, val, editTime, editEndTime);
                      if (computed !== null) setEditDuration(computed);
                    }}

                    style={{
                      width:
                        '100%',

                      padding:
                        '10px 12px',

                      borderRadius:
                        8,

                      border:
                        '1px solid #a99fd0',

                      boxSizing:
                        'border-box'
                    }}

                  />

                </div>

              </div>


              {/* TIME + DURATION */}

              <div
                style={{
                  display:
                    'grid',

                  gridTemplateColumns:
                    '1fr 1fr 1fr',

                  gap:
                    12
                }}
              >

                <div>

                  <label
                    style={{
                      display:
                        'block',

                      fontSize:
                        12,

                      fontWeight:
                        700,

                      marginBottom:
                        4
                    }}
                  >

                    Start time

                  </label>


                  <input

                    type="time"
                    onClick={openNativePicker}

                    value={
                      editTime
                    }

                    onChange={(e) => {
                      const val = e.target.value;
                      setEditTime(val);
                      const computed = calculateEventDuration(editDate, editEndDate, val, editEndTime);
                      if (computed !== null) setEditDuration(computed);
                    }}

                    style={{
                      width:
                        '100%',

                      padding:
                        '10px 12px',

                      borderRadius:
                        8,

                      border:
                        '1px solid #a99fd0',

                      boxSizing:
                        'border-box'
                    }}

                  />

                </div>

                <div>

                  <label
                    style={{
                      display:
                        'block',

                      fontSize:
                        12,

                      fontWeight:
                        700,

                      marginBottom:
                        4
                    }}
                  >

                    End time

                  </label>


                  <input

                    type="time"
                    onClick={openNativePicker}

                    value={
                      editEndTime
                    }

                    onChange={(e) => {
                      const val = e.target.value;
                      setEditEndTime(val);
                      const computed = calculateEventDuration(editDate, editEndDate, editTime, val);
                      if (computed !== null) setEditDuration(computed);
                    }}

                    style={{
                      width:
                        '100%',

                      padding:
                        '10px 12px',

                      borderRadius:
                        8,

                      border:
                        '1px solid #a99fd0',

                      boxSizing:
                        'border-box'
                    }}

                  />

                </div>


                <div>

                  <label
                    style={{
                      display:
                        'block',

                      fontSize:
                        12,

                      fontWeight:
                        700,

                      marginBottom:
                        4
                    }}
                  >

                    Duration

                  </label>


                  <input

                    value={
                      editDuration
                    }

                    onChange={(e) =>
                      setEditDuration(
                        e.target.value
                      )
                    }

                    style={{
                      width:
                        '100%',

                      padding:
                        '10px 12px',

                      borderRadius:
                        8,

                      border:
                        '1px solid #a99fd0',

                      boxSizing:
                        'border-box'
                    }}

                  />

                  {(() => {
                    const hint = getInvalidDurationHint(editDate, editEndDate, editTime, editEndTime);
                    return hint ? (
                      <div style={{ fontSize: 11, color: '#b45309', marginTop: 4, fontWeight: 600 }}>
                        {hint}
                      </div>
                    ) : null;
                  })()}

                </div>

              </div>


              {/* DEPARTMENT / TAG + ORGANIZER */}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
                  gap: 12,
                }}
              >

                <div>

                  <label
                    style={{
                      display:
                        'block',

                      fontSize:
                        12,

                      fontWeight:
                        700,

                      marginBottom:
                        4
                    }}
                  >

                    Department / Tag

                  </label>


                  <input

                    type="text"

                    list="event-departments-list"

                    placeholder="Select or type department"

                    value={
                      editTag
                    }

                    onChange={(e) =>
                      setEditTag(
                        e.target.value
                      )
                    }

                    style={{
                      width:
                        '100%',

                      padding:
                        '10px 12px',

                      borderRadius:
                        8,

                      border:
                        '1px solid #a99fd0',

                      boxSizing:
                        'border-box'
                    }}

                  />

                </div>


                <div>

                  <label
                    style={{
                      display:
                        'block',

                      fontSize:
                        12,

                      fontWeight:
                        700,

                      marginBottom:
                        4
                    }}
                  >

                    Organizer

                  </label>


                  <input

                    value={
                      editOrganizer
                    }

                    onChange={(e) =>
                      setEditOrganizer(
                        e.target.value
                      )
                    }

                    style={{
                      width:
                        '100%',

                      padding:
                        '10px 12px',

                      borderRadius:
                        8,

                      border:
                        '1px solid #a99fd0',

                      boxSizing:
                        'border-box'
                    }}

                  />

                </div>

              </div>

            </div>


            {/* ACTIONS */}

            <div
              style={{
                display:
                  'flex',

                justifyContent:
                  'flex-end',

                gap:
                  10,

                marginTop:
                  20
              }}
            >

              <button

                type="button"

                onClick={() =>
                  setEditingEvent(
                    null
                  )
                }

                style={{
                  padding:
                    '10px 16px',

                  borderRadius:
                    8,

                  border:
                    '1px solid #cbd5e1',

                  background:
                    '#fff',

                  cursor:
                    'pointer'
                }}
              >

                Cancel

              </button>


              <button

                type="submit"

                disabled={
                  editSaving
                }

                style={{
                  padding:
                    '10px 16px',

                  borderRadius:
                    8,

                  border:
                    'none',

                  background:
                    G.brand,

                  color:
                    '#fff',

                  fontWeight:
                    700,

                  display:
                    'inline-flex',

                  alignItems:
                    'center',

                  gap:
                    '6px',

                  opacity:
                    editSaving
                      ? 0.7
                      : 1,

                  cursor:
                    editSaving
                      ? 'wait'
                      : 'pointer'
                }}
              >

                {editSaving && (
                  <Loader2
                    size={15}
                    style={{ animation: 'spin 1s linear infinite' }}
                  />
                )}

                {editSaving
                  ? 'Saving…'
                  : 'Save Changes'}

              </button>

            </div>

          </form>

        </div>
        );
        return typeof document !== 'undefined' ? createPortal(editModalNode, document.body) : editModalNode;
      })()}

      {viewingAttendeesEvent && (() => {
        const latest = events.find((e) => e.id === viewingAttendeesEvent.id) || viewingAttendeesEvent;
        const rawAttending = Array.isArray(latest.attendeeUsers) ? latest.attendeeUsers : [];
        const rawNotAttending = Array.isArray(latest.notAttendeeUsers) ? latest.notAttendeeUsers : [];

        const matchesAttendee = (user, att) => {
          const uUid = user?.uid != null ? String(user.uid).trim() : '';
          const aUid = att?.uid != null ? String(att.uid).trim() : '';
          if (uUid && aUid && uUid !== '0' && uUid === aUid) return true;
          const uNames = [user?.username, user?.displayName, user?.name]
            .filter(Boolean)
            .map((v) => String(v).trim().toLowerCase());
          const aNames = [att?.username, att?.name]
            .filter(Boolean)
            .map((v) => String(v).trim().toLowerCase());
          return uNames.some((n) => aNames.includes(n));
        };

        const mapRsvpList = (items) =>
          items.map((att) => {
            const matchedUser = portalUsers.find((u) => matchesAttendee(u, att));
            const display = att?.name || matchedUser?.displayName || att?.username || 'Member';
            const handle = att?.username || matchedUser?.username || att?.name || '';
            return {
              uid: att?.uid ?? matchedUser?.uid ?? null,
              username: handle,
              name: display,
              avatar: matchedUser?.avatar || null,
            };
          });

        const attendingList = mapRsvpList(rawAttending);
        const notAttendingList = mapRsvpList(rawNotAttending);

        const q = attendeesSearch.trim().toLowerCase();
        const activeRows = (attendeesTab === 'attending' ? attendingList : notAttendingList).filter((person) => {
          if (!q) return true;
          return (
            String(person.name || '').toLowerCase().includes(q) ||
            String(person.username || '').toLowerCase().includes(q)
          );
        });

        const attModalNode = (
          <div
            onClick={() => setViewingAttendeesEvent(null)}
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.5)',
              backdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 11000,
              padding: isMobile ? 12 : 20,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 460,
                maxHeight: isMobile ? 'calc(100dvh - 24px)' : '78vh',
                backgroundColor: '#ffffff',
                borderRadius: 16,
                boxShadow: S.cardHover,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid #e2e8f0' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.heading }}>
                    Event Attendance
                  </h3>
                  <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{latest.title}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingAttendeesEvent(null)}
                  style={{ border: 'none', backgroundColor: '#f1f5f9', borderRadius: '50%', width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted }}
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ padding: '12px 20px 10px', borderBottom: '1px solid #f1f5f9', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setAttendeesTab('attending')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: attendeesTab === 'attending' ? 'none' : '1px solid #e2e8f0',
                      backgroundColor: attendeesTab === 'attending' ? C.primary : '#f8fafc',
                      color: attendeesTab === 'attending' ? '#ffffff' : C.heading,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Attending ({attendingList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendeesTab('not_attending')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: attendeesTab === 'not_attending' ? 'none' : '1px solid #e2e8f0',
                      backgroundColor: attendeesTab === 'not_attending' ? C.primary : '#f8fafc',
                      color: attendeesTab === 'not_attending' ? '#ffffff' : C.heading,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Not Attending ({notAttendingList.length})
                  </button>
                </div>

                <div style={{ position: 'relative' }}>
                  <Search size={14} color={C.muted} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                  <input
                    type="text"
                    value={attendeesSearch}
                    onChange={(e) => setAttendeesSearch(e.target.value)}
                    placeholder="Search people..."
                    style={{
                      width: '100%',
                      padding: '8px 12px 8px 32px',
                      borderRadius: 10,
                      border: '1px solid #e2e8f0',
                      fontSize: 13,
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
                {activeRows.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '28px 12px', color: C.muted, fontSize: 13 }}>
                    {q
                      ? 'No matching people found.'
                      : attendeesTab === 'attending'
                        ? 'No one is attending yet. Click Attending to attend!'
                        : 'No one has marked Not Attending yet.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {activeRows.map((att, idx) => {
                      const display = att?.name || att?.username || 'Member';
                      const handle = att?.username || att?.name || '';
                      const initials = display.trim().substring(0, 2).toUpperCase();
                      const isAtt = attendeesTab === 'attending';
                      return (
                        <a
                          key={`${handle}-${idx}`}
                          href={`/profile?username=${encodeURIComponent(handle)}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '8px 10px',
                            borderRadius: 12,
                            backgroundColor: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            textDecoration: 'none',
                            color: C.heading,
                          }}
                        >
                          <div style={{ position: 'relative', width: 36, height: 36, borderRadius: '50%', background: G.brand, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13, flexShrink: 0, overflow: 'hidden' }}>
                            {initials}
                            {att.avatar && (
                              <img
                                src={att.avatar}
                                alt={display}
                                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                              />
                            )}
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {display}
                            </div>
                            {handle && (
                              <div style={{ fontSize: 12, color: C.muted }}>@{handle}</div>
                            )}
                          </div>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '3px 8px',
                              borderRadius: 999,
                              backgroundColor: isAtt ? '#ecfdf5' : '#f1f5f9',
                              color: isAtt ? '#047857' : '#64748b',
                              flexShrink: 0,
                            }}
                          >
                            {isAtt ? 'Attending' : 'Not Attending'}
                          </span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
        return typeof document !== 'undefined' ? createPortal(attModalNode, document.body) : attModalNode;
      })()}

      <datalist id="event-departments-list">
        {departmentOptions.map((dept) => (
          <option key={dept} value={dept} />
        ))}
      </datalist>

      <ConfirmDialog
        open={Boolean(deleteConfirmEvent)}
        title="Delete Event"
        message={`Are you sure you want to delete "${deleteConfirmEvent?.title || 'this scheduled event'}"? This cannot be undone.`}
        confirmLabel="Delete Event"
        busy={deleteBusy}
        onConfirm={confirmDeleteEvent}
        onCancel={() => {
          if (!deleteBusy) setDeleteConfirmEvent(null);
        }}
      />

    </AppShell>

  );

}