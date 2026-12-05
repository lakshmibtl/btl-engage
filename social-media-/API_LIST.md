# Engage Social Media Platform — API List

**API Base URL:** `http://172.30.0.190:8890`
*(when served from a non-localhost IP, replace `172.30.0.190` with the page's host)*

**Auth:** Drupal **session cookie** (`SSESS*`, sent automatically via `credentials: 'include'`) + `X-CSRF-Token` for writes. **No JWT/Bearer token.**

---

## 1. Auth & Session

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 1 | POST | `/user/login?_format=json` | Login | `{ name, pass }` |
| 2 | GET | `/user/logout?_format=json` | Logout | — |
| 3 | GET | `/user/login_status?_format=json` | Login status | — |
| 4 | GET | `/session/token` | Get CSRF token (returns text) | — |
| 5 | GET | `/current_user_proxy.php` | Current session user | — |
| 6 | POST | `/logout_proxy.php` | Force logout (backup) | — |
| 7 | POST | `/signup_proxy.php` | Public self-signup | `{ name, email, pass, display_name, role }` |

## 2. Users & Roles

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 8 | GET | `/jsonapi/user/user?page[limit]=200` | List users | — |
| 9 | POST | `/jsonapi/user/user` | Create user | JSON:API `user--user` |
| 10 | PATCH | `/jsonapi/user/user/{id}` | Update/deactivate user | `{ data: { attributes: { status } } }` |
| 11 | DELETE | `/jsonapi/user/user/{id}` | Delete user | — |
| 12 | DELETE | `/delete_user_proxy.php?uuid={uuid}` | Delete user (proxy) | — |
| 13 | GET | `/roles_proxy.php` | List roles | — |

## 3. Posts & Feed

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 14 | GET | `/jsonapi/post/post?include=user_id&sort=-created&page[limit]=50` | Feed (text posts) | — |
| 15 | GET | `/jsonapi/post/photo?include=field_post_image,user_id&sort=-created&page[limit]=20` | Feed (photos) | — |
| 16 | POST | `/jsonapi/post/post` | Create text post | JSON:API `post--post` |
| 17 | POST | `/jsonapi/post/photo` | Create photo post | JSON:API `post--photo` |
| 18 | PATCH/DELETE | `/jsonapi/post/{post\|photo}/{id}` | Update/delete post | — |
| 19 | POST | `/jsonapi/file/file` | Upload file (raw binary) | `Content-Disposition: file; filename=""` |
| 20 | GET | `/post_image.php?file_id={fileId}` | Serve uploaded image | — |

## 4. Comments

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 21 | GET | `/jsonapi/comment/post_comment?include=uid,pid&sort=created&page[limit]=100` | List comments | — |
| 22 | POST | `/jsonapi/comment/post_comment` | Create comment | JSON:API `comment--post_comment` |

## 5. Activity

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 23 | GET | `/activity_proxy.php` | Activity stream | — |
| 24 | POST | `/jsonapi/activity/activity` | Log activity | JSON:API `activity--activity` |

## 6. Follows & Likes

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 25 | GET | `/follow_proxy.php` | List follows | — |
| 26 | POST | `/follow_proxy.php` | Follow/unfollow user | `{ action, target_uid, target_uuid, target_name }` |
| 27 | POST | `/jsonapi/flagging/follow_content` | Follow content | JSON:API flagging |
| 28 | GET | `/jsonapi/flagging/follow_content?filter[entity_id]={id}` | Check follow | — |
| 29 | DELETE | `/jsonapi/flagging/follow_content/{flagId}` | Unfollow content | — |
| 30 | GET | `/likes_proxy.php` | List likes | — |
| 31 | POST | `/likes_proxy.php` | Like entity | JSON:API `vote--like` |
| 32 | DELETE | `/likes_proxy.php/{id}` | Unlike | — |

## 7. Groups / Communities

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 33 | GET | `/groups_proxy.php?username={username}` | My groups | — |
| 34 | GET | `/groups_proxy.php` | All groups | — |
| 35 | POST | `/groups_proxy.php?action=create_group&username={u}` | Create group | JSON:API `group--flexible_group` |
| 36 | POST | `/groups_proxy.php?action=join_group` | Join group | JSON:API group_content |
| 37 | POST | `/groups_proxy.php?action=leave_group&id=&username=` | Leave group | `{ action, id, username }` |
| 38 | POST | `/groups_proxy.php?action=delete_group&id=&username=` | Delete group | `{ action, id, username }` |
| 39 | GET | `/groups_proxy.php?action=pending_join_requests&id=&actor=` | Pending requests | — |
| 40 | POST | `/groups_proxy.php?action=approve_join_request&id=&username=&actor=` | Approve request | `{ id, username, actor }` |
| 41 | POST | `/groups_proxy.php?action=reject_join_request&id=&username=&actor=` | Reject request | `{ id, username, actor }` |

## 8. Innovation Ideas

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 42 | GET | `/ideas_proxy.php` | List ideas | — |
| 43 | POST | `/ideas_proxy.php` | Create idea | `{ id, attributes, imageUrl, status, authorName, author }` |
| 44 | PATCH | `/ideas_proxy.php/{ideaId}` | Update idea status | `{ status }` |
| 45 | DELETE | `/ideas_proxy.php?id={ideaId}` | Delete idea | — |

## 9. Events

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 46 | GET | `/events_proxy.php` | List events | — |
| 47 | POST | `/events_proxy.php` | Create event | JSON:API `node--event` |
| 48 | PATCH | `/events_proxy.php?id={eventId}` | Update event | JSON:API `node--event` |
| 49 | DELETE | `/events_proxy.php?id={uuid}` | Delete event | — |

## 10. Recognition

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 50 | GET | `/recognition_proxy.php` | List recognitions | — |
| 51 | POST | `/recognition_proxy.php` | Create recognition | `{ id, sender, recipient, badge, message, likes, image }` |
| 52 | PATCH | `/recognition_proxy.php?id={recId}` | Like/appreciate | Full record (likes+1) |

## 11. Profile & Avatar

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 53 | GET | `/profile_proxy_v3.php?username={username}` | Load profile | — |
| 54 | POST | `/profile_proxy_v3.php` | Save profile | JSON:API `profile--profile` |
| 55 | POST | `/avatar_upload_proxy.php` | Upload avatar | multipart `avatar` file OR `{ image_base64 }` |
| 56 | GET | `/avatar_proxy.php?uid={uid}&v={ts}` | Serve avatar | (also `?username=`) |

## 12. Messages / Chat

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 57 | GET | `/messages_proxy.php?username={username}` | List threads | — |
| 58 | POST | `/messages_proxy.php?action=create_thread` | Create thread | JSON:API private_message_thread |
| 59 | POST | `/messages_proxy.php?action=create_message` | Create message | JSON:API private_message |
| 60 | POST | `/messages_proxy.php?action=add_message_to_thread&thread_id=` | Add msg to thread | `{ data: [ { type, id } ] }` |

**Realtime:** Socket.io on **port 8893** — emit `join { username }`; receive `dm:new`.

## 13. Polls

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 61 | GET | `/polls_proxy.php` | List polls | — |
| 62 | POST | `/polls_proxy.php` | Create poll | `{ id, question, options[], userVotes, totalVotes, status }` |
| 63 | PATCH | `/polls_proxy.php` | Vote / close poll | Full poll object |
| 64 | DELETE | `/polls_proxy.php?id={pollId}` | Delete poll | — |

## 14. Notifications

| # | Method | Endpoint | Description | Body / Params |
|---|---|---|---|---|
| 65 | GET | `/notification_proxy.php` | List my notifications | — |
| 66 | POST | `/notification_create_proxy.php` | Create notification | `{ data: { bundle, message, recipient_uid } }` |

## 15. Supporting / Backend

| # | Method | Endpoint | Description |
|---|---|---|---|
| 67 | GET | `/prefs_proxy.php?all=1` | Author preferences (allow_likes/comments) |
| 68 | GET/POST | `/post_meta_proxy.php` | Post visibility metadata |
| 69 | POST | `/activity_create_proxy.php` | Create activity (proxy) |

---

## Headers (summary)

| Header | Value | Used for |
|---|---|---|
| `Accept` | `application/json` | proxies & auth |
| `Accept` | `application/vnd.api+json` | JSON:API |
| `Content-Type` | `application/json` | proxy bodies |
| `Content-Type` | `application/vnd.api+json` | JSON:API writes |
| `Content-Type` | `application/octet-stream` | file upload |
| `Content-Type` | `text/plain` | messages_proxy writes |
| `X-CSRF-Token` | from `/session/token` | all writes |
| `Cookie` | `SSESS*` (auto) | all requests |

**Note:** The `/api-docs` page in the frontend lists all **140+ JSON:API** entity endpoints (nodes, taxonomy, groups, messages, flagging, vote, etc.) with a live test explorer.
