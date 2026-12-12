import type { Browser, Page } from '@playwright/test';
import { editorText, expect, joinAs, roomName, test, type CodepadServer } from './fixtures';

/** Opens a page each for ann and bob, both in the same new room. */
async function annAndBob(browser: Browser, server: CodepadServer, title: string): Promise<[Page, Page, string]> {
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

  test('with Vim keys chosen, "i" enters insert mode and Escape leaves it', async ({ page, server }) => {
    await joinAs(page, server, 'vimmer', roomName('vim'));
    await page.getByLabel('Keys').selectOption('Vim');
    await page.locator('.cm-content').click();
    await page.keyboard.type('ihello');
    await page.keyboard.press('Escape');
    await page.keyboard.type('x'); // in normal mode, x deletes the character under the cursor
    await expect.poll(() => editorText(page)).toBe('hell');
  });

  test('the status bar shows the line and column of the cursor', async ({ page, server }) => {
    await joinAs(page, server, 'ann', roomName('cursor'));
    await page.locator('.cm-content').click();
    await page.keyboard.type('one\ntwo!');
    await expect(page.locator('#cursor-position')).toHaveText('Ln 2, Col 5');
  });
});

test.describe('people in the room', () => {
  test('everyone appears as an avatar with initials, you first, named in full for screen readers', async ({ browser, server }) => {
    const [ann, bob] = await annAndBob(browser, server, 'avatars');

    await expect(ann.locator('#people li')).toHaveText(['AN', 'BO']);
    await expect(ann.getByRole('listitem', { name: 'ann (you)' })).toBeVisible();
    await expect(bob.locator('#people li')).toHaveText(['BO', 'AN']);
    await bob.close();
    await expect(ann.locator('#people li')).toHaveText(['AN']);
  });

  test('beyond five people, the rest are summed up as "+N"', async ({ browser, server }) => {
    const room = roomName('crowd');
    const pages: Page[] = [];
    for (const name of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']) {
      const page = await browser.newPage();
      await joinAs(page, server, name, room);
      pages.push(page);
    }
    await expect(pages[0].locator('#people li')).toHaveText(['P1', 'P2', 'P3', 'P4', 'P5', '+2']);
    await expect(pages[0].getByRole('listitem', { name: '2 more: p6, p7' })).toBeVisible();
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
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    expect(await editorBackground()).not.toBe(light);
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
    await expect(ann.locator('#people li')).toHaveText(['AN', 'BO'], { timeout: 20_000 });

    await bob.locator('.cm-content').click();
    await bob.keyboard.press('Control+End');
    await bob.keyboard.type(', twice');
    await expect.poll(() => editorText(ann)).toBe('survives restarts, twice');
    expect(await editorText(bob)).toBe('survives restarts, twice');
  });
});
