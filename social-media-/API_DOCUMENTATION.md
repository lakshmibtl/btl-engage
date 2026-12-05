# Engage Social Media Platform — Complete API Documentation

This document is the single source of truth for every API exposed/consumed by the
Engage social-media application. It covers authentication, the REST/JSON:API
endpoints, and every custom Drupal proxy endpoint, with sample payloads.

---

## 1. Base URLs & Ports

| Item | Value | Source |
|---|---|---|
| **Drupal API Base URL** | `http://172.30.0.190:8890` | `lib/config.js` (`NEXT_PUBLIC_API_URL`) |
| Next.js Frontend | `http://172.30.0.190:8889` (3000 in dev) | `package.json` |
| Realtime (Socket.io) | `http://172.30.0.190:8893` | `lib/config.js` |

The host portion of the API URL is rewritten to the page's host at runtime when the
page is opened from a non-localhost IP (`getApiUrl()` in `lib/config.js`). All API
calls from the browser are sent with **`credentials: 'include'`** so the Drupal
session cookie (HttpOnly, on port 8890) is attached automatically.

---

## 2. Authentication

### 2.1 Authentication Model
- **No Bearer/JWT.** Authentication is **Drupal session-cookie based** (`SSESS*`
  HttpOnly cookie) plus **CSRF token** for state-changing REST/JSON:API requests.
- After login a session cookie is set by the API host and the browser sends it
  automatically on every request (`credentials: 'include'`).
- State-changing JSON:API/proxy calls require an **`X-CSRF-Token`** header obtained
  from `GET /session/token`. Exceptions are noted per endpoint.

### 2.2 Login API

**Engage portal login (preferred):** `POST {BASE}/login_proxy.php`

Accepts **username or email** in `name`. Used by the Next.js `/login` page.

```
POST http://172.30.0.190:8890/login_proxy.php
Content-Type: application/json
Accept: application/json
(credentials: 'include')
```
```json
{
  "name": "aarav.sharma@example.com",
  "pass": "123456789"
}
```

**Legacy Drupal REST login:** `POST {BASE}/user/login?_format=json`

Username only (not email). Still used for logout conflict cleanup.

**Endpoint:** `POST {BASE}/user/login?_format=json`

**Request:**
```
POST http://172.30.0.190:8890/user/login?_format=json
Content-Type: application/json
Accept: application/json
(credentials: 'include')
```
```json
{
  "name": "admin",
  "pass": "password123"
}
```

**Success Response (200):**
```json
{
  "current_user": {
    "name": "admin",
    "uid": 1,
    "roles": ["administrator"]
  },
  "csrf_token": "C0+9f...8uQ"
}
```
- The browser stores the `SSESS*` session cookie set by this response.
- On a `403` (session conflict) the app first calls logout on both
  `GET /user/logout?_format=json` and `POST /logout_proxy.php`, then retries login.

**User password change** — `PATCH {BASE}/jsonapi/user/user/{userUuid}`
```json
{
  "data": {
    "type": "user--user",
    "id": "{userUuid}",
    "attributes": { "pass": { "existing": "oldPass", "value": "newPass" } }
  }
}
```
Header: `Content-Type`/`Accept: application/vnd.api+json` + `X-CSRF-Token`.

### 2.2.1 JMeter / load-test user creation

Prefer **`POST {BASE}/signup_proxy.php`** with a **plaintext** password (Drupal hashes it on save). Do not send bcrypt strings or pre-hashed values.

```json
{
  "name": "aarav.sharma",
  "email": "aarav.sharma@example.com",
  "pass": "123456789",
  "display_name": "Aarav Sharma"
}
```

If using JSON:API `POST /jsonapi/user/user`, set `attributes.pass` to the plaintext password only. After create, smoke-test with `POST /login_proxy.php` using email + password.

**LAN flood bypass:** `login_proxy.php` clears Drupal login flood locks automatically for office/private LAN client IPs (`10.*`, `172.*`, `192.168.*`, `127.0.0.1`). Repeated wrong passwords from the office network will not block valid login via this endpoint. Direct `/user/login` and the Drupal HTML login form still enforce flood limits.

