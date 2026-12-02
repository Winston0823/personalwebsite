# Sandbox workspace and private notes

`/sandbox` is the workspace. The left project drawer selects a prototype (currently TTOA); the right drawer contains its live style controls. Both collapse to edge tabs without remounting the running app. `/sandbox/ttoa` remains a direct link to the same workspace. Open in new tab always opens `https://fishermannose.vercel.app/`. The embedded preview can still use the local adapter for live editing.

## Guest privacy

The server creates a random 256-bit guest cookie, HttpOnly and SameSite=Lax, valid for a year. Only a SHA-256 hash is stored alongside notes. GET filters private comments by that identity on the server. Public comments are readable by all visitors; identity hashes are never returned, and another guest never receives private comment text. Author context is only returned to its author or the owner. Clearing cookies or using another browser creates a new identity, so guests lose access to their old notes. Guests should keep their browser profile private.

Owner access uses `SANDBOX_OWNER_KEY`, a private server environment variable with at least 32 characters. A local random key has been generated in ignored `.env.local`. The owner session endpoint at `/api/sandbox/notes/owner` accepts the key; owner access is no longer exposed in the comment UI. Owner sessions are HttpOnly, SameSite=Strict, signed with the secret, and expire in eight hours. Rotate the key to revoke all owner sessions. Do not prefix it with `NEXT_PUBLIC_` or commit it.

Both the author and owner can move or delete a note. Position updates use the same server-side ownership checks as deletion and reject invalid coordinates. Writes check same-origin requests. Note length is limited to 1,000 characters, request bodies to 16 KB, and each browser identity to 20 posts per hour. The form includes a hidden spam trap. Guest rate limits discourage casual spam; production can add an edge rate limiter or challenge if abuse occurs.

Notes include the active device and style settings for later review. These are inert JSON, never executed as CSS or code. Note text renders as escaped React text.

## Storage and deployment

Local notes persist in ignored `.data/sandbox/notes.json`. Atomic replacement and a process queue serialize writes on one Node server. `SANDBOX_NOTES_DIR` can point to private persistent storage when self-hosting a single Node instance. Never place it in `public` or a directory served by the web server. Back up the directory separately.

The file store is **not suitable for multiple application instances or ephemeral serverless filesystems**. On Vercel, notes fail closed unless a storage directory is configured. Do not configure a temporary directory as a workaround: provision durable database storage and replace the `noteStore` implementation before enabling notes there. The UI retains the draft and shows posting failures rather than claiming that a note was saved. No public deployment has been changed.

The owner key must be configured separately in production. Restart/rebuild after changing environment variables. Browser cookies use Secure on HTTPS.

## Interaction

The bottom-right island contains only the Add comment tool. A separate eye control has an explicit Show comments / Hide comments label. Click the tool or press C to enter placement mode; clicking anywhere on the canvas opens a composer at that position. Posting saves the comment and contracts it into a pin using the same comment icon as the toolbar. Clicking a pin opens the comment. Placement uses a comment icon cursor. Drag your own pin or an open comment’s header grip to reposition it; positions save on release and failed saves restore the prior position. Focus a pin and use arrow keys to nudge it (Shift for larger steps). Public readers cannot move other people’s comments. The composer supports Ctrl/Command + Enter to post. Escape cancels placement or closes the current composer without collapsing the drawers. Outside placement mode, the comment layer leaves the running prototype interactive. Mouse clicks do not add focus outlines; keyboard navigation uses a compact ring and the composer uses a subtle focus border.

Every expanded comment, including drafts, has a lock/globe privacy toggle beside the close button. On means only the author and Winston can read it; off makes it public to visitors. New comments default to private, and legacy notes without a visibility field remain private. Only the author or authenticated owner can edit the text, change privacy, or delete a comment. The bottom-left Edit action opens the same auto-growing composer with Save and Cancel. Failed saves retain the text. Editing preserves the comment’s version, position, and privacy. Public readers cannot change another guest's comment. Changes persist on the server; other visitors receive the current visibility on their next load. The expanded header shows Comment for v1 instead of a date/status line. New comments persist their prototype version; legacy comments without a version are shown as v1. Comment options is removed.

Sandbox drawers use straight borders while the navigation retains the portfolio's line boil. Style editor categories use keyboard-accessible disclosure sections, preserving their controls and settings when collapsed. The plain phone uses a 402 × 786 silhouette with a 54-pixel Dynamic Island area, a 390 × 694 game viewport, and a small home-indicator area. The game retains its native 9:16 ratio without letterboxing inside a taller iframe. There is no metal corner treatment or browser/link bar. Fisherman's Nose defaults to Camera / face tracking; the visitor starts the app before camera access is requested.

## Workspace polish

Project and inspector widths can be dragged, nudged with arrow keys (Shift for larger steps), or reset with Home/double-click. Widths persist in browser storage. Panels become overlays on narrow screens. The header centers device selection between the project/version and prototype actions. Fit and Actual Size remain accessible in the bottom sizing strip and simulator hover toolbar. Fit measures the canvas and its actual insets. Drag the percentage to scrub zoom, use arrow keys for 1% steps (Shift for 10%), or double-click/Home to Fit. End returns to 100%. There are no live-status dots or camera controls in the bottom strip. Actual Size scrolls without changing the app viewport.

Comments can live anywhere on the canvas. Canvas comments keep canvas-relative coordinates. Dropping a comment onto the app asks its trusted iframe adapter to capture the DOM target and offset (or document position); moving it outside detaches it. The adapter reports geometry on window/nested-container scroll, resize and DOM layout changes. The pin follows its target, and hides when the target leaves the viewport or disappears. Canvas-rendered graphics attach to the canvas coordinate, not to individual moving game objects. Old notes without an attachment keep their screen-relative placement. The expanded comment window is bounded independently to the canvas.

Content tracking is implemented in `integrations/ttoa/comment-anchors.ts`, installed in the local TTOA adapter and included in `sandbox-bridge.patch`. Additional prototypes need this adapter to support content scrolling; previews without it fall back to screen anchoring. Only geometry passes through the origin-checked message channel. The normal standalone prototype is unchanged. Deploying the updated TTOA adapter is needed for content tracking on its hosted build.

The inspector uses starting presets and per-section resets. Save/naming/export and the preset-status label are removed. Suggest current loadout to Winston saves a private feedback note with the exact settings snapshot, version and device. It appears immediately as a private comment with a palette summary and Try this loadout action. Suggestions are accessible to their author and the owner; no email or external notification is sent. The server validates suggested settings.


Run `node --experimental-strip-types --test scripts/sandbox-geometry.test.mjs scripts/sandbox-notes.test.mjs scripts/sandbox-loadouts.test.mjs scripts/sandbox-notes-api.test.mjs` against the running local server to verify identity filtering, owner sessions, loadout validation, and API access checks. The API integration test creates and removes its own temporary note.
