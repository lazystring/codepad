<img src="web/public/images/note-icon.png" align="right" width="15%"/>

# Codepad

A simple online tool for programming together. Coders join a *code-group*
under a *code-name*, then share one editor and a chat in real time. Codepad
is meant for teaching, learning, pair programming and interviews.

- **Editor:** CodeMirror 6 with C/C++, Java, Python, JavaScript and Scheme
  highlighting, and Standard, Emacs or Vim keys.
- **Sync:** the code is a [Yjs](https://yjs.dev) CRDT, so edits from
  everyone merge cleanly, even when people type at the same time. You can see
  where the other coders' cursors are.
- **Groups:** up to 16 coders. A group lasts while anyone is in it.

## How it fits together

```
web/     TypeScript frontend, built with Vite  ──┐
                                                  │ WebSocket /web-socket (JSON)
server/  Clojure server (http-kit)  ◄────────────┘ also serves the built frontend
```

The server never interprets edits. It numbers each Yjs update, relays it to
the rest of the group in order, and keeps a log so that late joiners can
rebuild the document. When a log passes 200 updates, a client is asked for a
snapshot that replaces it. Groups exist only in memory. If the server
restarts, clients reconnect and restore the code from their own copies.

The message types are defined in `web/src/protocol.ts` and handled in
`server/src/codepad/groups.clj`.

## Requirements

- Java 21 or newer
- [Clojure CLI](https://clojure.org/guides/install_clojure)
- Node.js 22 or newer

## Running it locally

In one terminal, start the server on port 8081:

```sh
cd server
clojure -M:run
```

In another, start the frontend dev server, which reloads as you edit:

```sh
cd web
npm install
npm run dev
```

Open http://localhost:5173. The dev server forwards `/web-socket` to the
Clojure server. To try collaboration, open a second window and join the same
group under a different name.

## Tests

| What | Where | Command |
|---|---|---|
| Server: protocol, group logic, HTTP and WebSocket | `server/test` | `clojure -X:test` |
| Frontend: connection, sync, chat, join form | `web/test` | `npm test` |
| End to end: browsers against the real server | `web/e2e` | `npm run test:e2e` |

`npm run typecheck` checks the TypeScript. The end-to-end tests build the
frontend, start the Clojure server themselves, and need Playwright's
Chromium (`npx playwright install chromium`). GitHub Actions runs all of
these on every push and pull request.

## Building and deploying

```sh
cd web && npm ci && npm run build      # writes web/dist
cd ../server && clojure -T:build uber  # writes server/target/codepad.jar, including web/dist
java -jar target/codepad.jar
```

The jar serves the frontend and the WebSocket on one port. Settings come from
the environment:

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8081` | Port to listen on |
| `STATIC_DIR` | the frontend inside the jar | Serve the frontend from this directory instead |

Put it behind a reverse proxy that terminates TLS and forwards WebSocket
upgrades. Pages served over HTTPS connect with `wss://` automatically.
`/health` answers `ok` for health checks.
