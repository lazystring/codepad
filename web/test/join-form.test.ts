// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { GROUP_LOOKUP_DELAY_MS, JoinForm } from '../src/join-form';
import { FakeConnection } from './fakes';

let connection: FakeConnection;
let joinForm: JoinForm;
let submitted: Array<[string, string]>;
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

beforeEach(() => {
  document.body.innerHTML = `
    <form id="form">
      <input id="group"><p id="group-hint"></p>
      <input id="name"><p id="name-hint"></p>
      <button id="button" type="submit">Create group</button>
      <p id="status"></p>
    </form>`;
  connection = new FakeConnection();
  submitted = [];
  joinForm = new JoinForm(
    {
      form: $('#form'), group: $('#group'), groupHint: $('#group-hint'), name: $('#name'),
      nameHint: $('#name-hint'), button: $('#button'), serverStatus: $('#status'),
    },
    connection,
    (name, group) => submitted.push([name, group]),
  );
});

afterEach(() => vi.useRealTimers());

function fill(id: 'group' | 'name', value: string) {
  const input = $<HTMLInputElement>(`#${id}`);
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

const button = () => $<HTMLButtonElement>('#button');

describe('the join button', () => {
  test('is enabled only when connected and both fields are filled in', () => {
    fill('group', 'cs101');
    fill('name', 'ann');
    expect(button().disabled).toBe(true);
    connection.setStatus('open');
    expect(button().disabled).toBe(false);
    fill('name', '   ');
    expect(button().disabled).toBe(true);
  });

  test('submitting passes the trimmed name and group and disables the button until the server answers', () => {
    connection.setStatus('open');
    fill('group', ' cs101 ');
    fill('name', ' ann ');
    $<HTMLFormElement>('#form').requestSubmit();
    expect(submitted).toEqual([['ann', 'cs101']]);
    expect(button().disabled).toBe(true);
  });

  test('fields are limited to 24 characters', () => {
    expect($<HTMLInputElement>('#group').maxLength).toBe(24);
    expect($<HTMLInputElement>('#name').maxLength).toBe(24);
  });
});

describe('join errors', () => {
  test('"name taken" is shown on the name field, and clears when the name is edited', () => {
    connection.setStatus('open');
    fill('group', 'cs101');
    fill('name', 'ann');
    joinForm.showJoinError('name-taken');

    expect($('#name').getAttribute('aria-invalid')).toBe('true');
    expect($('#name-hint').textContent).toBe('That code-name is taken in this group.');
    expect($('#group').hasAttribute('aria-invalid')).toBe(false);
    expect(button().disabled).toBe(true);

    fill('name', 'ann2');
    expect($('#name').hasAttribute('aria-invalid')).toBe(false);
    expect($('#name-hint').textContent).toBe('');
    expect(button().disabled).toBe(false);
  });

  test('"group full" is shown on the group field, and editing the name does not clear it', () => {
    connection.setStatus('open');
    fill('group', 'busy');
    fill('name', 'ann');
    joinForm.showJoinError('group-full');
    fill('name', 'bob');
    expect($('#group').getAttribute('aria-invalid')).toBe('true');
    expect($('#group-hint').textContent).toBe('This group is full (16 coders).');
  });
});

describe('looking up the group', () => {
  test('one lookup is sent 300 ms after the last keystroke in the group field', () => {
    vi.useFakeTimers();
    connection.setStatus('open');
    for (const value of ['c', 'cs', 'cs1']) {
      fill('group', value);
      vi.advanceTimersByTime(GROUP_LOOKUP_DELAY_MS - 1);
    }
    expect(connection.sentOfType('group-info')).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(connection.sentOfType('group-info')).toEqual([{ type: 'group-info', group: 'cs1' }]);
  });

  test('an existing group changes the button to "Join group" and shows how many coders are in it', () => {
    connection.setStatus('open');
    fill('group', 'cs101');
    connection.receive({ type: 'group-info', group: 'cs101', members: 3 });
    expect(button().textContent).toBe('Join group');
    expect($('#group-hint').textContent).toBe('3 coders in this group.');
  });

  test('an answer about a group name typed earlier is ignored', () => {
    connection.setStatus('open');
    fill('group', 'cs101');
    fill('group', 'cs102');
    connection.receive({ type: 'group-info', group: 'cs101', members: 3 });
    expect(button().textContent).toBe('Create group');
  });
});

describe('server status', () => {
  test('shows connecting, then the numbers online, then retrying after a drop', () => {
    connection.setStatus('connecting');
    expect($('#status').textContent).toBe('Connecting to the server…');
    connection.setStatus('open');
    connection.receive({ type: 'pong', groups: 1, coders: 2 });
    expect($('#status').textContent).toBe('Connected. 1 group and 2 coders online.');
    connection.setStatus('closed');
    expect($('#status').textContent).toBe('Cannot reach the server. Retrying…');
  });
});