If login returns **429** with `flood_blocked: true` (non-LAN clients), wait for the lockout window or ask an administrator to clear the Drupal `flood` table.

### 2.3 Logout API

**Endpoint:** `GET {BASE}/user/logout?_format=json`
- `Accept: application/json`, `credentials: 'include'`. No body. Invalidates the
  server-side session and clears the browser's HttpOnly cookie.

**Backup endpoint:** `POST {BASE}/logout_proxy.php`
- `Accept: application/json` only (no `Content-Type`), `credentials: 'include'`. No body.

**Login status check:** `GET {BASE}/user/login_status?_format=json`
- Returns `0` (or `{ login_status: 0 }`) when logged out.

### 2.4 CSRF Token

**Endpoint:** `GET {BASE}/session/token`
- `credentials: 'include'`. Returns a **plain-text** token.
- Attach as the `X-CSRF-Token` header on all state-changing JSON:API and proxy
  POST/PATCH/DELETE requests (except `messages_proxy.php` writes, which
  deliberately omit it to avoid a CORS preflight).

### 2.5 Current Session User

**Endpoint:** `GET {BASE}/current_user_proxy.php`
- `Accept: application/json`, `credentials: 'include'`. No params/body.

**Response (normalized by `lib/session.js`):**
```json
{
  "authenticated": true,
  "uid": 1,
  "uuid": "a1b2c3d4-...",
  "name": "admin",
  "username": "admin",
  "roles": ["administrator"],
  "role": "Administrator",
  "avatar": "http://.../avatar_proxy.php?uid=1",
  "department": "IT",
  "location": "Hyderabad",
  "bio": "Hello",
  "initials": "AD"
}
```

### 2.6 Public Signup

**Endpoint:** `POST {BASE}/signup_proxy.php`
- **No authentication required** (public self-service registration).
- `Content-Type: application/json`.

**Request:**
```json
{
  "name": "john.doe",
  "email": "john@example.com",
  "pass": "secret123",
  "display_name": "John Doe",
  "role": "employee"
}
```
**Response:**
```json
{
  "success": true,
  "uid": "42",
  "uuid": "9191b12d-...",
  "name": "john.doe",
  "email": "john@example.com",
  "role": "employee",
  "message": "Account created successfully as an employee."
}
```

---

## 3. Core REST / JSON:API Endpoints

Standard JSON:API enforces `Accept: application/vnd.api+json` and, for writes,
`Content-Type: application/vnd.api+json` plus `X-CSRF-Token`. Responses follow the
JSON:API envelope (`{ data: [...], meta: {...} }`).

Common query parameters used throughout the app:
- `?sort=-created` — newest first
- `?page[limit]=50` / `page[limit]=20` / `page[limit]=200` — pagination
- `?include=user_id,field_post_image` — related resources (for posts/profile)
- `?filter[uid.id]={uuid}` — entity-type filter by author
- `?filter[entity_id.id]={id}` / `?filter[entity_id]={id}` — entity filter

### 3.1 Users

**List users**
```
GET {BASE}/jsonapi/user/user?page[limit]=200
GET {BASE}/jsonapi/user/user?page[limit]=50&sort=-created
```

**Create user (admin)** — header `X-CSRF-Token`
```
POST {BASE}/jsonapi/user/user
```
```json
{
  "data": {
    "type": "user--user",
    "attributes": { "name": "newuser", "mail": "n@example.com", "pass": "secret123", "status": true },
    "relationships": {
      "roles": { "data": [ { "type": "user_role--user_role", "id": "{roleUuid}" } ] }
    }
  }
}
```

**Update user (deactivate)** — `PATCH {BASE}/jsonapi/user/user/{id}`
```json
{ "data": { "type": "user--user", "id": "{id}", "attributes": { "status": 0 } } }
```

**Delete user (JSON:API)** — `DELETE {BASE}/jsonapi/user/user/{id}` (+ `X-CSRF-Token`)
**Delete user (proxy)** — `DELETE {BASE}/delete_user_proxy.php?uuid={uuid}` (+ `Accept: application/json`, `X-CSRF-Token`)

