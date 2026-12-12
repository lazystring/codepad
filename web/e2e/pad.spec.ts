import type { Browser, Page } from '@playwright/test';
import { editorText, expect, joinAs, roomName, test, type PadServer } from './fixtures';

/** Opens the room's "More" menu. */
async function openMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.locator('#room-menu')).toBeVisible();
}

const editorFontSize = (page: Page) => page.locator('.cm-editor').evaluate((el) => getComputedStyle(el).fontSize);

/** Opens a page each for ann and bob, both in the same new room. */
async function annAndBob(browser: Browser, server: PadServer, title: string): Promise<[Page, Page, string]> {
  const room = roomName(title);
  const ann = await browser.newPage();
  const bob = await browser.newPage();
  await joinAs(ann, server, 'ann', room);
  await joinAs(bob, server, 'bob', room);
  return [ann, bob, room];
}

test.describe('editing together', () => {
  test('two people typing at the same time end up with the same code containing both edits', async ({ browser, server }) => {
    const [ann, bob] = await annAndBob(browser, server, 'concurrent');

    await ann.locator('.cm-content').click();
    await bob.locator('.cm-content').click();
    await Promise.all([
      ann.keyboard.type('ann was here ', { delay: 15 }),
      bob.keyboard.type('bob was here ', { delay: 15 }),
    ]);

    await expect.poll(async () => (await editorText(ann)) === (await editorText(bob))).toBe(true);
    const code = await editorText(ann);
    expect(code).toContain('ann was here ');
    expect(code).toContain('bob was here ');
  });

  test('someone who joins later sees the code already written', async ({ browser, server }) => {
    const room = roomName('late-joiner');
    const ann = await browser.newPage();
    await joinAs(ann, server, 'ann', room);
    await ann.locator('.cm-content').click();
    await ann.keyboard.type('print("hello")');

    const bob = await browser.newPage();
    await joinAs(bob, server, 'bob', room);
    await expect.poll(() => editorText(bob)).toBe('print("hello")');
  });

  test('changing the language changes it for everyone and tells them who did it', async ({ browser, server }) => {
    const [ann, bob] = await annAndBob(browser, server, 'language');

    await ann.getByLabel('Language').selectOption('Python');
    await expect(bob.getByLabel('Language')).toHaveValue('Python');
    await expect(bob.locator('#chat-log')).toContainText('ann switched to Python.');
  });

  test('each language highlights its keywords', async ({ page, server }) => {
    const samples: Array<[string, string, string]> = [
      ['C', 'int main(void) { return 0; }', 'return'],
      ['C#', 'public class A {}', 'class'],
      ['Go', 'func main() {}', 'func'],
      ['Haskell', 'main = do return ()', 'do'],
      ['Kotlin', 'fun main() {}', 'fun'],
      ['PHP', '<?php function f() {}', 'function'],
      ['Ruby', 'def f; end', 'def'],
      ['Rust', 'fn main() {}', 'fn'],
      ['Shell', 'if true; then echo; fi', 'if'],
      ['SQL', 'SELECT 1', 'SELECT'],
      ['Swift', 'func f() {}', 'func'],
      ['TypeScript', 'interface A {}', 'interface'],
    ];
    await joinAs(page, server, 'ann', roomName('languages'));
    const content = page.locator('.cm-content');
    const plainColor = await content.evaluate((el) => getComputedStyle(el).color);
    for (const [language, code, keyword] of samples) {
      await page.getByLabel('Language').selectOption(language);
      await content.click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText(code);
      const token = page.locator('.cm-line span', { hasText: new RegExp(`^${keyword}$`) }).first();
      await expect(token, `${keyword} in ${language}`).toBeVisible();
      expect(await token.evaluate((el) => getComputedStyle(el).color), `${keyword} in ${language}`).not.toBe(plainColor);
    }
  });

  test('with Vim keys chosen, "i" enters insert mode and Escape leaves it', async ({ page, server }) => {
    await joinAs(page, server, 'vimmer', roomName('vim'));
    await openMenu(page);
    await page.locator('label', { hasText: 'Vim' }).click();
    await page.keyboard.press('Escape');
    await page.locator('.cm-content').click();
    await page.keyboard.type('ihello');
    await page.keyboard.press('Escape');
    await page.keyboard.type('x'); // in normal mode, x deletes the character under the cursor
    await expect.poll(() => editorText(page)).toBe('hell');
  });

  test('Tab inserts two spaces, up to the next two-space stop', async ({ page, server }) => {
    await joinAs(page, server, 'ann', roomName('tab'));
    await page.locator('.cm-content').click();
    await page.keyboard.press('Tab');
    await page.keyboard.type('a');
    await page.keyboard.press('Tab');
    await page.keyboard.type('b');
    expect(await editorText(page)).toBe('  a b');
  });

  test('Tab with lines selected indents them by two spaces, and Shift+Tab takes it back', async ({ page, server }) => {
    await joinAs(page, server, 'ann', roomName('tab-lines'));
    await page.locator('.cm-content').click();
    await page.keyboard.type('one\ntwo');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Tab');
    expect(await editorText(page)).toBe('  one\n  two');
    await page.keyboard.press('Shift+Tab');
    expect(await editorText(page)).toBe('one\ntwo');
  });

  test('a new line inside a Python block is indented by two spaces', async ({ page, server }) => {
    await joinAs(page, server, 'ann', roomName('auto-indent'));
    await page.getByLabel('Language').selectOption('Python');
    await page.locator('.cm-content').click();
    await page.keyboard.type('def f():');
    await page.keyboard.press('Enter');
    await page.keyboard.type('return 1');
    expect(await editorText(page)).toBe('def f():\n  return 1');
  });

  test('the corner of the editor shows the line and column of the cursor', async ({ page, server }) => {
    await joinAs(page, server, 'ann', roomName('cursor'));
    await page.locator('.cm-content').click();
    await page.keyboard.type('one\ntwo!');
    await expect(page.locator('#cursor-position')).toHaveText('Ln 2, Col 5');
  });
});

