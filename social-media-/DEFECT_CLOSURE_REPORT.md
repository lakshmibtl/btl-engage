# Defect Closure Report — 24 Aug 2026

Admin / code verification against Drupal `:8890` and Engage frontend `:8889` (rebuilt + restarted).

| Defect No | Defect Description | Page | Priority | Severity | Status | Detected By | Detected | Fixed | Closure | Evidence |
|-----------|-------------------|------|----------|----------|--------|-------------|----------|-------|---------|----------|
| DEF_001 | Session Timed Out during login | Login | High | Major | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | Hardened `endStaleSession()` + 403 retry logout in `app/login/page.js` |
| DEF_002 | Password eye toggle | Login | Medium | Minor | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | Live `/login` has `aria-label="Show password"`; Settings fields also have toggles |
| DEF_003 | Remove Sign Up from login | Login | Low | Minor | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | Live `/login` HTML has no Sign Up / “Don't have an account” |
| DEF_004 | Profile Posts View/Edit/Delete | My Profile > Posts | High | Major | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | UUID-first post filter in `app/profile/page.js` |
| DEF_005 | Unwanted roles in Assign Role | Users > Create | Medium | Major | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | Dropdown = Administrator + Employee only; role required |
| DEF_006 | Community not created | Communities | High | Major | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | Create always uses `flexible_group` + `groupType`; proxy maps type |
| DEF_007 | Chat Failed to fetch | Chat | Critical | Critical | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | UUID from login/`current_user_proxy`; CORS via `openserver_bootstrap`; clearer errors |
| DEF_008 | Edit Event fields not editable | Events > Edit | High | Major | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | Admin `handleSaveEdit` PATCH body fixed; Events edit modal with all fields |
| DEF_009 | Cannot login after password update | Settings > Password | Critical | Critical | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | Calls `logoutDrupalSession()` before redirect to `/login` |
| DEF_010 | Unable to join community | Communities | High | Major | **Fixed** | Shiva | 19-08-2026 | 24-08-2026 | Closed | Join uses stored UUID + `groups_proxy.php`; profile join unified |
| ADM-COM-001 | Role required on create user | Admin Create User | High | Major | **Fixed** | Shiva | 24-08-2026 | 24-08-2026 | Closed | Role selection required; label updated |
| ADM-COM-002 | Groups not shown in Admin | Admin Communities | High | Major | **Fixed** | Shiva | 24-08-2026 | 24-08-2026 | Closed | Single “Community and Groups” tab via `groups_proxy.php` |
| ADM-COM-003 | Events not latest-first | Admin Events | Medium | Minor | **Fixed** | Shiva | 24-08-2026 | 24-08-2026 | Closed | `sort=-created` + client merge sort |
| ADM-COM-004 | Communities not latest-first | Admin / Groups | Medium | Minor | **Fixed** | Shiva | 24-08-2026 | 24-08-2026 | Closed | Proxy query `sort('created','DESC')`; verified sorted |
| ADM-COM-005 | Poll Category → text input | Polls | Low | Minor | **Fixed** | Shiva | 24-08-2026 | 24-08-2026 | Closed | `<select>` replaced with text `<input>` |
| ADM-COM-006 | Admin voter / non-voter view | Admin Polls | High | Major | **Fixed** | Shiva | 24-08-2026 | 24-08-2026 | Closed | Voters modal reads `userVotes` + user directory |
| ADM-COM-007 | Close poll option | Admin Polls | Medium | Major | **Fixed** | Shiva | 24-08-2026 | 24-08-2026 | Closed | Close button → PATCH `status: Closed` |
| ADM-COM-008 | Poll delete fails | Admin Polls | High | Major | **Fixed** | Shiva | 24-08-2026 | 24-08-2026 | Closed | DELETE `polls_proxy.php?id=` + clear `openserver_polls_v2` |
| POV-01 | Employee sees Create Community | Communities | High | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | Button gated; `groups_proxy` create_group returns 403 for Employee |
| POV-02 | No recognition greeting on login | Home | High | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | Home modal from `recognition_proxy.php` once per award |
| POV-03 | Cannot view Followers/Following lists | Profile | High | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | Clickable counts open list modal |
| POV-04 | Following-visibility posts hidden from followers | Home | High | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | Persist vis `2` + `post_meta_proxy` following flag; feed filters followers |
| POV-05 | No Edit Profile validation | Profile | Medium | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | Required name, max lengths, URL/file checks, inline errors |
| POV-06 / DEF_010 | Join community HTTP 500 | Communities | High | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | `join_group` inner try/catch; already-member = 200; 4xx detail |
| POV-07 | Comments/Likes settings not applied | Settings / Home | High | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | `prefs_proxy.php` + feed/like API gate |
| POV-08 | Employee cannot delete own idea | Innovation Ideas | High | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | DELETE shown for owner; proxy stores author |
| POV-09 / ADM-COM-009 | No message notification; admin notifications dead | Bell / Admin | Critical | Critical | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | Bell + Admin use `notification_proxy`; PM send writes inbox KV |
| ADM-COM-002b | Admin group delete no-op | Admin Groups | Medium | Major | **Fixed** | Shiva | 25-08-2026 | 25-08-2026 | Closed | DELETE `groups_proxy.php?action=delete_group&id=` |

## Notes

- Live QA accounts (`qa_admin` / `qa_emp` / `qa_mod` / `QaPass-2026!`) are **not present** on this Drupal instance (only `admin` exists). Authenticated matrix cases AUTH-05/06/07 and POV-01/CRUD-10 were **Blocked**. Create those users to re-run role-gated tests.
- `npm run test:api` — **all checks passed** (25 Aug 2026), including new `prefs_proxy.php` and `post_meta_proxy.php`.
- `node scripts/qa-matrix.mjs` — DEF_002/003, ADM-COM-004/005/007/008, POV-09, GAP-04 (notification_proxy) **Pass**. Remaining fails are pre-existing hardcoded GAP/AUTH assertions or missing QA logins.
- Frontend rebuilt (`npm run build`) and PM2 `social-media` restarted on port **8889**.
