'use client';

import React, {
  useEffect,
  useState
} from 'react';

import { useRouter } from 'next/navigation';

import AppShell from '../../components/Appshell';

import {
  Users,
  Unlock,
  Lock,
  EyeOff,
  Settings,
  Globe,
  Sparkles,
  X,
  Trash2,
  Camera
} from 'lucide-react';

import useResponsive from '../../lib/useResponsive';

import {
  C,
  G,
  P,
  S
} from '../../lib/theme';

import {
  getApiUrl
} from '../../lib/config';

import {
  toast
} from '../../lib/toast';

import {
  fetchCurrentSessionUser
} from '../../lib/session';
import {
  fileToCompressedDataUrl
} from '../../lib/imageProcess';

import {
  canCreateCommunity
} from '../../lib/authRole';

import {
  sendNotification,
  notifyFollowers,
  resolveGroupOwnerRecipient,
  isSameNotificationUser
} from '../../lib/notifications';


// ======================================================
// API
// ======================================================

// getApiUrl() resolved per request

function getTokenUrl() {
  return `${getApiUrl()}/session/token`;
}

const REJOIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const REJOIN_KEY = 'rejoin_cooldowns';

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

function persistRejoin(groupId) {
  const map = readRejoinCooldowns();
  map[String(groupId)] = Date.now();
  writeRejoinCooldowns(map);
}


// ======================================================
// GROUP TYPES
// ======================================================

const GROUP_TYPES = {

  public: {
    label: 'Public',
    icon: 'Users',
    description:
      'Anyone can view and join.'
  },

  secret: {
    label: 'Secret',
    icon: 'EyeOff',
    description:
      'Hidden from users who are not members.'
  }

};


// ======================================================
// ICONS
// ======================================================

const TYPE_ICONS = {
  Users,
  Unlock,
  Lock,
  EyeOff,
  Settings
};


// ======================================================
// SEARCH ICON
// ======================================================

const SearchIcon = () => (

  <svg
    width={15}
    height={15}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{
      flexShrink: 0
    }}
  >

    <circle
      cx="11"
      cy="11"
      r="7"
    />

    <path
      d="m21 21-4.3-4.3"
    />

  </svg>

);


// ======================================================
// COVER GRADIENTS
// ======================================================

const coverGradients = [

  'linear-gradient(135deg, #07518a 0%, #0c66ad 100%)',

  'linear-gradient(135deg, #0ea5e9 0%, #07518a 100%)',

  'linear-gradient(135deg, #0891b2 0%, #2563eb 100%)',

  'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',

  'linear-gradient(135deg, #2563eb 0%, #07518a 100%)'

];


// ======================================================
// NORMALIZE GROUP TYPE
// ======================================================

function normalizeGroupType(type) {
  if (type && typeof type === 'object') {
    type =
      type.value ||
      type.name ||
      '';
  }

  const value = String(type || '')
    .toLowerCase()
    .trim();

  if (
    value === 'secret' ||
    value === 'secret_group'
  ) {
    return 'secret';
  }

  // public + old flexible values
  return 'public';
}

// ======================================================
// PAGE
// ======================================================