test.describe('the More menu', () => {
  test('text size goes up and down from the menu and with Ctrl +/−/0 in the editor, and is remembered', async ({ page, server }) => {
    await joinAs(page, server, 'ann', roomName('font-size'));
    expect(await editorFontSize(page)).toBe('14px');

    await openMenu(page);
    await page.getByRole('button', { name: 'Larger text' }).click();
    await expect(page.locator('#font-size')).toHaveText('15');
    expect(await editorFontSize(page)).toBe('15px');
    await page.keyboard.press('Escape');

    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+=');
    expect(await editorFontSize(page)).toBe('16px');
    await page.keyboard.press('Control+-');
    await page.keyboard.press('Control+-');
    expect(await editorFontSize(page)).toBe('14px');
    await page.keyboard.press('Control+=');

    await page.reload();
    await page.getByLabel('Your name').fill('ann');
    await page.getByRole('button', { name: /room/ }).click();
    await expect(page.locator('.cm-content')).toBeVisible();
    expect(await editorFontSize(page)).toBe('15px');
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+0');
    expect(await editorFontSize(page)).toBe('14px');
  });

  test('Clear code empties it for everyone, tells them who did it, and Undo brings it back', async ({ browser, server }) => {
    const [ann, bob] = await annAndBob(browser, server, 'clear');
    await ann.locator('.cm-content').click();
    await ann.keyboard.type('keep me');
    await expect.poll(() => editorText(bob)).toBe('keep me');

    await openMenu(ann);
    await ann.getByRole('button', { name: 'Clear code' }).click();
    await expect.poll(() => editorText(bob)).toBe('');
    await expect(bob.locator('#chat-log')).toContainText('ann cleared the code.');
    await expect(ann.getByRole('status').filter({ hasText: 'Code cleared.' })).toBeVisible();

    await ann.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => editorText(bob)).toBe('keep me');
    expect(await editorText(ann)).toBe('keep me');
    await expect(ann.locator('#toast')).toBeHidden();
  });

  test('Leave room returns to a fresh home page with the name kept, and the others see you leave', async ({ browser, server }) => {
    const [ann, bob, room] = await annAndBob(browser, server, 'leave');

    await openMenu(ann);
    await ann.getByRole('button', { name: 'Leave room' }).click();

    await expect(ann.getByLabel('Your name')).toHaveValue('ann');
    await expect(ann.getByLabel('Room', { exact: true })).not.toHaveValue(room);
    expect(new URL(ann.url()).search).toBe('');
    await expect(bob.locator('#chat-log')).toContainText('ann left.');
    await expect(bob.locator('#people li.avatar')).toHaveText(['BO']);
  });

  test('the theme can be switched from the menu inside a room', async ({ browser, server }) => {
    const page = await browser.newPage({ colorScheme: 'light' });
    await joinAs(page, server, 'ann', roomName('menu-theme'));
    await expect(page.getByRole('button', { name: /switch to/i })).toHaveCount(0); // only in the menu

    await openMenu(page);
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    expect(await page.locator('html').getAttribute('data-theme')).toBe('dark');
    await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
  });
});