### 3.2 Roles

```
GET {BASE}/roles_proxy.php
```
**Response:**
```json
{
  "data": [
    {
      "id": "administrator",
      "type": "user_role--user_role",
      "attributes": { "drupal_internal__id": 3, "label": "administrator", "permissions": ["administer nodes", "..."] }
    }
  ]
}
```
Mapping used by the UI: `administrator → ['administrator','sitemanager']`,
`moderator → ['contentmanager']`, `employee → ['authenticated','verified']`.

### 3.3 Posts & Photos

**Create a text post** — `POST {BASE}/jsonapi/post/post` (+ `X-CSRF-Token`)
```json
{
  "data": {
    "type": "post--post",
    "attributes": { "field_post": { "value": "Hello Engage!" }, "field_visibility": "1" }
  }
}
```

**Create a photo post** — `POST {BASE}/jsonapi/post/photo` (+ `X-CSRF-Token`)
```json
{
  "data": {
    "type": "post--photo",
    "attributes": { "field_post": { "value": "My photo" }, "field_visibility": "1" },
    "relationships": {
      "field_post_image": { "data": [ { "type": "file--file", "id": "{fileId}" } ] }
    }
  }
}
```

**Feed reads**
```
GET {BASE}/jsonapi/post/post?include=user_id&sort=-created&page[limit]=50
GET {BASE}/jsonapi/post/photo?include=field_post_image,user_id&sort=-created&page[limit]=20
GET {BASE}/jsonapi/post/post?filter[uid.id]={uuid}&sort=-created
GET {BASE}/jsonapi/post/photo?filter[uid.id]={uuid}&sort=-created
```

**Update / delete a post** — `PATCH|DELETE {BASE}/jsonapi/post/{post|photo}/{id}` (+ `X-CSRF-Token`)

### 3.4 File Upload

**Binary file upload** — `POST {BASE}/jsonapi/file/file` (+ `X-CSRF-Token`)
```
Content-Type: application/octet-stream
Content-Disposition: file; filename="my-photo.png"
Accept: application/vnd.api+json
(credentials: 'include')
Body: <raw file bytes>
```
**Response:** `data.id` and `data.attributes.uri.url`.

**Serve uploaded post image** — `GET {BASE}/post_image.php?file_id={fileId}`

### 3.5 Comments

**List comments on a post**
```
GET {BASE}/jsonapi/comment/post_comment?include=uid,pid&sort=created&page[limit]=100
GET {BASE}/jsonapi/comment/post_comment?filter[uid.id]={uuid}&sort=-created
GET {BASE}/jsonapi/comment/comment?filter[entity_id.id]={ideaId}&sort=created
```

**Create a comment** — `POST {BASE}/jsonapi/comment/post_comment` (+ `X-CSRF-Token`)
```json
{
  "data": {
    "type": "comment--post_comment",
    "attributes": { "comment_body": { "value": "Nice post!", "format": "basic_html" } },
    "relationships": {
      "entity_id": { "data": { "type": "post--post", "id": "{postId}" } }
    }
  }
}
```

### 3.6 Activity Log

**Create an activity entry** — `POST {BASE}/jsonapi/activity/activity` (+ `X-CSRF-Token`)
```json
{
  "data": {
    "type": "activity--activity",
    "attributes": {
      "field_activity_message": "Created a new post",
      "field_activity_output": "Created a new post"
    }
  }
}
```
**Read** — `GET {BASE}/activity_proxy.php` (proxy returning recent 100 activities).

### 3.7 Follows (Content & Users)

**Follow content (flagging)** — `POST {BASE}/jsonapi/flagging/follow_content` (+ `X-CSRF-Token`)
```json
{
  "data": {
    "type": "flagging--follow_content",
    "attributes": { "entity_id": "12", "entity_type": "node" },
    "relationships": { "uid": { "data": { "type": "user--user", "id": "{userUuid}" } } }
  }
}
```
**Unfollow content**
```
GET  {BASE}/jsonapi/flagging/follow_content?filter[entity_id]={entityId}
DELETE {BASE}/jsonapi/flagging/follow_content/{flagId}   (+ X-CSRF-Token)
```

