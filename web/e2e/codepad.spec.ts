import { editorText, expect, groupName, joinAs, test } from './fixtures';

test.describe('editing together', () => {
  test('two coders typing at the same time end up with the same code containing both edits', async ({ browser, server }) => {
    const group = groupName('concurrent');
    const ann = await browser.newPage();
    const bob = await browser.newPage();
    await joinAs(ann, server, 'ann', group);
    await joinAs(bob, server, 'bob', group);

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

  test('a coder who joins later sees the code already written', async ({ browser, server }) => {
    const group = groupName('late-joiner');
    const ann = await browser.newPage();
    await joinAs(ann, server, 'ann', group);
    await ann.locator('.cm-content').click();
    await ann.keyboard.type('print("hello")');

    const bob = await browser.newPage();
    await joinAs(bob, server, 'bob', group);
    await expect.poll(() => editorText(bob)).toBe('print("hello")');
  });

  test('changing the language changes it for everyone and tells them who did it', async ({ browser, server }) => {
    const group = groupName('language');
    const ann = await browser.newPage();
    const bob = await browser.newPage();
    await joinAs(ann, server, 'ann', group);
    await joinAs(bob, server, 'bob', group);

    await ann.getByLabel('Language').selectOption('Python');
    await expect(bob.getByLabel('Language')).toHaveValue('Python');
    await expect(bob.locator('#chat-log')).toContainText('ann changed the language to Python.');
  });

  test('with Vim keys chosen, "i" enters insert mode and Escape leaves it', async ({ page, server }) => {
    await joinAs(page, server, 'vimmer', groupName('vim'));
    await page.getByLabel('Keys').selectOption('Vim');
    await page.locator('.cm-content').click();
    await page.keyboard.type('ihello');
    await page.keyboard.press('Escape');
    await page.keyboard.type('x'); // in normal mode, x deletes the character under the cursor
    await expect.poll(() => editorText(page)).toBe('hell');
  });
});

test.describe('chat', () => {
  test('a message reaches the other coder, who sees "is typing" while it is written', async ({ browser, server }) => {
    const group = groupName('chat');
    const ann = await browser.newPage();
    const bob = await browser.newPage();
    await joinAs(ann, server, 'ann', group);
    await joinAs(bob, server, 'bob', group);

    await ann.getByLabel('Message').pressSequentially('see line 3');
    await expect(bob.locator('#typing-status')).toHaveText('ann is typing…');
    await ann.getByLabel('Message').press('Enter');

    await expect(bob.locator('#chat-log')).toContainText('ann: see line 3');
    await expect(bob.locator('#typing-status')).toHaveText('');
  });

  test('a coder name and message containing markup are shown as text and run no script', async ({ browser, server }) => {
    const group = groupName('markup');
    const attacker = await browser.newPage();
    const victim = await browser.newPage();
    const dialogs: string[] = [];
    victim.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });

    await joinAs(victim, server, 'victim', group);
    await joinAs(attacker, server, `x' onmouseover='alert(1)`, group);
    await attacker.getByLabel('Message').fill('<img src=x onerror=alert(2)>');
    await attacker.getByLabel('Message').press('Enter');

    await expect(victim.locator('#chat-log')).toContainText(`x' onmouseover='alert(1): <img src=x onerror=alert(2)>`);
    await victim.locator('#coder-list li', { hasText: 'onmouseover' }).hover();
    await victim.waitForTimeout(300);
    expect(dialogs).toEqual([]);
    await expect(victim.locator('#chat-log img')).toHaveCount(0);
  });
});

test.describe('joining', () => {
  test('the home page offers to join a group that already has coders', async ({ browser, server }) => {
    const group = groupName('existing');
    await joinAs(await browser.newPage(), server, 'ann', group);

    const page = await browser.newPage();
    await page.goto(server.url);
    await page.getByLabel('Code-group').fill(group);
    await expect(page.getByRole('button', { name: 'Join group' })).toBeVisible();
    await expect(page.locator('#group-hint')).toHaveText('1 coder in this group.');
  });

  test('a code-name already used in the group is refused with a message on the name field', async ({ browser, server }) => {
    const group = groupName('taken');
    await joinAs(await browser.newPage(), server, 'ann', group);

    const page = await browser.newPage();
    await page.goto(server.url);
    await page.getByLabel('Code-group').fill(group);
    await page.getByLabel('Code-name').fill('ann');
    await page.getByRole('button', { name: 'Join group' }).click();

    await expect(page.locator('#name-hint')).toHaveText('That code-name is taken in this group.');
    await expect(page.getByLabel('Code-name')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Code-name').fill('ann2');
    await expect(page.getByRole('button', { name: 'Join group' })).toBeEnabled();
  });
});

test.describe('connection', () => {
  test('after the server restarts, both coders reconnect and the code is still there and still shared', async ({ browser, restartableServer: server }) => {
    const group = groupName('restart');
    const ann = await browser.newPage();
    const bob = await browser.newPage();
    await joinAs(ann, server, 'ann', group);
    await joinAs(bob, server, 'bob', group);
    await ann.locator('.cm-content').click();
    await ann.keyboard.type('survives restarts');
    await expect.poll(() => editorText(bob)).toBe('survives restarts');

    await server.stop(); // the server keeps groups only in memory, so they are gone
    await expect(ann.locator('#connection-status')).not.toHaveText('Connected');
    await server.start();

    await expect(ann.locator('#connection-status')).toHaveText('Connected', { timeout: 20_000 });
    await expect(bob.locator('#connection-status')).toHaveText('Connected', { timeout: 20_000 });
    // Coders are listed in the order they rejoined.
    await expect(ann.locator('#coder-list li')).toHaveCount(2, { timeout: 20_000 });
    expect((await ann.locator('#coder-list li').allTextContents()).sort()).toEqual(['ann', 'bob']);

    await bob.locator('.cm-content').click();
    await bob.keyboard.press('Control+End');
    await bob.keyboard.type(', twice');
    await expect.poll(() => editorText(ann)).toBe('survives restarts, twice');
    expect(await editorText(bob)).toBe('survives restarts, twice');
  });
});
