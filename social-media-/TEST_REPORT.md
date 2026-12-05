# Social media frontend — API test report

Date: 2026-08-20 (QA pass) / originally 2026-08-19  
Drupal: `http://172.30.0.190:8890`  
Frontend origins: `http://localhost:3000`, `http://172.30.0.190:8889`

Automated command: `cd social-media- && npm run test:api`

## Result: all automated checks passed

JSON:API, session token, login status, posts, profile, events, flexible groups, follow_content, and every custom proxy returned HTTP 2xx. CORS preflight from both frontend ports returned the matching `Access-Control-Allow-Origin`. Recognition and poll **POST then GET** round-trips persisted on Drupal.

## Before vs after

| Area | Before | After |
|------|--------|--------|
| CORS on :3000 | Blocked | Allowed in `services.yml` + proxies |
| `roles_proxy.php` | 404 | 200 |
| `groups_proxy.php` | 404 | 200 (create/join `flexible_group`) |
| `polls_proxy.php` | 404 | 200 CRUD + votes |
| `activity_proxy.php` | 404 | 200 |
| `notification_proxy.php` | missing / wrong message filter | 200 (recipient via activity_notification_status) |
| `profile_proxy_v3.php` | 404 | 200 |
| `recognition_proxy.php` | missing | 200; awards survive refresh |
| `ideas_proxy.php` | missing | 200 |
| `events_proxy.php` | missing | 200; start/end dates |
| Follow API | `follow_user` 404 | `follow_content` 200 |
| Login signup | Public register 406 | Signup removed; password show/hide |
| Toasts | Per-page fake success | Shared success/error toaster |

## CRUD contract

| Resource | Persist layer | Refresh |
|----------|---------------|---------|
| Posts / comments | JSON:API `post/photo` | Yes |
| Likes | `likes_proxy.php` | Yes |
| Follow | `flagging/follow_content` | Yes |
| Communities | `groups_proxy.php` + `group/flexible_group` | Yes |
| Polls / votes | `polls_proxy.php` | Yes |
| Events | `events_proxy.php` | Yes |
| Recognition | `recognition_proxy.php` | Yes (verified in script) |
| Ideas | `ideas_proxy.php` | Yes |
| Messages | `messages_proxy.php` | Yes |
| Profile | `profile_proxy_v3.php` | Yes |
| Roles | `roles_proxy.php` | Yes |
| Activity | `activity_proxy.php` | Yes |
| Notifications | `notification_proxy.php` | Yes (bell + settings) |

## Manual smoke list

1. Sign in (existing Drupal user). No Sign up link.
2. Home: create post, like, follow.
3. Recognition: create award, refresh — still listed.
4. Polls: create, vote, refresh.
5. Communities: create (flexible), join.
6. Events: from/to dates, edit all fields, delete.
7. Profile posts: view / edit / delete.
8. Admin/Users: create **active** user with Administrator / Moderator / Employee only; that user can log in.
9. Settings: change password → redirected to login → sign in with new password.
10. Toaster: success only when the API succeeded; errors show the server message.

## Known notes

- Drupal still has only **flexible_group** (not public/open/closed/secret). Creates map to `flexible_group`.
- Public `/user/register` remains 406; users are created by an admin in Users/Admin.
- Drupal cache was rebuilt (`drush cr`) after CORS changes.

## QA pass 2026-08-20

Command: `npm run test:api` (all passed) and `node scripts/qa-matrix.mjs` against Drupal `http://172.30.0.190:8890` and frontend `:8889` / `:3000`.

Accounts: `qa_admin` (administrator), `qa_mod` (contentmanager), `qa_emp` (verified). Live issues board: canvas `qa-issues.canvas.tsx`.

Summary: **71** cases, **49** pass on first run, **14** product defects found then **all Fixed** after the fix agent and independent retest.

### Defects (retested)

| ID | Area | Case | Severity | Status | Evidence | Fix notes |
|----|------|------|----------|--------|----------|-----------|
| AUTH-09 | Auth / nav | Login did not store role; Appshell defaulted Administrator | Blocker | Fixed | Mapped role stored; Appshell defaults Employee; Admin Portal only Administrator | `lib/authRole.js`, login, Appshell |
| AUTH-06 | Auth | qa_mod login JSON omitted roles | Major | Fixed | `current_user_proxy.php` returns contentmanager → Moderator | REST still omits roles; proxy fills gap |
| AUTH-07 | Auth | qa_emp login JSON omitted roles | Major | Fixed | proxy roles authenticated,verified → Employee | same |
| AUTH-08 | Roles | UI Employee/Moderator missing in Drupal | Major | Fixed | Mapping only; no new Drupal roles | administrator/sitemanager, contentmanager, else Employee |
| ROLE-02 | Roles | Admin Portal visible to Employee | Major | Fixed | `isAdminPortalRole` | Appshell nav |
| AUTH-11 | Auth | Logout 403; session remained | Major | Fixed | REST logout+token 204 then login_status 0; logout_proxy also 0 | `logoutDrupalSession`, `logout_proxy.php` |
| CORS-01 | CORS | Proxy echoed unknown Origin + credentials | Major | Fixed | evil.example OPTIONS has no Allow-Origin; :8889 still allowed | `openserver_cors` allowlist only |
| CRUD-08 | Follow | follow_content on user 422 | Major | Fixed | qa_emp follow qa_mod via follow_proxy 200 + GET lists it | Flag still node-only |
| GAP-02 | Topics | /topics mock; New Topic inert | Major | Fixed | jsonapi/node/topic 200 empty; UI loads it; create disabled | `topics/page.js` |
| GAP-03 | Search | /search localStorage only | Major | Fixed | fetches jsonapi/user/user | cache in localStorage only |
| GAP-05 | Events | Hardcoded Sarah Connor Super Admin | Major | Fixed | `readStoredUser` on events and related pages | no Sarah Connor in events page |
| GAP-04 | Notifications | MOCK_NOTIFS / wrong JSON:API poll | Minor | Fixed | Bell + Settings use `notification_proxy.php` (activity_notification_status) | Appshell, settings |
| GAP-01 | Routing | /dashboard and /social → login export | Minor | Fixed | logged-in → /home else /login | dashboard + social pages |
| GAP-06 | Ideas | Dual idea UIs | Minor | Fixed | `/ideas` redirects to `/innovation-ideas` | `ideas/page.js` |
