// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { JoinForm, ROOM_LOOKUP_DELAY_MS } from '../src/join-form';
import { FakeConnection } from './fakes';

let connection: FakeConnection;
let joinForm: JoinForm;
let submitted: Array<[string, string]>;
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

function mount(initialRoom = 'quiet-otter-42') {
  document.body.innerHTML = `
    <form id="form">
      <input id="room"><p id="room-hint"></p>
      <input id="name"><p id="name-hint"></p>
      <button id="button" type="submit">Create room</button>
      <p id="status"></p>
    </form>`;
  connection = new FakeConnection();
  submitted = [];
  joinForm = new JoinForm(
    {
      form: $('#form'), room: $('#room'), roomHint: $('#room-hint'), name: $('#name'),
      nameHint: $('#name-hint'), button: $('#button'), serverStatus: $('#status'),
    },
    connection,
    (name, room) => submitted.push([name, room]),
    initialRoom,
  );
}

beforeEach(() => {
  localStorage.clear();
  mount();
});

afterEach(() => vi.useRealTimers());

function fill(id: 'room' | 'name', value: string) {
  const input = $<HTMLInputElement>(`#${id}`);
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

const button = () => $<HTMLButtonElement>('#button');

describe('initial values', () => {
  test('the room field starts with the given room name', () => {
    mount('cs101');
    expect($<HTMLInputElement>('#room').value).toBe('cs101');
  });

  test('the name field starts empty on a first visit, and focus goes to it', () => {
    joinForm.focus();
    expect($<HTMLInputElement>('#name').value).toBe('');
    expect(document.activeElement).toBe($('#name'));
  });

  test('the name used to join last time is filled in, and focus goes to the button', () => {
    connection.setStatus('open');
    fill('name', ' Ada ');
    $<HTMLFormElement>('#form').requestSubmit();

    mount();
    connection.setStatus('open');
    joinForm.focus();
    expect($<HTMLInputElement>('#name').value).toBe('Ada');
    expect(document.activeElement).toBe(button());
  });
});

describe('the join button', () => {
  test('is enabled only when connected and both fields are filled in', () => {
    fill('name', 'ann');
    expect(button().disabled).toBe(true);
    connection.setStatus('open');
    expect(button().disabled).toBe(false);
    fill('name', '   ');
    expect(button().disabled).toBe(true);
    fill('name', 'ann');
    fill('room', '');
    expect(button().disabled).toBe(true);
  });

  test('submitting passes the trimmed name and room and disables the button until the server answers', () => {
    connection.setStatus('open');
    fill('room', ' cs101 ');
    fill('name', ' ann ');
    $<HTMLFormElement>('#form').requestSubmit();
    expect(submitted).toEqual([['ann', 'cs101']]);
    expect(button().disabled).toBe(true);
  });

  test('fields are limited to 24 characters', () => {
    expect($<HTMLInputElement>('#room').maxLength).toBe(24);
    expect($<HTMLInputElement>('#name').maxLength).toBe(24);
  });
});

describe('join errors', () => {
  test('"name taken" is shown on the name field, and clears when the name is edited', () => {
    connection.setStatus('open');
    fill('name', 'ann');
    joinForm.showJoinError('name-taken');

    expect($('#name').getAttribute('aria-invalid')).toBe('true');
    expect($('#name-hint').textContent).toBe('Someone in this room already has that name.');
    expect($('#room').hasAttribute('aria-invalid')).toBe(false);
    expect(button().disabled).toBe(true);

    fill('name', 'ann2');
    expect($('#name').hasAttribute('aria-invalid')).toBe(false);
    expect($('#name-hint').textContent).toBe('');
    expect(button().disabled).toBe(false);
  });

  test('"room full" is shown on the room field, and editing the name does not clear it', () => {
    connection.setStatus('open');
    fill('room', 'busy');
    fill('name', 'ann');
    joinForm.showJoinError('group-full');
    fill('name', 'bob');
    expect($('#room').getAttribute('aria-invalid')).toBe('true');
    expect($('#room-hint').textContent).toBe('This room is full (16 people).');
  });
});

describe('looking up the room', () => {
  test('the prefilled room is looked up as soon as the connection opens', () => {
    connection.setStatus('open');
    expect(connection.sentOfType('group-info')).toEqual([{ type: 'group-info', group: 'quiet-otter-42' }]);
  });

  test('one lookup is sent 300 ms after the last keystroke in the room field', () => {
    connection.setStatus('open');
    vi.useFakeTimers();
    for (const value of ['c', 'cs', 'cs1']) {
      fill('room', value);
      vi.advanceTimersByTime(ROOM_LOOKUP_DELAY_MS - 1);
    }
    expect(connection.sentOfType('group-info').map((m) => m.group)).toEqual(['quiet-otter-42']);
    vi.advanceTimersByTime(1);
    expect(connection.sentOfType('group-info').map((m) => m.group)).toEqual(['quiet-otter-42', 'cs1']);
  });

  test('a room with people in it changes the button to "Join room" and says how many are there', () => {
    connection.setStatus('open');
    fill('room', 'cs101');
    connection.receive({ type: 'group-info', group: 'cs101', members: 1 });
    expect(button().textContent).toBe('Join room');
    expect($('#room-hint').textContent).toBe('1 person here now.');
    connection.receive({ type: 'group-info', group: 'cs101', members: 3 });
    expect($('#room-hint').textContent).toBe('3 people here now.');
  });

  test('an empty room keeps the button as "Create room" with no hint', () => {
    connection.setStatus('open');
    connection.receive({ type: 'group-info', group: 'quiet-otter-42', members: 0 });
    expect(button().textContent).toBe('Create room');
    expect($('#room-hint').textContent).toBe('');
  });

  test('an answer about a room name typed earlier is ignored', () => {
    connection.setStatus('open');
    fill('room', 'cs101');
    fill('room', 'cs102');
    connection.receive({ type: 'group-info', group: 'cs101', members: 3 });
    expect(button().textContent).toBe('Create room');
  });
});

describe('server status', () => {
  test('shows connecting, then how many people are coding, then retrying after a drop', () => {
    const status = $('#status');
    connection.setStatus('connecting');
    expect([status.dataset.status, status.textContent]).toEqual(['connecting', 'Connecting…']);
    connection.setStatus('open');
    connection.receive({ type: 'pong', groups: 1, coders: 2 });
    expect([status.dataset.status, status.textContent]).toEqual(['open', 'Online · 2 people coding now']);
    connection.setStatus('closed');
    expect([status.dataset.status, status.textContent]).toEqual(['closed', 'Offline · retrying…']);
  });
});