**Follow/unfollow a user (proxy)** — `POST {BASE}/follow_proxy.php`
```json
{
  "action": "follow",
  "target_uid": 5,
  "target_uuid": "uuid-...",
  "target_name": "sarah"
}
```
(`"action": "unfollow"` removes it.)
**Read follows** — `GET {BASE}/follow_proxy.php`
```json
{
  "data": [
    { "follower_uuid": "...", "follower_uid": "1", "follower_name": "a",
      "target_uuid": "...", "target_uid": "5", "target_name": "b" }
  ],
  "current_user": { "uuid": "...", "uid": "1", "name": "a" }
}
```

### 3.8 Likes / Votes

**List likes** — `GET {BASE}/likes_proxy.php?_cb={timestamp}` (also `GET {BASE}/jsonapi/vote/dislike`)
**Like an entity** — `POST {BASE}/likes_proxy.php` (+ `X-CSRF-Token`, `X-Logged-In-User: {name}`)
```json
{
  "data": {
    "type": "vote--like",
    "relationships": { "entity_id": { "data": { "type": "post--post", "id": "{postId}" } } }
  }
}
```
**Unlike** — `DELETE {BASE}/likes_proxy.php/{postId}` (+ `X-CSRF-Token`, `X-Logged-In-User`)

---

## 4. Feature Proxy Endpoints (Custom PHP on the Drupal Server)

All proxies run at `{BASE}/*.php`. Unless noted, use `credentials: 'include'`.

### 4.1 Groups / Communities — `groups_proxy.php`

**List groups**
```
GET {BASE}/groups_proxy.php?username={username}   (my groups)
GET {BASE}/groups_proxy.php                       (all groups)
```
**Response:** `{ data: [ { id, groupType, attributes: { label, created, ... }, ownerName, isMember } ] }`

**Create community** — `POST {BASE}/groups_proxy.php?action=create_group&username={username}` (+ `X-CSRF-Token`)
```json
{
  "data": {
    "type": "group--flexible_group",
    "attributes": {
      "label": "My Team",
      "groupType": "public",
      "field_group_description": { "value": "desc here", "format": "basic_html" }
    }
  }
}
```
Expected success: HTTP `201` with `{ data: { id } }`.

**Join group** — `POST {BASE}/groups_proxy.php?action=join_group` (+ `X-CSRF-Token`)
```json
{
  "data": {
    "type": "group_content--flexible_group-group_membership",
    "relationships": {
      "gid": { "data": { "type": "group--flexible_group", "id": "{gid}" } },
      "entity_id": { "data": { "type": "user--user", "id": "{userUuid}" } }
    }
  }
}
```

**Leave group** — `POST {BASE}/groups_proxy.php?action=leave_group&id={gid}&username={username}` (+ `X-CSRF-Token`)
```json
{ "action": "leave_group", "id": "{gid}", "username": "admin" }
```

**Delete group** — `POST {BASE}/groups_proxy.php?action=delete_group&id={gid}&username={username}` (+ `X-CSRF-Token`)
```json
{ "action": "delete_group", "id": "{gid}", "username": "admin" }
```
(Admin table also uses `DELETE {BASE}/groups_proxy.php?action=delete_group&id={gid}`.)

**Pending join requests** — `GET {BASE}/groups_proxy.php?action=pending_join_requests&id={gid}&actor={actor}`

**Approve/Reject request** — `POST {BASE}/groups_proxy.php?action={approve_join_request|reject_join_request}&id={gid}&username={username}&actor={actor}`
```json
{ "id": "{gid}", "username": "applicant", "actor": "admin" }
```

### 4.2 Innovation Ideas — `ideas_proxy.php`

**List** — `GET {BASE}/ideas_proxy.php` → array or `{ data: [...] }`.

**Create** — `POST {BASE}/ideas_proxy.php`
```json
{
  "id": "idea-123",
  "attributes": { "title": "Suggestion", "body": { "value": "Details" }, "authorName": "admin" },
  "imageUrl": null,
  "status": "New",
  "likeCount": 0,
  "authorName": "admin",
  "author": "admin"
}
```