export default function GroupsPage() {

  const router =
    useRouter();

  const {
    isMobile
  } =
    useResponsive();


  // ====================================================
  // STATE
  // ====================================================

  const [
    groups,
    setGroups
  ] = useState([]);


  const [
    filteredGroups,
    setFilteredGroups
  ] = useState([]);


  const [
    loading,
    setLoading
  ] = useState(true);

  const [
    fetchError,
    setFetchError
  ] = useState(null);

  const [
    totalCount,
    setTotalCount
  ] = useState(null);


  const [
    showForm,
    setShowForm
  ] = useState(false);


  const [
    search,
    setSearch
  ] = useState('');


  // ====================================================
  // FORM
  // ====================================================
const [
  form,
  setForm
] = useState({

  name: '',

  description: '',

  type: 'public',

  profileImage: ''

});


  const [
    error,
    setError
  ] = useState('');


  const [
    submitting,
    setSubmitting
  ] = useState(false);

const [
  currentUserName,
  setCurrentUserName
] = useState('');
 const [
  currentUserUuid,
  setCurrentUserUuid
] = useState('');
 const [
  currentUserUid,
  setCurrentUserUid
] = useState(null);

  const [
    canCreate,
    setCanCreate
  ] = useState(false);


  // ====================================================
  // DELETE STATE
  // ====================================================

  const [
    deletingId,
    setDeletingId
  ] = useState(null);

const [
  requestStatus,
  setRequestStatus
] = useState({});
const [
  showAddMember,
  setShowAddMember
] = useState(false);

const [pendingLeaveGroup, setPendingLeaveGroup] = useState(null);
const [leavingGroupId, setLeavingGroupId] = useState(null);

const [
  selectedGroup,
  setSelectedGroup
] = useState(null);

const [
  memberUsername,
  setMemberUsername
] = useState('');

const [
  addingMember,
  setAddingMember
] = useState(false);
  // ====================================================
  // INITIAL LOAD
  // ====================================================

  useEffect(() => {

  fetchCurrentSessionUser()

    .then((me) => {

      console.log(
        'CURRENT USER:',
        me
      );

      if (
        me?.authenticated &&
        (
          me.username ||
          me.name
        )
      ) {

        const username =
  me.username ||
  me.name;

setCurrentUserName(
  username
);

setCurrentUserUuid(
  me.uuid || ''
);
setCurrentUserUid(
  me.uid ?? null
);

        const allowed =
          canCreateCommunity(
            me.role,
            username
          );

        setCanCreate(
          allowed
        );

        // IMPORTANT:
        // Load communities AFTER we know the user.
        fetchGroups(username);

      } else {

        fetchGroups('');

      }

    })

    .catch((err) => {

      console.error(
        'SESSION USER ERROR:',
        err
      );

      fetchGroups('');

    });

}, []);


  // ====================================================
  // SEARCH
  // ====================================================

  useEffect(() => {

    const query =
      search
        .toLowerCase()
        .trim();


    const result =
      groups.filter(
        (group) => {

          const label =
            group
              ?.attributes
              ?.label ||
            '';


          return label
            .toLowerCase()
            .includes(query);

        }
      );


    setFilteredGroups(
      result
    );

  }, [
    groups,
    search
  ]);


  // ====================================================
  // TOAST
  // ====================================================

  const showToast =
    (message) => {

      if (
        /error|fail|could not|unable|already/i
          .test(message)
      ) {

        toast.error(
          message
        );

      }

      else if (
        /created|joined|deleted|success/i
          .test(message)
      ) {

        toast.success(
          message
        );

      }

      else {

        toast.info(
          message
        );

      }

    };


  // ====================================================
  // FETCH GROUPS
  // ====================================================

 async function fetchGroups(username = '') {

    setLoading(true);
    setFetchError(null);

    try {

      const response =
        await fetch(
          `${getApiUrl()}/groups_proxy.php?username=${encodeURIComponent(username)}`,
          {
            method: 'GET',

            credentials:
              'include',

            headers: {
              Accept:
                'application/json'
            }
          }
        );


      if (!response.ok) {

        throw new Error(
          `Failed to load communities (${response.status})`
        );

      }


      const json =
        await response.json();


      console.log(
        'GROUPS API RESPONSE:',
        json
      );


      const backendGroups =
        Array.isArray(
          json.data
        )
          ? json.data
          : [];


     const normalizedGroups =
  backendGroups.map(
    (group) => {

      const backendType =
        group.groupType ||
        group?.attributes?.field_group_type?.value ||
        group?.attributes?.groupType ||
        'public';

      const normalizedType =
        normalizeGroupType(
          backendType
        );

      const ownerName =
        group?.ownerName ||
        group?.creatorName ||
        group?.attributes?.ownerName ||
        group?.attributes?.creatorName ||
        '';

      const ownerAccountName =
        group?.ownerAccountName ||
        group?.attributes?.ownerAccountName ||
        '';

      const ownerUid =
        group?.ownerUid ??
        group?.attributes?.ownerUid ??
        null;

      return {
        ...group,

        groupType:
          normalizedType,

        ownerName:
          ownerName,

        ownerAccountName:
          ownerAccountName,

        ownerUid:
          ownerUid,

        creatorName:
          ownerName
      };
    }
  );

      normalizedGroups.sort(
        (a, b) => {

          const dateA =
            new Date(
              a
                ?.attributes
                ?.created ||
              0
            ).getTime() || 0;


          const dateB =
            new Date(
              b
                ?.attributes
                ?.created ||
              0
            ).getTime() || 0;


          return dateB - dateA;

        }
      );


      setGroups(
        normalizedGroups
      );


      setFilteredGroups(
        normalizedGroups
      );

      setTotalCount(
        typeof json.meta?.count === 'number'
          ? json.meta.count
          : normalizedGroups.length
      );

    }

    catch (err) {

      console.error(
        'Error fetching groups:',
        err
      );

      setGroups([]);
      setFilteredGroups([]);
      setTotalCount(null);
      setFetchError(
        err.message ||
        'Unable to load communities.'
      );

      showToast(
        err.message ||
        'Unable to load communities.'
      );

    }

    finally {

      setLoading(false);

    }

  }


  // ====================================================
  // CSRF TOKEN
  // ====================================================

  async function getCsrfToken() {

    const response =
      await fetch(
        getTokenUrl(),
        {
          credentials:
            'include'
        }
      );


    if (!response.ok) {

      throw new Error(
        'Could not fetch CSRF token. Are you logged in?'
      );

    }


    return response.text();

  }


  // ====================================================
  // FORM CHANGE
  // ====================================================

  function handleChange(e) {

    const {
      name,
      value
    } = e.target;


    console.log(
      'FORM CHANGE:',
      name,
      value
    );


    setForm(
      (previous) => ({

        ...previous,

        [name]:
          name === 'type'
            ? normalizeGroupType(
                value
              )
            : value

      })
    );

  }

  async function handleCommunityImageSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await fileToCompressedDataUrl(file, { maxSide: 400, quality: 0.82 });
      setForm((prev) => ({ ...prev, profileImage: dataUrl }));
    } catch (err) {
      toast.error(err?.message || 'Could not load selected image.');
    }
  }


  // ====================================================
  // CREATE COMMUNITY
  // ====================================================

  async function createCommunity(e) {

    e.preventDefault();


    setError('');


    // ==================================================
    // ADMIN + EMPLOYEE ARE ALLOWED
    // ==================================================

    if (!canCreate) {

      setError(
        'You are not allowed to create communities.'
      );

      return;

    }


    if (
      !form.name.trim()
    ) {

      setError(
        'Please enter a community name.'
      );

      return;

    }


    setSubmitting(true);


    const groupType =
      normalizeGroupType(
        form.type
      );


    console.log(
      'SELECTED GROUP TYPE:',
      groupType
    );


    // ==================================================
    // CREATE PAYLOAD
    // ==================================================

    const body = {

      data: {

        type:
          'group--flexible_group',

        attributes: {

          label:
            form.name.trim(),

          groupType:
            groupType,

          field_group_description: {

            value:
              form.description || '',

            format:
              'basic_html'

          },

          profile_image:
            form.profileImage || ''

        }

      }

    };


    console.log(
      'CREATING COMMUNITY PAYLOAD:',
      JSON.stringify(
        body,
        null,
        2
      )
    );


    try {

      const csrfToken =
        await getCsrfToken();


      const response =
        await fetch(

          `${getApiUrl()}/groups_proxy.php?action=create_group&username=${encodeURIComponent(
            currentUserName
          )}`,

          {

            method:
              'POST',

            credentials:
              'include',

            headers: {

              'Content-Type':
                'application/vnd.api+json',

              Accept:
                'application/vnd.api+json',

              'X-CSRF-Token':
                csrfToken

            },

            body:
              JSON.stringify(
                body
              )

          }

        );


      const responseJson =
        await response
          .json()
          .catch(
            () => null
          );


      console.log(
        'CREATE COMMUNITY RESPONSE:',
        responseJson
      );


      if (
        !response.ok
      ) {

        const detail =
          responseJson
            ?.errors
            ?.[0]
            ?.detail ||

          responseJson
            ?.errors
            ?.[0]
            ?.title ||

          `Request failed (${response.status})`;


        throw new Error(
          detail
        );

      }


      if (
        !responseJson?.data
      ) {

        throw new Error(
          'Community was created but no data was returned.'
        );

      }


      // ==================================================
      // ADD NEW GROUP
      // ==================================================

      const createdGroup =
        responseJson.data;


      const createdType =
        normalizeGroupType(

          createdGroup
            ?.groupType ||

          createdGroup
            ?.attributes
            ?.field_group_type
            ?.value ||

          groupType

        );


      // Tag the group with the creator's username so the
      // "who can delete this" check works immediately,
      // even before the next fetchGroups() call comes back.

      const finalGroup = {

  ...createdGroup,

  groupType:
    createdType,

  ownerName:
    currentUserName,

  ownerAccountName:
    currentUserName,

  ownerUid:
    currentUserUid,

  creatorName:
    currentUserName,

  isMember: true,
  joined: true,
  member: true,
  profile_image:
    createdGroup.profile_image ||
    form.profileImage ||
    null,

  attributes: {
    ...(createdGroup.attributes || {}),

    ownerName:
      currentUserName,

    creatorName:
      currentUserName,

    isMember: true,
    joined: true,
    profile_image:
      createdGroup?.attributes?.profile_image ||
      form.profileImage ||
      null,
  }

};

      setGroups(
        (previous) => [
          finalGroup,
          ...previous
        ]
      );


      setShowForm(
        false
      );

setForm({
  name: '',
  description: '',
  type: 'public',
  profileImage: ''
});


      showToast(
        'Community created successfully!'
      );

      if (createdType !== 'secret' && createdType !== 'closed') {
        const communityTitle = createdGroup?.attributes?.label || form.name.trim();
        const actorLabel = currentUserName || 'Someone';
        notifyFollowers(
          'create_community',
          `${actorLabel} created a new community "${communityTitle}"`
        ).catch(() => {});
      }


     


    }

    catch (err) {

      console.error(
        'CREATE COMMUNITY ERROR:',
        err
      );


      setError(
        err.message ||
        'Unable to create community.'
      );

    }

    finally {

      setSubmitting(
        false
      );

    }

  }


  // ====================================================
  // CURRENT USER UUID
  // ====================================================

  async function resolveCurrentUserUuid() {

    try {

      const me =
        await fetchCurrentSessionUser();


      if (me?.uuid) {

        return me.uuid;

      }

    }

    catch (e) {

      console.error(
        'UUID SESSION ERROR:',
        e
      );

    }


    try {

      const response =
        await fetch(

          `${getApiUrl()}/jsonapi/user/user?filter[name]=${encodeURIComponent(
            currentUserName
          )}`,

          {

            credentials:
              'include',

            headers: {

              Accept:
                'application/vnd.api+json'

            }

          }

        );


      if (
        response.ok
      ) {

        const json =
          await response.json();


        return (
          json
            ?.data
            ?.[0]
            ?.id ||

          null
        );

      }

    }

    catch (e) {

      console.error(
        'UUID API ERROR:',
        e
      );

    }


    return null;

  }


  // ====================================================
  // JOIN COMMUNITY
  // ====================================================

  async function joinCommunity(
    group,
    e
  ) {

    e.stopPropagation();

    const secondsLeft = getRejoinSecondsLeft(group?.id);
    if (secondsLeft > 0) {
      showToast(
        `You left this community recently. You can rejoin in ${formatCooldown(secondsLeft)}.`
      );
      return;
    }

    showToast(
      'Joining...'
    );


    try {

      const csrfToken =
        await getCsrfToken();


      const groupType =
        normalizeGroupType(
          group.groupType
        );


      const userUuid =
        await resolveCurrentUserUuid();


      if (!userUuid) {

        showToast(
          'Could not identify current user. Please log in.'
        );

        return;

      }


      const body = {

        data: {

          type:
            'group_content--flexible_group-group_membership',

          relationships: {

            gid: {

              data: {

                type:
                  'group--flexible_group',

                id:
                  group.id

              }

            },

            entity_id: {

              data: {

                type:
                  'user--user',

                id:
                  userUuid

              }

            }

          }

        }

      };


      const response =
        await fetch(

          `${getApiUrl()}/groups_proxy.php?action=join_group`,

          {

            method:
              'POST',

            credentials:
              'include',

            headers: {

              'Content-Type':
                'application/vnd.api+json',

              Accept:
                'application/vnd.api+json',

              'X-CSRF-Token':
                csrfToken

            },

            body:
              JSON.stringify(
                body
              )

          }

        );


      if (
        response.ok
      ) {
        const resJson = await response.json().catch(() => null);
        const communityTitle = group?.attributes?.label || group?.label || 'the community';
        const ownerRecipient = await resolveGroupOwnerRecipient(group);
        const meIdentity = { uid: currentUserUid, uuid: currentUserUuid, username: currentUserName, name: currentUserName };
        const isRequest = groupType === 'closed' || groupType === 'secret' || Boolean(resJson?.pending);
        if (ownerRecipient && !isSameNotificationUser(ownerRecipient, meIdentity)) {
          await sendNotification(
            isRequest ? 'group_join_request' : 'group_member_joined',
            isRequest
              ? `${currentUserName || 'Someone'} requested to join "${communityTitle}"`
              : `${currentUserName || 'Someone'} joined "${communityTitle}"`,
            ownerRecipient.uid || ownerRecipient.username || ownerRecipient.name
          );
        }

        if (isRequest) {
          setRequestStatus((prev) => ({ ...prev, [group.id]: 'pending' }));
          showToast(
            'Request sent! Waiting for admin approval...'
          );
          setGroups((previous) =>
            previous.map((item) =>
              item.id === group.id
                ? {
                    ...item,
                    joined: false,
                    isMember: false,
                    member: false,
                    isPending: true,
                  }
                : item
            )
          );
        } else {
          showToast(
            'Joined successfully!'
          );
          setGroups((previous) =>
            previous.map((item) =>
              item.id === group.id
                ? {
                    ...item,
                    joined: true,
                    isMember: true,
                    member: true,
                    isPending: false,
                  }
                : item
            )
          );
        }

await fetchGroups(currentUserName);
      }

      else {

        const errorJson =
          await response
            .json()
            .catch(
              () => null
            );


        const detail =
          errorJson
            ?.errors
            ?.[0]
            ?.detail ||

          `Join failed (${response.status})`;


        showToast(
          detail
        );

      }

    }

    catch (err) {

      console.error(
        'JOIN COMMUNITY ERROR:',
        err
      );


      showToast(
        err.message ||
        'Unable to join community.'
      );

    }

  }


  // ====================================================
  // LEAVE / EXIT COMMUNITY
  // Any member can leave a group they have joined.
  // ====================================================
  function leaveCommunity(group, e) {
    if (e) e.stopPropagation();

    if (!group?.id) {
      showToast('Community ID is missing.');
      return;
    }

    if (!currentUserName && !currentUserUid && !currentUserUuid) {
      showToast('Current user is missing.');
      return;
    }

    setPendingLeaveGroup(group);
  }

  async function confirmLeaveCommunity() {
    const group = pendingLeaveGroup;
    if (!group?.id || leavingGroupId) return;

    const label =
      group?.attributes?.label ||
      group?.label ||
      'this community';

    setLeavingGroupId(group.id);
    try {
      const csrfToken = await getCsrfToken();

      const response = await fetch(
        `${getApiUrl()}/groups_proxy.php?action=leave_group&id=${encodeURIComponent(group.id)}&username=${encodeURIComponent(currentUserName || '')}`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-CSRF-Token': csrfToken
          },
          body: JSON.stringify({
            action: 'leave_group',
            id: group.id,
            username: currentUserName || '',
            uid: currentUserUid ?? null,
            user_uuid: currentUserUuid || ''
          })
        }
      );

      const text = await response.text();
      let result = null;
      try {
        result = JSON.parse(text);
      } catch (jsonError) {
        console.error('Invalid JSON from leave_group:', jsonError);
      }

      if (!response.ok) {
        const detail =
          result?.errors?.[0]?.detail ||
          result?.errors?.[0]?.title ||
          result?.message ||
          text ||
          `Leave failed (${response.status})`;
        throw new Error(detail);
      }

      if (result?.left !== true && result?.success !== true) {
        throw new Error(
          result?.message ||
          'Backend did not remove you from the community.'
        );
      }

      const groupTitle = result?.group_title || label;
      const ownerRecipient = await resolveGroupOwnerRecipient(group, result);
      const meIdentity = { uid: currentUserUid, uuid: currentUserUuid, username: currentUserName, name: currentUserName };
      if (ownerRecipient && !isSameNotificationUser(ownerRecipient, meIdentity)) {
        await sendNotification(
          'group_member_left',
          `${currentUserName} exited "${groupTitle}"`,
          ownerRecipient.uid || ownerRecipient.username || ownerRecipient.name
        );
      }

      const applyLeave = (item) => {
        if (item.id !== group.id) return item;
        const nextCount = typeof result?.memberCount === 'number'
          ? result.memberCount
          : Math.max(0, (Number(item.memberCount ?? item.members ?? 1) || 1) - 1);
        return {
          ...item,
          isMember: false,
          member: false,
          joined: false,
          isPending: false,
          memberCount: nextCount,
          members: nextCount,
        };
      };

      setGroups((previous) => previous.map(applyLeave));
      setFilteredGroups((previous) => previous.map(applyLeave));

      setRequestStatus((prev) => {
        if (!prev[group.id]) return prev;
        const next = { ...prev };
        delete next[group.id];
        return next;
      });

      persistRejoin(group.id);
      setPendingLeaveGroup(null);
      showToast('You left the community.');

    } catch (err) {
      console.error('LEAVE COMMUNITY ERROR:', err);
      showToast(err.message || 'Unable to leave community.');
    } finally {
      setLeavingGroupId(null);
    }
  }


  // ====================================================
  // DELETE COMMUNITY
  // Visible to: global admin, OR the employee/user
  // who originally created that specific community.
  // ====================================================
