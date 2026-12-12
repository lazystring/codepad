import { test as base, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const SERVER_DIR = resolve(import.meta.dirname, '../../server');
const STATIC_DIR = resolve(import.meta.dirname, '../dist');

/** The real codepad server, run with `clojure -M:run`. */
export class CodepadServer {
  private process: ChildProcess | null = null;
  port = 0;

  get url() {
    return `http://localhost:${this.port}`;
  }

  /** Starts the server, on a free port the first time and the same port after a restart. */
  async start(): Promise<void> {
    if (!existsSync(resolve(STATIC_DIR, 'index.html'))) {
      throw new Error('web/dist is missing: run `npm run build` (npm run test:e2e does this)');
    }
    const child = spawn('clojure', ['-M:run'], {
      cwd: SERVER_DIR,
      env: { ...process.env, PORT: String(this.port), STATIC_DIR },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    this.process = child;
    this.port = await new Promise<number>((resolvePort, reject) => {
      let output = '';
      child.stdout!.on('data', (chunk: Buffer) => {
        output += chunk;
        const match = output.match(/codepad listening on port (\d+)/);
        if (match) resolvePort(Number(match[1]));
      });
      child.on('exit', (code) => reject(new Error(`server exited with ${code} before listening:\n${output}`)));
    });
  }

  async stop(): Promise<void> {
    const child = this.process;
    if (!child || child.exitCode !== null) return;
    const exited = new Promise((r) => child.once('exit', r));
    child.kill('SIGTERM');
    await exited;
    this.process = null;
  }
}

export const test = base.extend<{ restartableServer: CodepadServer }, { server: CodepadServer }>({
  // One server per worker; tests keep apart by using their own room names.
  server: [
    async ({}, use) => {
      const server = new CodepadServer();
      await server.start();
      await use(server);
      await server.stop();
    },
    { scope: 'worker', timeout: 120_000 },
  ],
  // A server of the test's own, for tests that stop or restart it.
  restartableServer: async ({}, use) => {
    const server = new CodepadServer();
    await server.start();
    await use(server);
    await server.stop();
  },
});

export { expect };

/** Opens codepad in a new page and joins room as name. */
export async function joinAs(page: Page, server: CodepadServer, name: string, room: string): Promise<void> {
  await page.goto(server.url);
  await page.getByLabel('Room', { exact: true }).fill(room);
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: /create room|join room/i }).click();
  await expect(page.getByRole('heading', { name: room })).toBeVisible();
  await expect(page.locator('.cm-content')).toBeVisible();
}

/** The code in the editor, without other coders' cursor labels. */
export function editorText(page: Page): Promise<string> {
  return page.locator('.cm-line').evaluateAll((lines) =>
    lines
      .map((line) => {
        const copy = line.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.cm-ySelectionCaret, .cm-widgetBuffer').forEach((el) => el.remove());
        return copy.textContent;
      })
      .join('\n'),
  );
}

/** A room name unique to this test, so tests sharing a server never meet. */
export function roomName(title: string): string {
  return `${title.replace(/\W+/g, '-').slice(0, 15)}-${Math.random().toString(36).slice(2, 8)}`;
}