test.describe('people in the room', () => {
  test('everyone appears as an avatar with initials, you first, named in full for screen readers', async ({ browser, server }) => {
    const [ann, bob] = await annAndBob(browser, server, 'avatars');

    await expect(ann.locator('#people li.avatar')).toHaveText(['AN', 'BO']);
    await expect(ann.getByRole('listitem', { name: 'ann (you)' })).toBeVisible();
    await expect(bob.locator('#people li.avatar')).toHaveText(['BO', 'AN']);
    await bob.close();
    await expect(ann.locator('#people li.avatar')).toHaveText(['AN']);
  });

  test('beyond five people, the rest are summed up as "+N"', async ({ browser, server }) => {
    const room = roomName('crowd');
    const pages: Page[] = [];
    for (const name of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']) {
      const page = await browser.newPage();
      await joinAs(page, server, name, room);
      pages.push(page);
    }
    await expect(pages[0].locator('#people li.avatar')).toHaveText(['P1', 'P2', 'P3', 'P4', 'P5', '+2']);
    await expect(pages[0].getByRole('listitem', { name: '2 more: p6, p7' })).toBeVisible();
  });

  test('on a phone, a head count replaces the avatars and the room name stays in view', async ({ browser, server }) => {
    const room = roomName('phone');
    await joinAs(await browser.newPage(), server, 'ann', room);
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await joinAs(phone, server, 'bob', room);

    await expect(phone.locator('.head-count')).toBeVisible();
    await expect(phone.locator('.head-count')).toHaveText('2');
    await expect(phone.locator('#people li.avatar').first()).toBeHidden();
    await expect(phone.locator('#room-title')).toBeInViewport();
  });
});