**Update status** — `PATCH {BASE}/ideas_proxy.php/{ideaId}` (+ `X-CSRF-Token`)
```json
{ "status": "In Discussion" }
```

**Delete** — `DELETE {BASE}/ideas_proxy.php?id={ideaId}` (+ `X-CSRF-Token`)

**Upvote** — `POST {BASE}/likes_proxy.php` (+ `X-CSRF-Token`)
```json
{
  "data": {
    "type": "vote--like",
    "relationships": { "entity_id": { "data": { "type": "node--topic", "id": "{ideaId}" } } }
  }
}
```
**Downvote** — `DELETE {BASE}/likes_proxy.php/{ideaId}` (+ `X-CSRF-Token`)

### 4.3 Events — `events_proxy.php`

**List** — `GET {BASE}/events_proxy.php`

**Create** — `POST {BASE}/events_proxy.php`
```json
{
  "data": {
    "type": "node--event",
    "attributes": {
      "title": "Town Hall",
      "body": { "value": "Agenda...", "format": "basic_html" },
      "field_content_visibility": "public",
      "field_event_location": "Room A",
      "field_event_date": { "value": "2026-09-10T00:00:00" },
      "field_event_date_end": { "value": "2026-09-10T23:59:59" },
      "field_time": "10:00",
      "field_duration": "2",
      "field_organizer": "HR",
      "field_tag": "All-Hands",
      "field_event_image": null
    }
  }
}
```

**Update** — `PATCH {BASE}/events_proxy.php?id={eventId}` (same body; include `"id"`)

**Delete** — `DELETE {BASE}/events_proxy.php?id={uuid}` (`Accept: application/json`; tolerates 204)

### 4.4 Recognition — `recognition_proxy.php`

**List** — `GET {BASE}/recognition_proxy.php`
Record fields: `id, sender, recipient, badge, message, date, likes, liked_by[], image, imageFileName`.

**Create** — `POST {BASE}/recognition_proxy.php`
```json
{
  "id": "rec-1720000000000",
  "sender": "admin",
  "recipient": "sarah",
  "badge": "Star",
  "message": "Great work!",
  "date": "2026-09-02",
  "likes": 0,
  "liked_by": [],
  "image": "data:image/png;base64,...",
  "imageFileName": "badge.png"
}
```

**Like/Appreciate** — `PATCH {BASE}/recognition_proxy.php?id={recId}` (full updated record, `likes` incremented)

### 4.5 Profile — `profile_proxy_v3.php`

**Load** — `GET {BASE}/profile_proxy_v3.php?username={username}`
Response fields: `field_display_name, field_profile_first_name, field_profile_last_name,
field_job_title/field_profile_function, field_department/field_profile_organization,
field_location/field_profile_location, field_bio/field_profile_self_introduction, avatar_proxy`.

**Save** — `POST {BASE}/profile_proxy_v3.php`
```json
{
  "data": {
    "type": "profile--profile",
    "attributes": {
      "field_display_name": "Jane Doe",
      "field_profile_first_name": "Jane",
      "field_profile_last_name": "Doe",
      "field_job_title": "Engineer",
      "field_profile_function": "Engineer",
      "field_department": "Engineering",
      "field_profile_organization": "Engineering",
      "field_location": "Hyderabad",
      "field_profile_location": "Hyderabad",
      "field_bio": { "value": "About me" },
      "field_profile_self_introduction": { "value": "About me" }
    }
  }
}
```

### 4.6 Avatar

**Upload** — `POST {BASE}/avatar_upload_proxy.php`
- **Preferred (multipart):** `FormData` with field `avatar = <File object>`.
- **Fallback (JSON):** `{ "image_base64": "data:image/...;base64,..." }`.

**Response:** `{ "status": "success", "avatar": "url", "uid": 1 }`

**Serve avatar** — `GET {BASE}/avatar_proxy.php?uid={uid}&v={ts}` or `?username={username}&v={ts}`

### 4.7 Messages / Direct Chat — `messages_proxy.php`

Writes use `Content-Type: text/plain` (no `X-CSRF-Token`, to avoid a CORS preflight).

