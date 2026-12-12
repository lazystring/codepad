<img src="web/public/favicon.svg" align="right" width="64" alt=""/>

# Pad

A shared code editor with chat. Everyone in a room edits the same code in
real time.

- **Editor:** CodeMirror 6 with Standard, Emacs or Vim keys and two-space
  indentation. Highlighting for C, C++, C#, CSS, Go, Haskell, HTML, Java,
  JavaScript, Kotlin, PHP, Python, Ruby, Rust, Scheme, Shell, SQL, Swift and
  TypeScript; each language loads only when a room picks it. To add one, add
  its name in `web/src/languages.ts` and its loader in
  `web/src/language-support.ts`.
- **Sync:** the code is a [Yjs](https://yjs.dev) CRDT, so edits from
  everyone merge cleanly, even when people type at the same time. You can see
  where everyone else's cursor is.
- **Rooms:** up to 16 people. A room lasts while anyone is in it. The home
  page suggests a fresh room name; the address bar (or the link button)
  gives a link that opens the home page with the room filled in.
- **Themes:** light and dark. Follows the system until you pick one.
- **Layout:** the language (shared by the room) sits next to the room name.
  Personal settings — text size, keys, theme — and Clear (with Undo) and
  Leave are in the ⋯ menu. Shortcuts: Ctrl/Cmd + = − 0 for text size in the
  editor, Ctrl/Cmd+J to jump to chat, Escape to jump back.

## How it fits together

```
web/     TypeScript frontend, built with Vite  ──┐
                                                  │ WebSocket /web-socket (JSON)
server/  Clojure server (http-kit)  ◄────────────┘ also serves the built frontend
```

The server never interprets edits. It numbers each Yjs update, relays it to
the rest of the room in order, and keeps a log so that late joiners can
rebuild the document. When a log passes 200 updates, a client is asked for a
snapshot that replaces it. Rooms exist only in memory. If the server
restarts, clients reconnect and restore the code from their own copies.

The message types are defined in `web/src/protocol.ts` and handled in
`server/src/pad/groups.clj`. (The protocol and server still call a room a
*group*.)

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
Clojure server. To try collaboration, open a second window and open the
invite link and join under a different name.

## Tests

| What | Where | Command |
|---|---|---|
| Server: protocol, room logic, HTTP and WebSocket | `server/test` | `clojure -X:test` |
| Frontend: connection, sync, chat, join form, theme, room names | `web/test` | `npm test` |
| End to end: browsers against the real server | `web/e2e` | `npm run test:e2e` |

`npm run typecheck` checks the TypeScript. The end-to-end tests build the
frontend, start the Clojure server themselves, and need Playwright's
Chromium (`npx playwright install chromium`). GitHub Actions runs all of
these on every push and pull request.

## Building

```sh
cd web && npm ci && npm run build      # writes web/dist
cd ../server && clojure -T:build uber  # writes server/target/pad.jar, including web/dist
java -jar target/pad.jar
```

The jar serves the frontend and the WebSocket on one port. Settings come from
the environment:

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8081` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to listen on; `127.0.0.1` behind a reverse proxy |
| `STATIC_DIR` | the frontend inside the jar | Serve the frontend from this directory instead |

Put it behind a reverse proxy that terminates TLS and forwards WebSocket
upgrades. Pages served over HTTPS connect with `wss://` automatically.
`/health` answers `ok` for health checks.

## Deploying

Every push to `master` that passes CI goes live at
https://pad.lazystring.dev. The `deploy` job sends the jar the end-to-end
tests ran against, with a trimmed Java 21, to a small server that also runs
mail and other sites. There, systemd runs pad on localhost, behind nginx.

If a new release does not answer `/health` within a minute, the server goes
back to the previous one and the job fails. The last three releases are kept.
To go back to a recent commit, re-run its `deploy` job in GitHub Actions. A
deploy disconnects everyone for a few seconds; open tabs reconnect and
restore the code.

Setting up a server, once:

1. Add a DNS A record for the domain, pointing to the server.
2. Make a key for GitHub Actions. This stores the private half as the
   `DEPLOY_KEY` secret, puts the public half with the setup files, and
   deletes the private file.

   ```sh
   ssh-keygen -q -t ed25519 -N '' -C pad-deploy -f deploy_key
   gh secret set DEPLOY_KEY < deploy_key
   mv deploy_key.pub deploy/server/ && rm deploy_key
   ```

3. Copy the setup files over and run the script; its header lists what it
   changes.

   ```sh
   rsync -r deploy/server/ chrome@lazystring.xyz:pad-setup/
   ssh -t chrome@lazystring.xyz sudo bash pad-setup/setup.sh
   ```

`receive.sh`, `pad.service` and `pad.nginx` are installed by the script, not
by a deploy: after changing one, repeat step 3. (An nginx site that is already
there is left alone, because certbot has edited it.)
