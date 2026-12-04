# Full-Stack Architecture, Security, & UX Audit — Talkyy Live Chat App

This audit covers the complete backend (`Express`, `MongoDB/Mongoose`, `Socket.IO`, `Multer`, `Cloudinary`, `2FA`) and frontend (`React`, `Vite`, `Context API`, `E2EE/WebCrypto`, `WebRTC`) codebases.

---

## Executive Summary of Critical & High Risks

| Priority | Category | Issue | Impact |
| :--- | :--- | :--- | :--- |
| **Critical** | Auth / 2FA | `twoFactorToken` accepted by `Auth`, `/media`, and Socket.IO | **Complete 2FA bypass** with just a password |
| **Critical** | Secrets | Hardcoded live Cloudinary credentials in `cloudinary.js` | **Full media bucket takeover / deletion** |
| **Critical** | Socket.IO | Client-relayed message/delete/edit/reaction/poll mutations | **Unauthorized message deletion, spoofing, block bypass** |
| **Critical** | E2EE | "Generate New Backup" overwrites identity keypair | **Permanent loss of chat history decryption** |
| **Critical** | E2EE | `E2:` decryption accepts unauthenticated 2-part ciphertexts | **HMAC-stripping ciphertext tampering** |
| **High** | Idempotency | Non-unique `idempotencyKey` + TOCTOU in `sendMessage` | **Duplicate messages & Cloudinary uploads on retry** |
| **High** | Idempotency | `votePoll` implicit toggle + TOCTOU + `NaN` optionIndex | **Votes flip/corrupt on retry or concurrent requests** |
| **High** | AuthZ | `/media/:filename` fail-open when `Message` is `null` | **Any logged-in user can download deleted attachments** |
| **High** | Security | CORS allows any `*.vercel.app` origin with `credentials: true` | **Cross-origin session/data/vault theft** |
| **High** | Security | `X-Forwarded-For` spoofable in `rateLimiter.js` | **Unlimited brute-force on login, 2FA, & forgot-password** |
| **High** | Privacy | `-password` projection leaks `vault`, `backupCodes`, `resetToken` | **Peer users receive victim's encrypted key vault & tokens** |
| **High** | Chat Flow | Split HTTP/Socket paths + missing `Send` dedup + chat-switch race | **Desynced timelines, duplicate bubbles, cross-chat leaks** |

---

## 1. Security, Authentication & Account Management

