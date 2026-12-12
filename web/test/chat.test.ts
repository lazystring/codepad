// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Chat, TYPING_IDLE_MS } from '../src/chat';
import { colorFor } from '../src/colors';
import { FakeConnection } from './fakes';

let connection: FakeConnection;
let log: HTMLOListElement;
let typing: HTMLElement;
let form: HTMLFormElement;
let input: HTMLTextAreaElement;
let incoming: number;

beforeEach(() => {
  document.body.innerHTML = `
    <ol id="log"></ol><p id="typing"></p>
    <form id="form"><textarea id="input"></textarea><button type="submit">Send</button></form>`;
  log = document.querySelector('#log')!;
  typing = document.querySelector('#typing')!;
  form = document.querySelector('#form')!;
  input = document.querySelector('#input')!;
  connection = new FakeConnection();
  incoming = 0;
  new Chat({ log, typing, form, input }, connection, () => 'me', () => incoming++);
});

afterEach(() => vi.useRealTimers());

function typeAndPress(text: string, key = 'Enter', shiftKey = false) {
  input.value = text;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, cancelable: true }));
}

describe('showing messages', () => {
  test('a message whose sender name and text contain markup is shown as plain text', () => {
    connection.receive({ type: 'chat', from: `x' onmouseover='alert(1)`, text: '<img src=x onerror=alert(2)>' });
    expect(log.querySelector('.author')?.textContent).toBe(`x' onmouseover='alert(1)`);
    expect(log.querySelector('.text')?.textContent).toBe('<img src=x onerror=alert(2)>');
    expect(log.querySelector('img')).toBeNull();
    expect(log.querySelector('[onmouseover]')).toBeNull();
  });

  test("a message from someone else shows their name in their colour and is reported as incoming", () => {
    connection.receive({ type: 'chat', from: 'ann', text: 'hi' });
    const author = log.querySelector<HTMLElement>('.chat-message:not(.mine) .author')!;
    expect(author.textContent).toBe('ann');
    const expected = document.createElement('span');
    expected.style.color = colorFor('ann').color;
    expect(author.style.color).toBe(expected.style.color);
    expect(incoming).toBe(1);
  });

  test('joins and departures appear as notices', () => {
    connection.receive({ type: 'member-joined', name: 'bob' });
    connection.receive({ type: 'member-left', name: 'bob', clientId: 2 });
    expect([...log.querySelectorAll('.chat-notice')].map((li) => li.textContent)).toEqual(['bob joined.', 'bob left.']);
  });
});

describe('sending messages', () => {
  test('Enter sends the trimmed message, shows it as mine and clears the box', () => {
    typeAndPress('  hello there  ');
    expect(connection.sentOfType('chat')).toEqual([{ type: 'chat', text: 'hello there' }]);
    expect(incoming).toBe(0);
    const mine = log.querySelector('.chat-message.mine')!;
    expect(mine.querySelector('.author')?.textContent).toBe('You');
    expect(mine.querySelector('.text')?.textContent).toBe('hello there');
    expect(input.value).toBe('');
  });

  test('Shift+Enter does not send, so a message can span lines', () => {
    typeAndPress('line one', 'Enter', true);
    expect(connection.sentOfType('chat')).toEqual([]);
  });

  test('a blank message is not sent', () => {
    typeAndPress('   ');
    expect(connection.sentOfType('chat')).toEqual([]);
  });

  test('while disconnected, the message stays in the box and a notice says it was not sent', () => {
    connection.open = false;
    typeAndPress('are you there?');
    expect(input.value).toBe('are you there?');
    expect(log.textContent).toContain('Not connected; your message was not sent.');
  });

  test('the Send button sends like Enter does', () => {
    input.value = 'via button';
    form.requestSubmit();
    expect(connection.sentOfType('chat')).toEqual([{ type: 'chat', text: 'via button' }]);
  });
});

describe('typing indicator', () => {
  test('typing is announced on the first keystroke, and its end after 1 s without one', () => {
    vi.useFakeTimers();
    for (const text of ['h', 'he', 'hel']) {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(TYPING_IDLE_MS / 2);
    }
    expect(connection.sentOfType('typing')).toEqual([{ type: 'typing', typing: true }]);
    vi.advanceTimersByTime(TYPING_IDLE_MS);
    expect(connection.sentOfType('typing')).toEqual([
      { type: 'typing', typing: true },
      { type: 'typing', typing: false },
    ]);
  });

  test('sending a message ends typing at once', () => {
    typeAndPress('done');
    expect(connection.sentOfType('typing').at(-1)).toEqual({ type: 'typing', typing: false });
  });

  test('other coders typing are listed, and removed when their message arrives', () => {
    connection.receive({ type: 'typing', from: 'ann', typing: true });
    expect(typing.textContent).toBe('ann is typing…');
    connection.receive({ type: 'typing', from: 'bob', typing: true });
    expect(typing.textContent).toBe('ann, bob are typing…');
    connection.receive({ type: 'chat', from: 'ann', text: 'hi' });
    expect(typing.textContent).toBe('bob is typing…');
  });
});