async function deleteCommunity(group, e) {
  e.preventDefault();
  e.stopPropagation();

  console.log('🔥 DELETE FUNCTION STARTED');

  const label =
    group?.attributes?.label ||
    group?.label ||
    'this community';

  console.log('DELETE GROUP:', group);
  console.log('DELETE ID:', group?.id);
  console.log('CURRENT USER:', currentUserName);

  if (!group?.id) {
    console.error('❌ GROUP ID IS MISSING');
    showToast('Community ID is missing.');
    return;
  }

  if (!currentUserName) {
    console.error('❌ USERNAME IS MISSING');
    showToast('Current user is missing.');
    return;
  }

  setDeletingId(group.id);
  showToast('Deleting...');

  try {
    const url =
      `${getApiUrl()}/groups_proxy.php` +
      `?action=delete_group` +
      `&id=${encodeURIComponent(group.id)}` +
      `&username=${encodeURIComponent(currentUserName)}`;

    console.log('🔥 DELETE URL:', url);

    const response = await fetch(url, {
      method: 'POST',

      credentials: 'include',

      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },

      body: JSON.stringify({
        action: 'delete_group',
        id: group.id,
        username: currentUserName
      })
    });

    console.log('🔥 DELETE STATUS:', response.status);

    const text = await response.text();

    console.log('🔥 DELETE RESPONSE:', text);

    let result = null;

    try {
      result = JSON.parse(text);
    } catch (jsonError) {
      console.error('❌ INVALID JSON:', jsonError);
    }

    if (!response.ok) {
      const detail =
        result?.errors?.[0]?.detail ||
        result?.errors?.[0]?.title ||
        text ||
        `Delete failed (${response.status})`;

      throw new Error(detail);
    }

    if (result?.deleted !== true) {
      throw new Error(
        result?.message ||
        'Backend did not delete the community.'
      );
    }

    console.log('✅ DELETE SUCCESS');

    setGroups(previous =>
      previous.filter(
        item => item.id !== group.id
      )
    );

    setFilteredGroups(previous =>
      previous.filter(
        item => item.id !== group.id
      )
    );

    showToast(
      'Community deleted successfully.'
    );

  } catch (err) {

    console.error(
      '❌ DELETE COMMUNITY ERROR:',
      err
    );

    showToast(
      err.message ||
      'Unable to delete community.'
    );

  } finally {

    setDeletingId(null);

  }
}


  // ====================================================
  // RENDER
  // ====================================================

  return (

    <AppShell>

      <style>{`

        .grp-card {
          transition:
            transform .18s ease,
            box-shadow .18s ease;
        }

        .grp-card:hover {
          transform:
            translateY(-4px);

          box-shadow:
            0 14px 28px
            rgba(109,40,217,0.22);
        }

        .grp-join:hover {
          background:
            #5b21b6 !important;
        }

        .grp-delete:hover {
          background:
            #dc2626 !important;
          color:
            #fff !important;
          border-color:
            #dc2626 !important;
        }

        .grp-leave:hover {
          background:
            #dc2626 !important;
          color:
            #fff !important;
          border-color:
            #dc2626 !important;
        }

        .hero-btn:hover {
          transform:
            scale(1.04);
        }

      `}</style>

      <div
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
        {/* HERO */}
        {/* ================================================= */}

        <div
          style={
            styles.heroBanner
          }
        >

          <div>

            <div
              style={{
                ...styles.heroKicker,

                display:
                  'flex',

                alignItems:
                  'center',

                gap:
                  '6px'
              }}
            >

              <Globe
                size={12}
              />

              COMMUNITIES

            </div>


            <h1
              style={
                styles.bannerHeading
              }
            >

              Discover & join communities
              that match your interests

            </h1>


            <div
              style={
                styles.heroStats
              }
            >

              <span
                style={
                  styles.statChip
                }
              >

                <Globe
                  size={12}
                />

                {loading
                  ? '…'
                  : (totalCount ?? groups.length)}

                {' '}
                Communities

              </span>

            </div>

          </div>


          {/* ================================================= */}
          {/* CREATE BUTTON */}
          {/* ADMIN + EMPLOYEE */}
          {/* ================================================= */}

          {canCreate && (

            <button
              type="button"
              className="hero-btn"

              onClick={() => {

                setError('');

                setForm({

                  name:
                    '',

                  description:
                    '',

                 
                      type: 'public'

                });

                setShowForm(
                  true
                );

              }}

              style={
                styles.heroCreateBtn
              }
            >

              + Create Community

            </button>

          )}

        </div>


        {/* ================================================= */}
        {/* SEARCH */}
        {/* ================================================= */}

        <div
          style={
            styles.toolbar
          }
        >

          <div
            style={
              styles.toolbarSearchWrap
            }
          >

            <span
              style={
                styles.searchIcon
              }
            >

              <SearchIcon />

            </span>


            <input

              value={
                search
              }

              onChange={(e) =>
                setSearch(
                  e.target.value
                )
              }

              placeholder=
                "Search communities..."

              style={
                styles.toolbarSearchInput
              }

            />

          </div>


          <span
            style={
              styles.resultCount
            }
          >

            {loading
              ? 'Loading…'
              : fetchError
                ? 'Could not load'
                : totalCount != null && totalCount !== filteredGroups.length
                  ? `${filteredGroups.length} of ${totalCount} result${totalCount === 1 ? '' : 's'}`
                  : `${filteredGroups.length} result${
                      filteredGroups.length === 1
                        ? ''
                        : 's'
                    }`}

          </span>

        </div>


        {/* ================================================= */}
        {/* GROUPS */}
        {/* ================================================= */}

        {loading ? (

          <div
            style={
              styles.loadingState
            }
          >

            Loading communities...

          </div>

        ) : fetchError ? (

          <div
            style={
              styles.emptyState
            }
          >

            <div
              style={{
                marginBottom:
                  '10px'
              }}
            >

              <Globe
                size={40}
                color={
                  C.faint
                }
              />

            </div>


            Could not load communities.
            {fetchError}

            <button
              type="button"
              onClick={() => fetchGroups(currentUserName)}
              style={{
                marginTop: '16px',
                padding: '10px 20px',
                borderRadius: '10px',
                border: 'none',
                background: C.primary,
                color: '#fff',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Retry
            </button>

          </div>

        ) : filteredGroups.length === 0 ? (

          <div
            style={
              styles.emptyState
            }
          >

            <div
              style={{
                marginBottom:
                  '10px'
              }}
            >

              <Globe
                size={40}
                color={
                  C.faint
                }
              />

            </div>


            No communities found.
            Be the first to create one!

          </div>

        ) : (

          <div
            style={{
              ...styles.grid,

              gridTemplateColumns:
                isMobile
                  ? '1fr'
                  : 'repeat(auto-fill, minmax(280px, 1fr))'
            }}
          >

            {filteredGroups.map(
              (
                group,
                index
              ) => {

                const normalizedType =
                  normalizeGroupType(

                    group.groupType ||

                    group
                      ?.attributes
                      ?.field_group_type
                      ?.value ||

                    group
                      ?.attributes
                      ?.groupType

                  );


                const typeInfo =
                  GROUP_TYPES[
                    normalizedType
                  ] ||
                    GROUP_TYPES.public;


                const TypeIcon =
                  TYPE_ICONS[
                    typeInfo.icon
                  ] ||
                  TYPE_ICONS.Users;


                const label =
                  group
                    ?.attributes
                    ?.label ||

                  group
                    ?.label ||

                  'Community';


                const meLower =
  String(
    currentUserName || ''
  )
    .trim()
    .toLowerCase();

const isGlobalAdmin =
  meLower === 'admin';

const ownerName =
  String(
    group?.ownerName ||
    group?.creatorName ||
    group?.attributes?.ownerName ||
    group?.attributes?.creatorName ||
    ''
  )
    .trim()
    .toLowerCase();

const isCreator =
  (
    currentUserUuid &&
    group?.ownerUuid &&
    String(currentUserUuid).trim() ===
    String(group.ownerUuid).trim()
  ) ||
  Boolean(
    meLower &&
    ownerName &&
    meLower === ownerName
  );


             






const isMember =
  !!(
    group.isMember ||
    group.member ||
    group.joined
  );

const isPending =
  !isMember &&
  Boolean(group.isPending || group.pending || requestStatus[group.id] === 'pending');

const showFollowing =
  isGlobalAdmin ||
  isCreator ||
  isMember;

const isLockedCommunity =
  (normalizedType === 'secret' || normalizedType === 'closed') &&
  !showFollowing;

const canDelete =
  isGlobalAdmin ||
  isCreator;

              


                const isDeletingThis =
                  deletingId ===
                  group.id;

                const handleCardOpen = () => {
                  if (!group?.id) return;
                  if (isLockedCommunity) {
                    showToast(
                      isPending
                        ? 'Your join request is pending approval.'
                        : 'Request to join and wait for approval to open this community.'
                    );
                    return;
                  }
                  router.push(`/communities/${group.id}`);
                };

                return (

                  <div
                    key={
                      group.id
                    }

                    className="grp-card"

                    role={isLockedCommunity ? undefined : 'button'}
                    tabIndex={isLockedCommunity ? undefined : 0}
                    onClick={handleCardOpen}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleCardOpen();
                      }
                    }}

                    style={{
                      ...styles.groupCard,
                      cursor: isLockedCommunity ? 'default' : 'pointer'
                    }}
                  >

                    {/* COVER */}

                    <div
                      style={{
                        ...styles.cardCover,
                        background: coverGradients[index % coverGradients.length],
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '4px 10px',
                          borderRadius: '999px',
                          backgroundColor: 'rgba(255,255,255,0.2)',
                          backdropFilter: 'blur(4px)',
                          color: '#fff',
                          fontSize: '11px',
                          fontWeight: 700,
                        }}
                      >
                        <TypeIcon size={12} />
                        {typeInfo.label}
                      </span>
                      <Users size={34} color="rgba(255,255,255,0.85)" />
                    </div>


                    {/* BODY */}

                    <div style={styles.cardBody}>

                      {/* AVATAR + STATUS ROW */}

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-end',
                          justifyContent: 'space-between',
                          gap: '10px',
                          marginBottom: '14px',
                        }}
                      >
                        <div style={styles.cardAvatar}>
                          {(group?.attributes?.profile_image || group?.profile_image) ? (
                            <img
                              src={group.attributes?.profile_image || group.profile_image}
                              alt={label}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          ) : (
                            (label.charAt(0) || 'C').toUpperCase()
                          )}
                        </div>

                        {isMember ? (
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              color: '#065f46',
                              backgroundColor: '#d1fae5',
                              padding: '4px 10px',
                              borderRadius: '999px',
                            }}
                          >
                            Member
                          </span>
                        ) : isPending ? (
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              color: '#92400e',
                              backgroundColor: '#fef3c7',
                              padding: '4px 10px',
                              borderRadius: '999px',
                            }}
                          >
                            Pending
                          </span>
                        ) : null}
                      </div>


                      {/* NAME */}

                      <h2 style={styles.communityName}>
                        {label}
                      </h2>


                      {/* DESCRIPTION */}

                      <p style={styles.description}>
                        {group?.attributes?.field_group_description?.value || typeInfo.description}
                      </p>


                      {/* BUTTON ROW */}

                      <div
                        style={
                          styles.buttonRow
                        }
                      >

                        {isMember ? (

                          <>

                          <button
                            type="button"
                            className=
                              "grp-following"

                            style={{
                              ...styles.joinBtn,

                              background:
                                '#fff',

                              color:
                                C.heading,

                              border:
                                `1.5px solid ${C.borderLight}`
                            }}

                            onClick={(
                              e
                            ) => {

                              e.stopPropagation();

                              router.push(
                                `/communities/${group.id}`
                              );

                            }}
                          >

                            Open

                          </button>

                          <button
                            type="button"
                            className="grp-leave"
                            disabled={leavingGroupId === group.id}
                            style={{
                              ...styles.leaveBtn,
                              opacity: leavingGroupId === group.id ? 0.6 : 1
                            }}
                            onClick={(e) =>
                              leaveCommunity(
                                group,
                                e
                              )
                            }
                          >
                            <X size={14} />
                            {leavingGroupId === group.id ? 'Exiting...' : 'Exit Group'}
                          </button>

                          </>

                        ) : isPending ? (

                          <button
                            type="button"
                            disabled
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              ...styles.joinBtn,
                              background: '#e2e8f0',
                              color: C.muted,
                              border: 'none',
                              cursor: 'default',
                            }}
                          >
                            Request Pending
                          </button>

                        ) : (

                          <button
                            type="button"
                            className=
                              "grp-join"

                            style={{
                              ...styles.joinBtn,

                              background:
                                G.brand,

                              color:
                                '#fff',

                              border:
                                'none'
                            }}

                            onClick={(
                              e
                            ) =>
                              joinCommunity(
                                group,
                                e
                              )
                            }
                          >

                            {(
                              normalizedType ===
                                'closed' ||

                              normalizedType ===
                                'secret'
                            )

                              ? 'Request to Join'

                              : 'Join Community'}

                          </button>

                        )}


                        {/* DELETE BUTTON (admin or creator) */}
{canDelete && (

  <>

   

    {/* DELETE BUTTON */}
    <button
      className="grp-delete"
      type="button"
      disabled={isDeletingThis}

      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();

        console.log('🔥 DELETE BUTTON CLICKED');
        console.log('GROUP ID:', group.id);

        deleteCommunity(group, e);
      }}

      style={styles.deleteBtn}
      title="Delete community"
    >

      <Trash2
        size={16}
        strokeWidth={2.2}
      />

      <span>
        {isDeletingThis
          ? 'Deleting...'
          : 'Delete'}
      </span>

    </button>

  </>

)}
                      </div>

                    </div>

                  </div>

                );

              }
            )}

          </div>

        )}
{/* ================================================= */}
{/* ADD MEMBER MODAL */}
{/* ================================================= */}