### 1.1 [Critical] Complete 2FA Bypass via `twoFactorToken`
- **Where:** [user.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/user.controller.js#L103-L108), [Auth.js](file:///d:/React%20practice/Live%20Chat%20app/backend/middleware/Auth.js#L19-L34), [server.js](file:///d:/React%20practice/Live%20Chat%20app/backend/server.js#L136-L143), [server.js](file:///d:/React%20practice/Live%20Chat%20app/backend/server.js#L272-L295)
- **Root Cause:** `userLogin` signs `twoFactorToken` with `process.env.JWT_SECRET` (`{ _id, action: "2fa_verify" }`, no `tokenVersion`). `Auth`, `/media/:filename`, and `io.use` do not check `decoded.action` or `tokenType`, and skip `tokenVersion` verification when `decoded.tokenVersion === undefined`.
- **Exploit:** An attacker with only a victim's password can take the `twoFactorToken` from `POST /login` and use it directly as an `Authorization: Bearer` token on all protected APIs and Socket.IO.
- **Fix:** Sign `twoFactorToken` with a distinct secret/purpose claim (`tokenType: "auth"` required in `Auth`, `/media`, and `io.use`) and reject any token missing `tokenVersion` (`(user.tokenVersion ?? 0) !== decoded.tokenVersion`).

### 1.2 [Critical] Hardcoded Live Cloudinary Credentials
- **Where:** [cloudinary.js](file:///d:/React%20practice/Live%20Chat%20app/backend/utils/cloudinary.js#L5-L9)
- **Root Cause:** Production `cloud_name`, `api_key`, and `api_secret` are hardcoded as fallback strings.
- **Fix:** Rotate the Cloudinary API key/secret immediately, remove hardcoded fallbacks, and require environment variables.

### 1.3 [High] Overly Permissive CORS (`*.vercel.app` & Non-Prod Wildcard)
- **Where:** [server.js](file:///d:/React%20practice/Live%20Chat%20app/backend/server.js#L46-L62)
- **Root Cause:** `credentials: true` is allowed for any `*.vercel.app` subdomain in production and any origin when `NODE_ENV !== 'production'`.
- **Fix:** Replace the `.vercel.app` wildcard with an explicit `CLIENT_URL` allowlist.

### 1.4 [High] 2FA Account Takeover / Lockout via `setupTwoFactor` & `disableTwoFactor`
- **Where:** [user.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/user.controller.js#L1034-L1161)
- **Root Cause:** `setupTwoFactor` / `confirmTwoFactor` do not check if 2FA is already enabled or require a password; `disableTwoFactor` accepts *either* password *or* a single code without `lastUsedTimeStep` replay protection and doesn't increment `tokenVersion`.
- **Frontend Mismatch:** [TwoFactorModal.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/TwoFactorModal.jsx#L112) calls `disable2FA(password)` without `code`.
- **Fix:** Block `setupTwoFactor`/`confirmTwoFactor` when `twoFactor.enabled` is true; require both password and valid TOTP/backup code (with replay check) to disable 2FA, and increment `tokenVersion`.

### 1.5 [High] Rate Limiter Bypass via `X-Forwarded-For`
- **Where:** [rateLimiter.js](file:///d:/React%20practice/Live%20Chat%20app/backend/middleware/rateLimiter.js#L48-L55)
- **Root Cause:** Reads raw `req.headers["x-forwarded-for"]` (leftmost IP, client-spoofable) instead of Express's `req.ip` (which respects `trust proxy`).
- **Fix:** Use `req.ip` and back rate limiting with Redis for multi-instance deployments.

### 1.6 [High] Sensitive User Data Exposure (`vault`, `backupCodes`, `resetPasswordToken`, `password`)
- **Where:** [user.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/user.controller.js#L219-L233), [user.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/user.controller.js#L644-L652), [user.model.js](file:///d:/React%20practice/Live%20Chat%20app/backend/models/user.model.js#L69-L199), [Chat.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/Chat.controller.js#L67-L122), [message.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/message.controller.js#L30-L199)
- **Root Cause:** `uploadImage` returns the unprojected `User` document (including `password` hash); `acceptRequest`, `Chat.controller`, and `message.controller` use `"-password"` instead of a strict allowlist, leaking peers' `identity.vault`, `twoFactor.backupCodes`, `resetPasswordToken`, `tokenVersion`, and `blockedUsers`.
- **Fix:** Set `select: false` on sensitive fields in `user.model.js` and use an explicit public field allowlist (`_id name userName avtar isOnline lastSeen publicKey`) in all `.populate()` / `.select()` calls.

### 1.7 [High] NoSQL Injection & Enumeration in `forgotPassword` + Auth Enumeration
- **Where:** [user.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/user.controller.js#L32-L100), [user.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/user.controller.js#L392-L468), [user.routes.js](file:///d:/React%20practice/Live%20Chat%20app/backend/routes/user.routes.js#L70)
- **Root Cause:** `/password/forgot` has no `express-validator` rule, allowing `{ email: { $ne: null } }`. Responses also distinguish existing vs non-existing accounts in `forgotPassword`, `userLogin`, and `userRegister`.

### 1.8 [Medium] Additional Backend Hardening Gaps
- **250MB Global Body Limit:** `express.json({ limit: '250mb' })` in [server.js](file:///d:/React%20practice/Live%20Chat%20app/backend/server.js#L69-L70) allows unauthenticated memory-exhaustion DoS. Lower to `1mb`.
- **Weak JWT Fallback & 2FA Key Fallback:** [server.js](file:///d:/React%20practice/Live%20Chat%20app/backend/server.js#L269) falls back to `"jwt_secret_key"`; [twoFactor.utils.js](file:///d:/React%20practice/Live%20Chat%20app/backend/utils/twoFactor.utils.js#L8-L11) falls back to a hardcoded master key. Fail fast if secrets are missing.
- **Multer Magic Bytes & Avatar Limits:** [multer.js](file:///d:/React%20practice/Live%20Chat%20app/backend/middleware/multer.js#L79-L145) skips magic-byte checks for `.enc`/`.bin`/`.txt`/`.csv`, rejects `.wav`/`.webm`/`.mov`/`.mkv`/`.m4a`/`.aac`, and applies a 220MB limit to avatar uploads.
- **Blocked Users:** `Alluser` and `sendRequest` in [user.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/user.controller.js#L318-L570) do not enforce `blockedUsers`.
- **Password Policy & Validators:** `/register` only checks `min: 8` while password update/reset require uppercase+lowercase+digit; `/changePassword` and `/resetIdentity` crash with 500 if `oldpassword`/`password` is omitted.

---

## 2. Idempotency in Chat & Concurrency

### 2.1 [High] Non-Unique `idempotencyKey` & TOCTOU Race in `sendMessage`
- **Where:** [Message.model.js](file:///d:/React%20practice/Live%20Chat%20app/backend/models/Message.model.js#L20-L25), [message.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/message.controller.js#L20-L134)
- **Root Cause:** `idempotencyKey` is `sparse: true, index: true` (not unique). Two concurrent retries pass `Message.findOne(...)` simultaneously, upload to Cloudinary twice, and insert two messages.
- **Fix:** Add a unique partial index `{ Sender: 1, chatId: 1, idempotencyKey: 1 }` (`partialFilterExpression: { idempotencyKey: { $type: "string" } }`) and handle MongoDB `11000` by returning the existing message.

### 2.2 [High] No Frontend In-Flight Lock, Client Idempotency Key, or HTTP/Socket Dedup
- **Where:** [Message.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/Message.jsx#L67-L74), [Message.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/Message.jsx#L302-L354), [MessageState.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/contexts/MessageContext/MessageState.jsx#L52-L53)
- **Root Cause:**
  1. `sendMessageRaw` has no `isSending` lock and does not disable the Send button during encryption/upload.
  2. `setMessage('')` and `setMedia(null)` only run `if (socket.current)`—if offline/reconnecting, the composer keeps the sent message.
  3. Frontend never generates/sends `idempotencyKey`, and `MessageState.Send` appends `res.data.data` without checking if `"message received"` already added `_id`.
- **Fix:** Generate a `crypto.randomUUID()` `idempotencyKey` per send attempt, lock/disable the send button while in flight, clear composer unconditionally on HTTP success, and deduplicate by `_id` in `Send`.

### 2.3 [High] `votePoll` Implicit Toggle, TOCTOU Race & `NaN` Option Index Bug
- **Where:** [message.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/message.controller.js#L439-L499)
- **Root Cause:** Uses two separate `updateOne` calls (`$pull` then `$addToSet`) based on an in-memory read, toggles on retry, and checks `typeof optionIndex !== "number"` without `Number.isInteger` (`NaN` passes).
- **Fix:** Validate `Number.isInteger(optionIndex)`, use explicit vote action/idempotency, and perform the update atomically.

### 2.4 [Medium] `reactToMessage` Toggle & Concurrent Duplicate Reactions
- **Where:** [message.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/message.controller.js#L369-L437)
- **Root Cause:** Read-then-write allows concurrent requests to `$push` duplicate reactions for the same user, and retries toggle reactions off.

### 2.5 [Medium] Concurrent `AccessChat` Creates Duplicate 1-to-1 Chats
- **Where:** [Chatroom.model.js](file:///d:/React%20practice/Live%20Chat%20app/backend/models/Chatroom.model.js#L11-L20), [Chat.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/Chat.controller.js#L63-L114)
- **Root Cause:** No unique index enforces 1-to-1 chat uniqueness, so concurrent `AccessChat` calls create two rooms for the same pair.
- **Fix:** Store a canonical `directKey` (`minId_maxId`) with a unique partial index (`isGroup: false`).

---

## 3. Chat Flow, Real-Time Architecture & Authorization

### 3.1 [Critical] Client-Relayed Socket.IO Mutations & Block Bypass
- **Where:** [server.js](file:///d:/React%20practice/Live%20Chat%20app/backend/server.js#L401-L497)
- **Root Cause:** Socket.IO blindly relays client-emitted `new message`, `edit message`, `delete message`, `new reaction`, and `poll update` to chat members without verifying DB state, ownership (`delete message` only checks chat membership!), 1-hour windows, or `blockedUsers` in `new message`.
- **Fix:** Emit all real-time message/reaction/poll/read events **server-side** directly from `message.controller.js` via `req.app.get('io')` after DB persistence, and remove client-relayed mutation events.

### 3.2 [High] `/media/:filename` Fail-Open on Deleted/Orphaned Attachments
- **Where:** [server.js](file:///d:/React%20practice/Live%20Chat%20app/backend/server.js#L101-L174)
- **Root Cause:** `deleteMessage` (`forEveryone: true`) clears `message.media = ""` without deleting the disk file. When `/media/:filename` queries `Message.findOne({ media: { $regex: escapedName } })` and gets `null`, `if (message)` is false—skipping the membership check and serving the file to **any** authenticated user. Also accepts JWT in `req.query.token`.
- **Fix:** Deny access (403/404) when no matching `Message` is found, delete physical files on `forEveryone` / `DeleteGroup`, use exact filename matching, and remove `req.query.token`.

### 3.3 [High] Out-of-Order / Cross-Chat Message Leakage on Rapid Switching
- **Where:** [MessageState.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/contexts/MessageContext/MessageState.jsx#L63-L114), [AllchatMsg.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/AllchatMsg.jsx#L99-L119)
- **Root Cause:** `AllMessages` and `LoadOlderMessages` lack `AbortController` and `activeChatIdRef` checks. Switching chats while a previous fetch is pending lets old messages overwrite `Allmsg`, which `AllchatMsg` then marks as read under the *new* `selectedchat._id`.

### 3.4 [High] Socket.IO Lifecycle Bugs (`SocketStates.jsx`, `ChatBox.jsx`, `Chat.jsx`)
- **Where:** [SocketStates.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/contexts/Socket.io.Context/SocketStates.jsx#L66-L120), [ChatBox.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/ChatBox.jsx#L52-L57), [Chat.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/Chat.jsx#L34-L253)
- **Root Cause:**
  - Consumers depend on mutable `socket` ref instead of `socketInstance` / `isConnected` (`ChatBox` omits `isConnected`).
  - `s.on("reconnect")` is dead code in Socket.IO v4 (it fires on `s.io`).
  - `Chat.jsx` tears down and re-attaches all 8 listeners on every `chat`/`selectedchat` update.
  - `ChatBox.jsx` and `VideoCall.jsx` call `.off(event)` without handler references, stripping sibling listeners.

### 3.5 [High/Medium] WebRTC Call Signaling & Reliability Flaws
- **Where:** [server.js](file:///d:/React%20practice/Live%20Chat%20app/backend/server.js#L522-L765), [GroupCall.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/GroupCall.jsx#L146-L360), [VideoCall.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/VideoCall.jsx#L122-L185)
- **Root Cause:**
  - Server does not verify active call/room membership on `answerCall`, `endCall`, `cameraToggle`, `groupCallSignal`, `groupCameraToggle`, `groupMuteToggle`, and lets clients spoof `user` / `chatName` in group calls.
  - Frontend `GroupCall` drops peer signals if `streamRef.current` isn't ready yet, lacks `peer.on('error')`/`close`, and leaks tracks on abrupt unmount.

### 3.6 [Medium] Data Consistency, Unread Counts & Performance
- **Global `Message.status = "read"`:** [Message.model.js](file:///d:/React%20practice/Live%20Chat%20app/backend/models/Message.model.js#L26-L58) & `markAsRead` set `status: "read"` globally (even when the sender calls it) instead of per-user `readBy`.
- **Sort Mismatch & `Chat.save()` Races:** `deleteMessage` sorts `prevMessage` by `createdAt` while `allMessages` paginates by `_id`; `Chat.save()` overwrites concurrent member/admin/lastMessage updates.
- **Unbounded Queries & Missing Indexes:** `fetchChat` has no pagination/limit, and `ChatRoom` / `Message` lack `{ members: 1, updatedAt: -1 }` and `{ chatId: 1, _id: -1 }` indexes.
- **Frontend Churn:** `Chat.jsx` calls `Allchat()` on every incoming message; `AllchatMsg.jsx` forces `scrollToBottom()` on reactions/edits/read-receipts; `markedReadRef` is never cleared on user change or failed `ReadBy`.
- **Inconsistent Group Admin Checks:** `RemovefromGroup` and `UploadGroupIcon` in [Chat.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/Chat.controller.js#L274-L681) check `admins` but omit `creator`.

---

## 4. End-to-End Encryption (E2EE) & Key Management

### 4.1 [Critical] "Generate New Backup" Destroys Existing Identity Keypair
- **Where:** [Account.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/Account.jsx#L861-L870), [UserState.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/contexts/UserContext/UserState.jsx#L110-L145)
- **Root Cause:** Clicking `"Generate New Backup"` opens `KeySetupModal`, which calls `performInitialSetup` -> `generateNewIdentityKey(uid)`, overwriting the user's P-256 ECDH keypair and breaking decryption of all past messages.
- **Fix:** Re-wrap the existing local identity private key with the new recovery secret instead of generating a new keypair.

### 4.2 [Critical] Unauthenticated `E2:` Ciphertext Downgrade (HMAC Stripping)
- **Where:** [EncryptionUtils.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/utils/EncryptionUtils.js#L50-L55), [encrypt.worker.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/utils/encrypt.worker.js#L39-L44)
- **Root Cause:** When `parts.length === 2`, both decryptors skip HMAC-SHA256 verification and decrypt raw AES-CBC, allowing ciphertext tampering if `.mac` is stripped.
- **Fix:** Reject 2-part `E2:` payloads (or migrate to WebCrypto AES-GCM).

### 4.3 [High] Group Key Rotation & Distribution Flaws
- **Where:** [ChatState.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/contexts/ChatContext/ChatState.jsx#L353-L440), [cryptoKeys.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/utils/cryptoKeys.js#L413-L446)
- **Root Cause:** `AddinGroup` and `RemoveFromGroup` swallow key-wrapping errors; `LeaveGroup` rotates keys *before* leaving and `createGroupKeyWraps` still includes a wrap for the leaving user (`groupKeys[uid]`), violating forward secrecy.

### 4.4 [High] Plaintext Private Key in `localStorage` & Unvalidated Vault Updates
- **Where:** [cryptoKeys.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/utils/cryptoKeys.js#L147-L209), [user.controller.js](file:///d:/React%20practice/Live%20Chat%20app/backend/controller/user.controller.js#L860-L907)
- **Root Cause:** Long-term ECDH private JWK is stored in `localStorage` and not cleared on logout; `updateIdentityVault` skips ciphertext/KDF validation and makes `expectedVersion` optional.

### 4.5 [Medium] Media Encryption Memory Bomb, MIME Leak & Blob URL Leaks
- **Where:** [EncryptionUtils.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/utils/EncryptionUtils.js#L157-L255), [Message.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/Message.jsx#L222)
- **Root Cause:** 150MB files are base64-encoded in memory, `.enc` files are uploaded with the original `file.type` (leaking MIME type), and `URL.createObjectURL` blobs are never revoked.

---

## 5. UI/UX & Reliability Bugs

1. **[High] Broken `"Forgot password?"` Link (404):** [LoginForm.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/LoginForm.jsx#L284) links to `/forgot-password`, but [App.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/App.jsx#L49) defines `/password/forgot`.
2. **[High] Hardcoded `http://localhost:4000` URLs:** Present in [MessageState.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/contexts/MessageContext/MessageState.jsx#L23), [Chat.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/Chat.jsx#L426-L431), [AllchatMsg.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/AllchatMsg.jsx#L201-L315), [Message.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/Message.jsx#L112), [VideoCall.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/VideoCall.jsx#L8), and [GroupCall.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/GroupCall.jsx#L9).
3. **[High] Null-Pointer Crash Risks:** `getOtherUser(...)._id` without `?.` in [ChatBox.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/ChatBox.jsx#L200-L212); `m.message.trim()` without null guard in [AllchatMsg.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/AllchatMsg.jsx#L212).
4. **[High] `Yesmodal` Missing `modalType`:** Delete Group & Leave Group in [ChatBox.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/ChatBox.jsx#L218-L240) open `Yesmodal` without setting `modalType`.
5. **[Medium] Auth & State Leaks:** [protected.routes.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/routes/protected.routes.jsx#L4-L8) accepts `"undefined"`/`"null"` token strings; [Api.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/contexts/Api.js#L18-L32) hard-reloads on any 401; `logout` leaves modal/vault/identity states dirty across account switches.
6. **[Medium] UX & Accessibility:**
   - [GroupSetting.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/GroupSetting.jsx#L315) rename input cannot be cleared to empty.
   - `SignUp.jsx` vs `Account.jsx` have mismatched password rules and gender options (`other` missing in `SignUp`).
   - `VideoCall.jsx` & `GroupCall.jsx` use blocking `window.alert()`.
   - Modals lack `role="dialog"`, `aria-modal="true"`, `Escape` key handling, and focus traps; `Chat.jsx` / `ChatBox.jsx` use clickable `<div>`s instead of `<button>`s.
   - [ErrorBoundary.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/ErrorBoundary.jsx#L72-L88) exposes raw error strings in production.
   - `await encryptMessage(...)` in [Message.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/components/Message.jsx#L326) sits outside `try/catch`.

---

## 6. QA & Testing Architecture (ESLint, Vitest, Playwright)

Before applying fixes, a full-stack QA & regression test harness was established to verify every phase objectively.

### 6.1 Test Stack & Configuration
| Layer | Tooling | Config / Entry | Scripts |
| :--- | :--- | :--- | :--- |
| **Backend Lint** | ESLint (`@eslint/js`, Node ESM) | [backend/eslint.config.js](file:///d:/React%20practice/Live%20Chat%20app/backend/eslint.config.js) | `cd backend && npm run lint` |
| **Backend Unit/API** | Vitest + Supertest | [backend/vitest.config.js](file:///d:/React%20practice/Live%20Chat%20app/backend/vitest.config.js) | `cd backend && npm test` |
| **Frontend Lint** | ESLint + React Hooks + Refresh | [frontend/eslint.config.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/eslint.config.js) | `cd frontend && npm run lint` |
| **Frontend Unit/UI** | Vitest + Testing Library + jsdom | [frontend/vitest.config.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/vitest.config.js), [setup.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/tests/setup.js) | `cd frontend && npm test` |
| **E2E Browser** | Playwright (Chromium) | [frontend/playwright.config.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/playwright.config.js) | `cd frontend && npm run test:e2e` |

### 6.2 Current QA Suites & Baseline Results
1. **Backend Security Suite ([phase1.security.test.js](file:///d:/React%20practice/Live%20Chat%20app/backend/tests/phase1.security.test.js))** — *Baseline: 1 passed, 5 failed (reproducing Phase 1 breaches)*
   - Rejects `twoFactorToken` (`action: "2fa_verify"`) on `Auth`-protected routes *(currently fails: returns 200)*.
   - Rejects tokens missing `tokenVersion` claim *(currently fails: returns 200)*.
   - Accepts valid `tokenType: "auth"` tokens with matching `tokenVersion` *(passes)*.
   - Prevents `rateLimiter` bypass via spoofed `X-Forwarded-For` headers *(currently fails: returns 200 instead of 429)*.
   - Verifies `cloudinary.js` has no hardcoded production credentials *(currently fails: falls back to `dchfzng55`)*.
   - Rejects NoSQL operator injection (`{ email: { $ne: null } }`) in `POST /password/forgot` *(currently fails: not validated)*.
2. **Frontend Unit Suite ([phase1.frontend.test.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/tests/phase1.frontend.test.jsx))** — *Baseline: 2 passed, 1 failed*
   - `ProtectedRoute` redirects to `/login` when token is missing *(passes)*.
   - `ProtectedRoute` redirects to `/login` when token is `"undefined"` or `"null"` *(currently fails: renders protected route)*.
   - `EncryptionUtils` `E2:` authenticated encryption/decryption round-trip *(passes)*.
3. **Playwright E2E Suite ([smoke.spec.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/e2e/smoke.spec.js))** — *Baseline: 2 passed, 1 failed*
   - Home page `/` renders with zero uncaught page errors *(passes)*.
   - Unauthenticated visit to `/chat` redirects to `/login` *(passes)*.
   - `"Forgot password?"` link on `/login` navigates to `/password/forgot` without 404 *(currently fails: navigates to `/forgot-password`)*.
4. **ESLint Baseline**
   - Backend: 6 errors (`no-unused-vars` in `message.controller.js`, `user.controller.js`, `error.middleware.js`, `chat.routes.js`).
   - Frontend: 5 errors (unused `getApiBaseUrl`) + 28 `react-hooks` / `react-refresh` warnings.

### 6.3 Testing Flow & Verification Gate (Per Phase)
For every remediation phase:
1. **Red (Pre-Fix):** Write/extend Vitest & Playwright assertions for the target phase vulnerabilities/bugs and confirm they reproduce the failure.
2. **Implement:** Apply the phase fixes cleanly in `backend/` and/or `frontend/`.
3. **Green (Post-Fix):** Run all 5 verification gates and require 0 failures before moving to the next phase:
   - `cd backend && npm run lint && npm test`
   - `cd frontend && npm run lint && npm test`
   - `cd frontend && npm run test:e2e`

---

## Recommended One-by-One Remediation Roadmap

1. **Phase 1 — Emergency Security & Secrets (Backend):**
   - Rotate & remove hardcoded Cloudinary credentials; fail fast on missing `JWT_SECRET` / `TWO_FACTOR_ENCRYPTION_KEY`.
   - Fix the `twoFactorToken` 2FA bypass & `tokenVersion` checks in `Auth.js`, `/media/:filename`, and `io.use`.
   - Fix `/media/:filename` fail-open authorization & delete physical media on `forEveryone` / `DeleteGroup`.
   - Lock down CORS (`*.vercel.app` removal), `rateLimiter.js` (`req.ip`), 250MB JSON body limit, and `forgotPassword` NoSQL injection.
   - **QA Gate:** Expand `phase1.security.test.js` with CORS, `/media/:filename`, and body-limit tests; all backend Vitest + ESLint checks must pass.
2. **Phase 2 — Account, 2FA & Data Privacy:**
   - Replace `"-password"` projections with explicit safe allowlists and `select: false` on `user.model.js` sensitive fields.
   - Harden `setupTwoFactor` / `confirmTwoFactor` / `disableTwoFactor` and align `TwoFactorModal.jsx`.
   - Enforce `blockedUsers` in `Alluser` / `sendRequest`, align password policies, and fix `LoginForm.jsx` `/password/forgot` route.
   - **QA Gate:** Add Vitest tests for 2FA setup/disable + projection sanitization, fix `ProtectedRoute`, and pass Playwright `/password/forgot` E2E test.
3. **Phase 3 — Chat Idempotency & Server-Authoritative Real-Time Flow:**
   - Add unique partial index on `idempotencyKey` (`Message.model.js`) and `directKey` (`Chatroom.model.js`).
   - Move Socket.IO message/edit/delete/reaction/poll/read broadcasts into `message.controller.js` (removing client-relayed mutation spoofing).
   - Fix `votePoll` & `reactToMessage` atomicity/validation, and add frontend `isSending` lock + `clientMessageId` + `Send` deduplication + `AllMessages` `AbortController`.
   - **QA Gate:** Add Vitest concurrency/idempotency tests (`sendMessage`, `votePoll`, `reactToMessage`, `Send` dedup) and Playwright multi-send/chat-switch E2E tests.
4. **Phase 4 — E2EE Key Integrity & Security:**
   - Fix `"Generate New Backup"` in `Account.jsx` so it re-wraps the existing key instead of overwriting it.
   - Remove 2-part unauthenticated `E2:` decryption fallback.
   - Fix `LeaveGroup` / `AddinGroup` / `RemoveFromGroup` key rotation & `updateIdentityVault` validation.
   - **QA Gate:** Add Vitest crypto regression tests for 2-part `E2:` rejection, backup re-wrap key preservation, and `updateIdentityVault` validation.
5. **Phase 5 — Socket.IO, WebRTC & UI/UX Polish:**
   - Fix `SocketStates.jsx` (`socketInstance`, `s.io.on("reconnect")`), `Chat.jsx` listener churn, and `ChatBox.jsx` `.off(event, handler)`.
   - Harden WebRTC call authorization & `GroupCall` stream-ready queuing.
   - Fix hardcoded `localhost:4000` URLs, null crashes, `Yesmodal` `modalType`, `GroupSetting` rename input, logout cleanup, and accessibility.
   - **QA Gate:** Add component & Playwright E2E tests for `Yesmodal`, `GroupSetting`, logout state reset, and 0 ESLint errors/warnings.

---

## 7. Remediation & Final QA Verification Summary

All 6 remediation phases have been implemented and verified against ESLint, Vitest, Vite production build, and Playwright E2E checks:

| Phase | Scope | Status | Verification Suite |
| :--- | :--- | :--- | :--- |
| **Phase 1** | 2FA token scope & `tokenVersion`, Cloudinary secrets, CORS, `rateLimiter`, `1mb` body limit, `/media/:filename` fail-closed, `forgotPassword` NoSQLi | **Resolved** | [phase1.security.test.js](file:///d:/React%20practice/Live%20Chat%20app/backend/tests/phase1.security.test.js) (10/10) |
| **Phase 2** | `select: false` on sensitive fields, public user field allowlists, 2FA setup/disable hardening, `blockedUsers` enforcement, `/password/forgot` route & `ProtectedRoute` | **Resolved** | [phase2.account.test.js](file:///d:/React%20practice/Live%20Chat%20app/backend/tests/phase2.account.test.js) (6/6), [phase1.frontend.test.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/tests/phase1.frontend.test.jsx) (3/3), [smoke.spec.js](file:///d:/React%20practice/Live%20Chat%20app/frontend/e2e/smoke.spec.js) (3/3) |
| **Phase 3** | Unique partial indexes (`idempotencyKey`, `directKey`), atomic poll/reaction/edit/delete handlers, server-authoritative Socket.IO emits, frontend `isSending` lock, `Send` dedup & `AbortController` | **Resolved** | [phase3.idempotency.test.js](file:///d:/React%20practice/Live%20Chat%20app/backend/tests/phase3.idempotency.test.js) (4/4), [phase3.chatflow.test.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/tests/phase3.chatflow.test.jsx) (2/2) |
| **Phase 4** | Safe recovery key re-wrap (`performInitialSetup`), strict 3-part `E2:` HMAC verification, `updateIdentityVault` bounds & `expectedVersion`, group leave forward secrecy | **Resolved** | [phase4.vault.test.js](file:///d:/React%20practice/Live%20Chat%20app/backend/tests/phase4.vault.test.js) (1/1), [phase4.e2ee.test.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/tests/phase4.e2ee.test.jsx) (2/2) |
| **Phase 5** | Socket.IO v4 `s.io.on("reconnect")`, `ChatBox` handler cleanup & `modalType`, group call DB identity/participant checks, `getSafeMediaUrl`, `GroupSetting` input, `toast.error` alerts, `ErrorBoundary` dev-only errors | **Resolved** | [phase5.ui.test.jsx](file:///d:/React%20practice/Live%20Chat%20app/frontend/src/tests/phase5.ui.test.jsx) (2/2) |
| **Phase 6** | `RemovefromGroup`/`UploadGroupIcon` creator parity, `addtoGroup` ObjectId validation, `fetchChat` bounds, `activeDirectCalls` 1:1 call tracking, `Api.js` 401 exemptions, `SignUp` password/gender parity, `URL.revokeObjectURL`, `Chat.jsx` listener optimization | **Resolved** | [phase6.hardening.test.js](file:///d:/React%20practice/Live%20Chat%20app/backend/tests/phase6.hardening.test.js) (2/2) |