test.describe('chat', () => {
  test('a message reaches the other person, who sees "is typing" while it is written', async ({ browser, server }) => {
    const [ann, bob] = await annAndBob(browser, server, 'chat');

    await ann.getByLabel('Message').pressSequentially('see line 3');
    await expect(bob.locator('#typing-status')).toHaveText('ann is typing…');
    await ann.getByLabel('Message').press('Enter');

    const message = bob.locator('#chat-log .chat-message').last();
    await expect(message.locator('.author')).toHaveText('ann');
    await expect(message.locator('.text')).toHaveText('see line 3');
    await expect(ann.locator('#chat-log .chat-message.mine .author')).toHaveText('You');
    await expect(bob.locator('#typing-status')).toHaveText('');
  });

  test('Ctrl+J from the code jumps to the message box, and Escape jumps back', async ({ page, server }) => {
    await joinAs(page, server, 'ann', roomName('chat-keys'));
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+j');
    await expect(page.getByLabel('Message')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cm-content')).toBeFocused();
  });

  test('with chat closed, new messages are counted on the chat button and cleared when it opens', async ({ browser, server }) => {
    const [ann, bob] = await annAndBob(browser, server, 'unread');
    const chatButton = bob.locator('#chat-toggle');
    await chatButton.click();
    await expect(chatButton).toHaveAttribute('aria-expanded', 'false');

    for (const text of ['one', 'two']) {
      await ann.getByLabel('Message').fill(text);
      await ann.getByLabel('Message').press('Enter');
    }
    await expect(bob.locator('#unread-count')).toHaveText('2');
    await expect(chatButton).toHaveAccessibleName('Chat, 2 unread');

    await chatButton.click();
    await expect(bob.locator('#unread-count')).toBeHidden();
    await expect(bob.locator('#chat-log')).toContainText('two');
  });

  test('a name and message containing markup are shown as text and run no script', async ({ browser, server }) => {
    const room = roomName('markup');
    const attacker = await browser.newPage();
    const victim = await browser.newPage();
    const dialogs: string[] = [];
    victim.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });

    await joinAs(victim, server, 'victim', room);
    await joinAs(attacker, server, `x' onmouseover='alert(1)`, room);
    await attacker.getByLabel('Message').fill('<img src=x onerror=alert(2)>');
    await attacker.getByLabel('Message').press('Enter');

    await expect(victim.locator('#chat-log .author').last()).toHaveText(`x' onmouseover='alert(1)`);
    await expect(victim.locator('#chat-log .text').last()).toHaveText('<img src=x onerror=alert(2)>');
    await victim.getByRole('listitem', { name: `x' onmouseover='alert(1)` }).hover();
    await victim.waitForTimeout(300);
    expect(dialogs).toEqual([]);
    await expect(victim.locator('#chat-log img')).toHaveCount(0);
  });
});

test.describe('joining', () => {
  test('the home page suggests a fresh room name, so only a name is needed to start', async ({ page, server }) => {
    await page.goto(server.url);
    await expect(page.getByLabel('Room', { exact: true })).toHaveValue(/^[a-z]+-[a-z]+-\d\d$/);
    await expect(page.getByLabel('Your name')).toBeFocused();
    await page.getByLabel('Your name').fill('ann');
    await page.getByRole('button', { name: 'Create room' }).click();
    await expect(page.locator('.cm-content')).toBeVisible();
  });

  test('the home page offers to join a room that already has people in it', async ({ browser, server }) => {
    const room = roomName('existing');
    await joinAs(await browser.newPage(), server, 'ann', room);

    const page = await browser.newPage();
    await page.goto(server.url);
    await page.getByLabel('Room', { exact: true }).fill(room);
    await expect(page.getByRole('button', { name: 'Join room' })).toBeVisible();
    await expect(page.locator('#room-hint')).toHaveText('1 here');
  });

  test('a name already used in the room is refused with a message on the name field', async ({ browser, server }) => {
    const room = roomName('taken');
    await joinAs(await browser.newPage(), server, 'ann', room);

    const page = await browser.newPage();
    await page.goto(server.url);
    await page.getByLabel('Room', { exact: true }).fill(room);
    await page.getByLabel('Your name').fill('ann');
    await page.getByRole('button', { name: 'Join room' }).click();

    await expect(page.locator('#name-hint')).toHaveText('Name taken.');
    await expect(page.getByLabel('Your name')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Your name').fill('ann2');
    await expect(page.getByRole('button', { name: 'Join room' })).toBeEnabled();
  });

  test('the address bar holds the invite link, which opens the home page with the room filled in', async ({ browser, server }) => {
    const room = roomName('invite me');
    const ann = await browser.newPage();
    await joinAs(ann, server, 'ann', room);
    expect(new URL(ann.url()).searchParams.get('room')).toBe(room);

    const bob = await browser.newPage();
    await bob.goto(ann.url());
    await expect(bob.getByLabel('Room', { exact: true })).toHaveValue(room);
    await expect(bob.getByRole('button', { name: 'Join room' })).toBeVisible();
  });

  test('the invite button copies the invite link and says so', async ({ browser, server }) => {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    const room = roomName('copy');
    await joinAs(page, server, 'ann', room);

    await page.getByRole('button', { name: 'Copy invite link' }).click();
    await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy invite link' })).toBeVisible({ timeout: 5000 });
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(copied).searchParams.get('room')).toBe(room);
  });

  test('the name used last time is filled in on the next visit', async ({ page, server }) => {
    await joinAs(page, server, 'Ada', roomName('remember'));
    await page.goto(server.url);
    await expect(page.getByLabel('Your name')).toHaveValue('Ada');
  });
});