{showAddMember && selectedGroup && (

  <div
    style={styles.modalOverlay}
    onClick={() => {
      if (!addingMember) {
        setShowAddMember(false);
        setSelectedGroup(null);
        setMemberUsername('');
      }
    }}
  >

    <div
      style={styles.modalCard}
      onClick={(e) => e.stopPropagation()}
    >

      {/* HEADER */}

      <div style={styles.modalHeader}>

        <span style={styles.formTitle}>
          Add Member
        </span>

        <button
          type="button"
          style={styles.modalClose}
          disabled={addingMember}
          onClick={() => {
            setShowAddMember(false);
            setSelectedGroup(null);
            setMemberUsername('');
          }}
        >

          <X size={16} />

        </button>

      </div>


      {/* COMMUNITY NAME */}

      <div
        style={{
          marginBottom: '20px',
          color: C.muted,
          fontSize: '14px'
        }}
      >

        Add an employee to{' '}

        <strong style={{ color: C.heading }}>

          {selectedGroup?.attributes?.label ||
            selectedGroup?.label ||
            'this community'}

        </strong>

      </div>


      {/* EMPLOYEE USERNAME */}

      <label style={styles.fieldLabel}>

        Employee Username

      </label>


      <input
        type="text"

        value={memberUsername}

        onChange={(e) =>
          setMemberUsername(
            e.target.value
          )
        }

        placeholder="Enter employee username"

        style={styles.blockInput}

        disabled={addingMember}

      />


      {/* BUTTONS */}

      <div style={styles.modalActions}>

        <button
          type="button"

          style={styles.secondaryBtn}

          disabled={addingMember}

          onClick={() => {

            setShowAddMember(false);

            setSelectedGroup(null);

            setMemberUsername('');

          }}
        >

          Cancel

        </button>


        <button
          type="button"

          style={styles.primaryBtn}

          disabled={
            addingMember ||
            !memberUsername.trim()
          }

          onClick={() => {

            console.log(
              'ADD MEMBER:',
              memberUsername
            );

          }}
        >

          {addingMember
            ? 'Adding...'
            : 'Add Member'}

        </button>

      </div>

    </div>

  </div>

)}

        {/* ================================================= */}
        {/* CREATE COMMUNITY MODAL */}
        {/* ================================================= */}

        {showForm &&
          canCreate && (

          <div
            style={
              styles.modalOverlay
            }

            onClick={() =>
              setShowForm(
                false
              )
            }
          >

            <div
              style={
                styles.modalCard
              }

              onClick={(e) =>
                e.stopPropagation()
              }
            >

              {/* HEADER */}

              <div
                style={
                  styles.modalHeader
                }
              >

                <span
                  style={
                    styles.formTitle
                  }
                >

                  Create a new community

                </span>


                <button
                  type="button"

                  style={
                    styles.modalClose
                  }

                  onClick={() =>
                    setShowForm(
                      false
                    )
                  }
                >

                  <X
                    size={16}
                  />

                </button>

              </div>


              {/* ERROR */}

              {error && (

                <div
                  style={
                    styles.errorBox
                  }
                >

                  {error}

                </div>

              )}


              {/* FORM */}

              <form
                onSubmit={
                  createCommunity
                }
              >

                {/* PROFILE IMAGE */}

                <label
                  style={
                    styles.fieldLabel
                  }
                >
                  Community Profile Image
                </label>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    marginBottom: '18px',
                    padding: '12px',
                    borderRadius: '14px',
                    backgroundColor: '#f8fafc',
                    border: `1px solid ${C.border}`,
                  }}
                >
                  <div
                    style={{
                      width: '64px',
                      height: '64px',
                      borderRadius: '16px',
                      backgroundColor: '#fff',
                      border: `2px solid ${C.border}`,
                      color: C.primary,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '24px',
                      fontWeight: 800,
                      overflow: 'hidden',
                      flexShrink: 0,
                    }}
                  >
                    {form.profileImage ? (
                      <img
                        src={form.profileImage}
                        alt="Community preview"
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      (form.name.trim().charAt(0) || 'C').toUpperCase()
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '7px 14px',
                          borderRadius: '10px',
                          backgroundColor: C.primary,
                          color: '#fff',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Camera size={14} /> {form.profileImage ? 'Change Image' : 'Upload Image'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleCommunityImageSelect}
                          style={{ display: 'none' }}
                        />
                      </label>
                      {form.profileImage && (
                        <button
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, profileImage: '' }))}
                          style={{
                            padding: '7px 12px',
                            borderRadius: '10px',
                            border: '1px solid #fecaca',
                            backgroundColor: '#fff5f5',
                            color: '#b91c1c',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <span style={{ fontSize: '11px', color: C.muted }}>
                      Optional square logo or photo shown on the community card and banner.
                    </span>
                  </div>
                </div>

                {/* NAME */}

                <label
                  style={
                    styles.fieldLabel
                  }
                >

                  Community Name

                </label>


                <input

                  style={
                    styles.blockInput
                  }

                  name="name"

                  placeholder=
                    "e.g. UI/UX Designers"

                  value={
                    form.name
                  }

                  onChange={
                    handleChange
                  }

                />


                {/* GROUP TYPE */}

                <label
                  style={
                    styles.fieldLabel
                  }
                >

                  Group Type

                </label>


                <select

                  style={{
                    ...styles.blockInput,

                    appearance:
                      'auto'
                  }}

                  name="type"

                  value={
                    form.type
                  }

                  onChange={
                    handleChange
                  }

                >

                  {Object.entries(
                    GROUP_TYPES
                  ).map(
                    ([
                      key,
                      value
                    ]) => (

                      <option
                        key={
                          key
                        }

                        value={
                          key
                        }
                      >

                        {value.label}
                        {' - '}
                        {value.description}

                      </option>

                    )
                  )}

                </select>


                {/* DESCRIPTION */}

                <label
                  style={
                    styles.fieldLabel
                  }
                >

                  Description

                </label>


                <textarea

                  style={
                    styles.textarea
                  }

                  name="description"

                  placeholder=
                    "Tell people what this community is about..."

                  value={
                    form.description
                  }

                  onChange={
                    handleChange
                  }

                />


                {/* BUTTONS */}

                <div
                  style={
                    styles.modalActions
                  }
                >

                  <button
                    type="button"

                    style={
                      styles.secondaryBtn
                    }

                    onClick={() =>
                      setShowForm(
                        false
                      )
                    }
                  >

                    Cancel

                  </button>


                  <button

                    type="submit"

                    style={
                      styles.primaryBtn
                    }

                    disabled={
                      submitting
                    }
                  >

                    {submitting
                      ? 'Saving...'
                      : 'Save Community'}

                  </button>

                </div>

              </form>

            </div>

          </div>

        )}

        {/* ================================================= */}
        {/* LEAVE COMMUNITY CONFIRM MODAL */}
        {/* ================================================= */}
        {pendingLeaveGroup && (
          <div
            style={styles.modalOverlay}
            onClick={() => { if (!leavingGroupId) setPendingLeaveGroup(null); }}
          >
            <div style={styles.modalCard} onClick={(e) => e.stopPropagation()}>
              <div style={styles.modalHeader}>
                <span style={styles.formTitle}>Exit Community?</span>
                <button
                  type="button"
                  style={styles.modalClose}
                  disabled={!!leavingGroupId}
                  onClick={() => setPendingLeaveGroup(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <p style={{ margin: '0 0 20px', fontSize: '14px', color: C.muted, lineHeight: 1.5 }}>
                Leave <strong>&ldquo;{pendingLeaveGroup?.attributes?.label || pendingLeaveGroup?.label || 'this community'}&rdquo;</strong>? You&apos;ll be able to rejoin after 24 hours.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  style={styles.secondaryBtn}
                  disabled={!!leavingGroupId}
                  onClick={() => setPendingLeaveGroup(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!!leavingGroupId}
                  onClick={confirmLeaveCommunity}
                  style={{
                    ...styles.primaryBtn,
                    background: '#dc2626',
                    opacity: leavingGroupId ? 0.6 : 1,
                  }}
                >
                  {leavingGroupId ? 'Exiting...' : 'Exit Group'}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>

    </AppShell>

  );

}


// ======================================================
// STYLES
// ======================================================

const styles = {

  toast: {

    position:
      'fixed',

    bottom:
      '24px',

    right:
      '24px',

    backgroundColor:
      C.heading,

    color:
      '#fff',

    padding:
      '14px 24px',

    borderRadius:
      '12px',

    fontWeight:
      700,

    fontSize:
      '14px',

    zIndex:
      9999,

    boxShadow:
      S.cardHover

  },


  heroBanner: {

    background:
      G.hero,

    borderRadius:
      '12px',

    padding:
      '36px 40px',

    display:
      'flex',

    justifyContent:
      'space-between',

    alignItems:
      'center',

    flexWrap:
      'wrap',

    gap:
      '20px',

    boxShadow:
      S.card

  },


  heroKicker: {

    fontSize:
      '14px',

    color:
      C.accentSoft,

    fontWeight:
      800,

    letterSpacing:
      '1px',

    marginBottom:
      '12px'

  },


  bannerHeading: {

    fontSize:
      '28px',

    fontWeight:
      800,

    color:
      '#fff',

    margin:
      '0 0 16px 0',

    maxWidth:
      '560px'

  },


  heroStats: {

    display:
      'flex',

    gap:
      '10px',

    flexWrap:
      'wrap'

  },


  statChip: {

    backgroundColor:
      'rgba(255,255,255,0.15)',

    border:
      '1px solid rgba(255,255,255,0.25)',

    borderRadius:
      '20px',

    padding:
      '6px 16px',

    fontSize:
      '12px',

    fontWeight:
      700,

    color:
      '#fff',

    display:
      'inline-flex',

    alignItems:
      'center',

    gap:
      '6px'

  },


  heroCreateBtn: {

    backgroundColor:
      '#fff',

    color:
      C.primary,

    border:
      'none',

    borderRadius:
      '20px',

    padding:
      '12px 28px',

    fontWeight:
      800,

    fontSize:
      '14px',

    cursor:
      'pointer',

    whiteSpace:
      'nowrap',

    boxShadow:
      '0 4px 14px rgba(0,0,0,0.15)',

    transition:
      'transform .15s ease'

  },


  toolbar: {

    backgroundColor:
      C.card,

    border:
      `1px solid ${C.border}`,

    borderRadius:
      '16px',

    padding:
      '12px 20px',

    display:
      'flex',

    alignItems:
      'center',

    justifyContent:
      'space-between',

    flexWrap:
      'wrap',

    gap:
      '16px'

  },


  toolbarSearchWrap: {

    position:
      'relative',

    flex:
      1

  },


  searchIcon: {

    position:
      'absolute',

    left:
      '16px',

    top:
      '50%',

    transform:
      'translateY(-50%)',

    opacity:
      0.5,

    display:
      'flex',

    color:
      C.muted

  },


  toolbarSearchInput: {

    width:
      '100%',

    backgroundColor:
      C.bg,

    border:
      `1px solid ${C.borderLight}`,

    borderRadius:
      '20px',

    padding:
      '12px 16px 12px 42px',

    fontSize:
      '14px',

    color:
      C.heading,

    outline:
      'none',

    boxSizing:
      'border-box'

  },


  resultCount: {

    fontSize:
      '13px',

    color:
      C.muted,

    fontWeight:
      700,

    whiteSpace:
      'nowrap'

  },


  grid: {

    display:
      'grid',

    gridTemplateColumns:
      'repeat(auto-fill, minmax(280px, 1fr))',

    gap:
      '24px'

  },


  groupCard: {
    backgroundColor: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: '20px',
    overflow: 'hidden',
    boxShadow: S.card,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
  },


  cardCover: {
    height: '76px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 18px',
    position: 'relative',
  },


  deleteIconBtn: {

    position:
      'absolute',

    top:
      '10px',

    right:
      '10px',

    width:
      '28px',

    height:
      '28px',

    borderRadius:
      '8px',

    border:
      'none',

    backgroundColor:
      'rgba(0,0,0,0.35)',

    color:
      '#fff',

    display:
      'flex',

    alignItems:
      'center',

    justifyContent:
      'center',

    cursor:
      'pointer'

  },


  cardBody: {
    padding: '0 20px 20px',
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
  },


  cardAvatar: {
    width: '54px',
    height: '54px',
    borderRadius: '16px',
    backgroundColor: '#fff',
    color: C.primary,
    border: '3px solid #fff',
    boxShadow: '0 8px 20px rgba(15, 23, 42, 0.12)',
    fontWeight: 800,
    fontSize: '22px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: '-27px',
    position: 'relative',
    zIndex: 2,
    flexShrink: 0,
    overflow: 'hidden',
  },


  communityName: {
    margin: '0 0 6px',
    fontSize: '17px',
    fontWeight: 800,
    color: C.heading,
  },


  description: {
    color: C.muted,
    margin: '0 0 14px',
    fontSize: '13.5px',
    lineHeight: '1.55',
    minHeight: '42px',
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
  },


  cardMeta: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '14px',
  },


  metaChip: {

    backgroundColor:
      C.primarySoft,

    color:
      C.primary,

    padding:
      '4px 12px',

    borderRadius:
      '8px',

    fontSize:
      '11px',

    fontWeight:
      800,

    display:
      'inline-flex',

    alignItems:
      'center',

    gap:
      '6px'

  },


  memberText: {

    fontSize:
      '12px',

    color:
      C.muted,

    fontFamily:
      'monospace'

  },


  buttonRow: {
    display: 'flex',
    gap: '8px',
    marginTop: 'auto',
    paddingTop: '4px',
  },


  joinBtn: {
    ...P.btnGhost,
    flex: 1,
    padding: '10px 12px',
    fontSize: '13px',
    borderRadius: '12px',
  },


  leaveBtn: {
    ...P.btnGhost,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '10px 12px',
    fontSize: '13px',
    fontWeight: 700,
    borderRadius: '12px',
    border: `1.5px solid ${C.dangerSoft || '#fecaca'}`,
    backgroundColor: '#fff',

    color:
      C.danger ||
      '#dc2626',

    cursor:
      'pointer',

    whiteSpace:
      'nowrap',

    transition:
      'background .15s ease, color .15s ease'

  },
addMemberBtn: {

  display:
    'flex',

  alignItems:
    'center',

  justifyContent:
    'center',

  gap:
    '6px',

  padding:
    '12px 16px',

  fontSize:
    '13px',

  fontWeight:
    700,

  borderRadius:
    'inherit',

  border:
    `1.5px solid ${C.primary}`,

  backgroundColor:
    '#fff',

  color:
    C.primary,

  cursor:
    'pointer',

  whiteSpace:
    'nowrap',

  transition:
    'background .15s ease, color .15s ease'

},

  deleteBtn: {

    display:
      'flex',

    alignItems:
      'center',

    justifyContent:
      'center',

    gap:
      '6px',

    padding:
      '12px 16px',

    fontSize:
      '13px',

    fontWeight:
      700,

    borderRadius:
      'inherit',

    border:
      `1.5px solid ${C.dangerSoft || '#fecaca'}`,

    backgroundColor:
      '#fff',

    color:
      C.danger ||
      '#dc2626',

    cursor:
      'pointer',

    whiteSpace:
      'nowrap',

    transition:
      'background .15s ease, color .15s ease'

  },


  primaryBtn: {

    ...P.btn,

    borderRadius:
      '20px',

    padding:
      '12px 28px',

    fontSize:
      '14px'

  },


  secondaryBtn: {

    backgroundColor:
      C.bg,

    color:
      C.muted,

    border:
      'none',

    borderRadius:
      '20px',

    padding:
      '12px 24px',

    fontWeight:
      700,

    fontSize:
      '14px',

    cursor:
      'pointer'

  },


  modalOverlay: {

    position:
      'fixed',

    inset:
      0,

    backgroundColor:
      'rgba(15,23,42,0.6)',

    backdropFilter:
      'blur(6px)',

    display:
      'flex',

    alignItems:
      'center',

    justifyContent:
      'center',

    zIndex:
      10000,

    padding:
      '24px'

  },


  modalCard: {

    backgroundColor:
      C.card,

    borderRadius:
      '24px',

    padding:
      '32px',

    width:
      '100%',

    maxWidth:
      '520px',

    maxHeight:
      '90vh',

    overflowY:
      'auto',

    boxShadow:
      '0 24px 60px rgba(0,0,0,0.3)'

  },


  modalHeader: {

    display:
      'flex',

    justifyContent:
      'space-between',

    alignItems:
      'center',

    marginBottom:
      '24px'

  },


  formTitle: {

    fontSize:
      '18px',

    fontWeight:
      800,

    color:
      C.heading

  },


  modalClose: {

    backgroundColor:
      C.bg,

    border:
      'none',

    width:
      '36px',

    height:
      '36px',

    borderRadius:
      '12px',

    cursor:
      'pointer',

    color:
      C.muted,

    fontSize:
      '16px',

    display:
      'flex',

    alignItems:
      'center',

    justifyContent:
      'center'

  },


  fieldLabel: {

    display:
      'block',

    fontSize:
      '13px',

    fontWeight:
      700,

    color:
      C.text,

    marginBottom:
      '8px'

  },


  blockInput: {

    width:
      '100%',

    backgroundColor:
      C.bg,

    border:
      `1px solid ${C.border}`,

    borderRadius:
      '14px',

    padding:
      '12px 16px',

    fontSize:
      '14px',

    outline:
      'none',

    boxSizing:
      'border-box',

    marginBottom:
      '20px',

    color:
      C.text

  },


  textarea: {

    width:
      '100%',

    backgroundColor:
      C.bg,

    border:
      `1px solid ${C.border}`,

    borderRadius:
      '14px',

    padding:
      '12px 16px',

    fontSize:
      '14px',

    outline:
      'none',

    boxSizing:
      'border-box',

    minHeight:
      '100px',

    resize:
      'vertical',

    marginBottom:
      '24px',

    fontFamily:
      'inherit',

    color:
      C.text

  },


  modalActions: {

    display:
      'flex',

    justifyContent:
      'flex-end',

    gap:
      '12px'

  },


  errorBox: {

    background:
      C.dangerSoft,

    color:
      C.danger,

    padding:
      '12px 16px',

    borderRadius:
      '12px',

    marginBottom:
      '20px',

    fontSize:
      '14px',

    border:
      `1px solid ${C.dangerSoft}`

  },


  emptyState: {

    textAlign:
      'center',

    padding:
      '80px 20px',

    color:
      C.muted,

    fontSize:
      '16px',

    fontWeight:
      700,

    backgroundColor:
      C.card,

    borderRadius:
      '24px',

    border:
      `1px dashed ${C.border}`

  },


  loadingState: {

    textAlign:
      'center',

    padding:
      '60px 0',

    color:
      C.muted,

    fontSize:
      '16px',

    fontWeight:
      700

  }

};