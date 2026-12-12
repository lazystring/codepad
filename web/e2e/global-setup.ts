import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Prepares the server's classpath once, before any worker starts. Workers
 * start their servers at the same moment; with a missing or stale cache
 * each would rewrite it while the others read it, and some would die with
 * "ClassNotFoundException: clojure.main".
 */
export default function globalSetup(): void {
  execFileSync('clojure', ['-P', '-M:run'], {
    cwd: resolve(import.meta.dirname, '../../server'),
    stdio: 'inherit',
  });
}