test.describe('theme', () => {
  test('follows the system setting until toggled, and the choice survives a reload', async ({ browser, server }) => {
    const page = await browser.newPage({ colorScheme: 'dark' });
    await page.goto(server.url);
    const theme = () => page.locator('html').getAttribute('data-theme');
    expect(await theme()).toBe('dark');

    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    expect(await theme()).toBe('light');
    await page.reload();
    expect(await theme()).toBe('light');
    await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeVisible();
  });

  test('the editor takes its colours from the theme', async ({ browser, server }) => {
    const page = await browser.newPage({ colorScheme: 'light' });
    await joinAs(page, server, 'ann', roomName('editor-theme'));
    const editorBackground = () => page.locator('.cm-editor').evaluate((el) => getComputedStyle(el).backgroundColor);
    const light = await editorBackground();
    await openMenu(page);
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    expect(await editorBackground()).not.toBe(light);
  });
});

test.describe('settings saved when the app was called codepad', () => {
  test('are carried over on the first visit: theme, name, keys and text size', async ({ browser, server }) => {
    const page = await browser.newPage({ colorScheme: 'light' });
    await page.goto(server.url);
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('codepad.theme', 'dark');
      localStorage.setItem('codepad.name', 'Ada');
      localStorage.setItem('codepad.keymap', 'Vim');
      localStorage.setItem('codepad.fontSize', '20');
    });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByLabel('Your name')).toHaveValue('Ada');
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({
      'pad.theme': 'dark',
      'pad.name': 'Ada',
      'pad.keymap': 'Vim',
      'pad.fontSize': '20',
    });
  });

  test('do not replace a setting chosen since the rename', async ({ browser, server }) => {
    const page = await browser.newPage({ colorScheme: 'light' });
    await page.goto(server.url);
    await page.evaluate(() => {
      localStorage.setItem('codepad.theme', 'dark');
      localStorage.setItem('pad.theme', 'light');
    });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
});

test.describe('connection', () => {
  test('after the server restarts, both people reconnect and the code is still there and still shared', async ({ browser, restartableServer: server }) => {
    const [ann, bob] = await annAndBob(browser, server, 'restart');
    await ann.locator('.cm-content').click();
    await ann.keyboard.type('survives restarts');
    await expect.poll(() => editorText(bob)).toBe('survives restarts');

    await server.stop(); // the server keeps rooms only in memory, so they are gone
    await expect(ann.locator('#connection-status')).not.toHaveAttribute('data-status', 'open');
    await server.start();

    await expect(ann.getByLabel('Connected')).toBeVisible({ timeout: 20_000 });
    await expect(bob.getByLabel('Connected')).toBeVisible({ timeout: 20_000 });
    await expect(ann.locator('#people li.avatar')).toHaveText(['AN', 'BO'], { timeout: 20_000 });

    await bob.locator('.cm-content').click();
    await bob.keyboard.press('Control+End');
    await bob.keyboard.type(', twice');
    await expect.poll(() => editorText(ann)).toBe('survives restarts, twice');
    expect(await editorText(bob)).toBe('survives restarts, twice');
  });
});