**List threads** — `GET {BASE}/messages_proxy.php?username={username}`
JSON:API-shaped: `{ data: [ { id, type: 'private_message--private_message_thread', relationships: { members, private_messages }, attributes: { updated } } ], included: [...] }`.

**Create thread** — `POST {BASE}/messages_proxy.php?action=create_thread`
```json
{
  "data": {
    "type": "private_message--private_message_thread",
    "relationships": {
      "members": { "data": [
        { "type": "user--user", "id": "{myUuid}" },
        { "type": "user--user", "id": "{recipientId}" }
      ] }
    }
  }
}
```

**Create message** — `POST {BASE}/messages_proxy.php?action=create_message`
```json
{
  "data": {
    "type": "private_message--private_message",
    "attributes": { "message": { "value": "Hello!" } },
    "relationships": { "owner": { "data": { "type": "user--user", "id": "{myUuid}" } } }
  }
}
```

**Add message to thread** — `POST {BASE}/messages_proxy.php?action=add_message_to_thread&thread_id={threadId}`
```json
{ "data": [ { "type": "private_message--private_message", "id": "{msgId}" } ] }
```

**Realtime chat:** Socket.io at `{BASE}:8893`, connect → emit `join { username }` →
rooms `user:{username}` and `thread:{id}`; receive `dm:new`
`{ messageId, threadId, fromUsername, text, created }`.

### 4.8 Polls — `polls_proxy.php`

**Create** — `POST {BASE}/polls_proxy.php`
```json
{
  "id": "poll-1720000000000",
  "question": "Best month for the event?",
  "category": "Campus",
  "author": "admin",
  "role": "Administrator",
  "avatar": null,
  "status": "Active",
  "totalVotes": 0,
  "userVotes": {},
  "options": [ { "id": "opt-1", "text": "Jan", "votes": 0 }, { "id": "opt-2", "text": "Feb", "votes": 0 } ]
}
```

**List** — `GET {BASE}/polls_proxy.php` → array or `{ data: [...] }`

**Update / close** — `PATCH {BASE}/polls_proxy.php` with full updated poll in body (admin edits, close poll, or frontend optimistic vote save).

**Vote (shortcut)** — `PATCH {BASE}/polls_proxy.php` with partial body:
```json
{ "id": "poll-1720000000000", "optionId": "opt-1", "username": "jane.doe" }
```
Server applies vote math atomically: first vote increments the option; switching decrements the old option and increments the new; sending the same `optionId` again toggles the vote off. Returns `400` if poll status is `Closed` or `Inactive`, or if `optionId` is invalid.

**Delete** — `DELETE {BASE}/polls_proxy.php?id={pollId}`

### 4.9 Notifications — `notification_proxy.php`

**List** — `GET {BASE}/notification_proxy.php`
**Response:**
```json
{
  "data": [
    {
      "id": "uuid-...",
      "type": "notification",
      "attributes": {
        "bundle": "notify",
        "created": "2026-09-02T08:00:00+00:00",
        "message_context": "create_comment_post_profile",
        "recipient_uid": 1,
        "field_activity_message": "Sarah commented on your post",
        "unread": true
      }
    }
  ]
}
```
Create variant: `POST {BASE}/notification_create_proxy.php` with
`{ "data": { "bundle", "message", "recipient_uid|recipient_uuid" } }` (see `scripts/notification_create_proxy.php`).

### 4.10 Activity, Prefs & Post Meta (supporting/backend)

| Endpoint | Methods | Notes |
|---|---|---|
| `activity_proxy.php` | GET | Latest 100 activities. POST also supported (message/output). |
| `activity_create_proxy.php` | POST | `{ data: { message, output } }` |
| `prefs_proxy.php` | GET | `?all=1`; returns author `allow_likes`/`allow_comments` |
| `post_meta_proxy.php` | GET/POST | Post visibility metadata + following overrides |

---

## 5. Manual Call-Style Quick Reference

All examples below use the browser pattern (`credentials: 'include'`).

