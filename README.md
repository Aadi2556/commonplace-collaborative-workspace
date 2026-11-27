# Collaborative Workspace

A collaborative document workspace built with Next.js, Auth.js, Prisma, Tiptap, Yjs, and Hocuspocus.

## Architecture

```text
Browser
  ├─ Next.js App Router ── PostgreSQL (Prisma)
  │    └─ Auth.js session + short-lived document-scoped realtime tokens
  └─ Tiptap + Yjs ── WebSocket ── Hocuspocus ── PostgreSQL Yjs binary state
```

The realtime service runs separately from Next.js because serverless request handlers are not suitable for long-lived WebSocket connections. Hocuspocus validates signed, short-lived tokens, rechecks document access against PostgreSQL, makes viewers read-only, and persists debounced Yjs state. Yjs binary state is the collaboration source of truth.

## Getting started

Requirements: Node.js 20.9+ and PostgreSQL.

1. Copy `.env.example` to `apps/web/.env.local` and `packages/db/.env`.
2. Set `DATABASE_URL` in both files. Configure `AUTH_SECRET` and GitHub and/or Google OAuth credentials in `apps/web/.env.local`. Set the same strong `REALTIME_TOKEN_SECRET` in both files.
3. Set `NEXT_PUBLIC_REALTIME_URL` in `apps/web/.env.local` to the Hocuspocus WebSocket URL (locally, `ws://localhost:1234`).
4. Install dependencies and prepare the database:

   ```sh
   npm install
   npm run db:generate
   npm run db:push
   ```

5. In separate terminals, start Hocuspocus and the web app:

   ```sh
   npm run dev:realtime
   npm run dev
   ```

## Tests and checks

Run the unit tests for role/validation rules and the realtime integration test with two Hocuspocus clients:

```sh
npm test
```

The integration test verifies that concurrent Yjs edits converge and that saved document state can be loaded by a fresh server instance. For web code quality checks, run `npm run typecheck`, `npm run lint`, and `npm run build`.

The browser test uses a local PostgreSQL database to create temporary users, a workspace, and a document, then removes them when it finishes. Do not point it at production data. Install Chromium once with `npx playwright install chromium`, then run:

```sh
npm run test:e2e
```

It also verifies that editor content stored in IndexedDB is restored after a page reload.

## Current scope

- Auth.js GitHub and Google sign-in
- Authenticated workspace/document creation and workspace membership checks
- Document rename/delete and owner-managed editor/viewer sharing
- Tiptap rich-text editing synchronized with Yjs over Hocuspocus
- Slash commands for paragraphs, headings, lists, and code blocks
- Debounced PostgreSQL persistence of Yjs binary state
- Short-lived WebSocket credentials and server-side view/edit permission enforcement
- Live connection status, presence avatars, and collaborator cursors
- Local IndexedDB persistence for offline edits, merged through Yjs after reconnect

Offline changes are stored in the browser, scoped to the signed-in user and document. They are uploaded when the realtime connection returns. Local copies cannot be remotely erased, so signing out or losing access does not remove previously cached browser data.