### Auth
```
GET  /session/token
POST /user/login?_format=json            body: {name, pass}
GET  /user/logout?_format=json
GET  /user/login_status?_format=json
GET  /current_user_proxy.php
POST /logout_proxy.php
POST /signup_proxy.php                   body: {name, email, pass, display_name, role}
```

### Feed & Content
```
GET  /jsonapi/post/post?include=user_id&sort=-created&page[limit]=50
GET  /jsonapi/post/photo?include=field_post_image,user_id&sort=-created&page[limit]=20
POST /jsonapi/post/post|photo           body: {data:{type, attributes, relationships}}
PATCH|DELETE /jsonapi/post/{post|photo}/{id}
POST /jsonapi/file/file                  body: raw binary (+Content-Disposition)
GET  /post_image.php?file_id={id}
GET|POST /jsonapi/comment/post_comment
POST /jsonapi/activity/activity
GET  /activity_proxy.php
```

### Interactions
```
GET  /likes_proxy.php
POST /likes_proxy.php                    body: {data:{type:'vote--like',relationships:{entity_id}}}
DELETE /likes_proxy.php/{id}
GET|POST /jsonapi/flagging/follow_content
DELETE /jsonapi/flagging/follow_content/{flagId}
GET|POST /follow_proxy.php               body: {action, target_uid, target_uuid, target_name}
GET  /prefs_proxy.php?all=1
GET|POST /post_meta_proxy.php
```

### Features
```
GET  /messages_proxy.php?username={u}
POST /messages_proxy.php?action=create_thread|create_message|add_message_to_thread&thread_id=
GET  /groups_proxy.php?username={u}
POST /groups_proxy.php?action=create_group|join_group|leave_group|delete_group|approve_join_request|reject_join_request
GET  /groups_proxy.php?action=pending_join_requests&id=&actor=
GET|POST|PATCH|DELETE /ideas_proxy.php
GET|POST|PATCH|DELETE /events_proxy.php?id=
GET|POST|PATCH /recognition_proxy.php?id=
GET|POST /profile_proxy_v3.php?username={u}
POST /avatar_upload_proxy.php
GET  /avatar_proxy.php?uid={uid}&v={ts}
GET|POST|PATCH|DELETE /polls_proxy.php?id=
GET  /notification_proxy.php
GET  /roles_proxy.php
```

---

## 6. Headers Summary

| Header | Value | Where |
|---|---|---|
| `Accept` | `application/json` | proxies & auth |
| `Accept` | `application/vnd.api+json` | JSON:API |
| `Content-Type` | `application/json` | proxy bodies |
| `Content-Type` | `application/vnd.api+json` | JSON:API writes |
| `Content-Type` | `application/octet-stream` | file upload |
| `Content-Type` | `text/plain` | messages_proxy writes |
| `X-CSRF-Token` | `{token from /session/token}` | all state-changing calls |
| `X-Logged-In-User` | `{username}` | likes_proxy |
| `Cookie` | `SSESS*` (auto via credentials:'include') | all calls |
| `Content-Disposition` | `file; filename="..."` | file upload |

---

## 7. Realtime (WebSocket)

- **URL:** `http(s)://{host}:8893`
- **Events (client → server):** `join { username }`
- **Rooms:** `user:{username}`, `thread:{id}`
- **Events (server → client):** `dm:new` payload `{ messageId, threadId, fromUsername, text, created }`
- **Auth:** server resolves the user from the Drupal session cookie via
  `GET /current_user_proxy.php` (see `realtime/server.js`).

---

## 8. Error Handling Conventions

- JSON:API errors return `{ errors: [ { title, detail } ] }` (Drupal standard).
- Proxy endpoints return a JSON envelope:
  - Success: `{ data: ... }` or `{ success: true, ... }`
  - Error: `{ error: "message" }` with an appropriate status code:
    - `400` — missing/invalid input
    - `401` — user not logged in (`{ error, data: [] }`)
    - `403` — permission denied
    - `404` — entity not found (`{ error: 'User not found' }`)
    - `405` — wrong HTTP method
    - `409` — duplicate (e.g. username/email taken on signup)
    - `500` — server error
- `OPTIONS` preflight requests return `204` with CORS headers.
