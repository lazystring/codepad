import type { Connection, ConnectionStatus } from './connection';
import { MAX_NAME_LENGTH, type JoinErrorReason } from './protocol';

export interface JoinFormElements {
  form: HTMLFormElement;
  group: HTMLInputElement;
  groupHint: HTMLElement;
  name: HTMLInputElement;
  nameHint: HTMLElement;
  button: HTMLButtonElement;
  serverStatus: HTMLElement;
}

/** How long to wait after typing in the group field before asking who is in it. */
export const GROUP_LOOKUP_DELAY_MS = 300;

const JOIN_ERRORS: Record<JoinErrorReason, { field: 'group' | 'name'; text: string }> = {
  'name-taken': { field: 'name', text: 'That code-name is taken in this group.' },
  'invalid-name': { field: 'name', text: 'Enter a code-name of up to 24 characters.' },
  'group-full': { field: 'group', text: 'This group is full (16 coders).' },
  'invalid-group': { field: 'group', text: 'Enter a code-group of up to 24 characters.' },
  'already-joined': { field: 'group', text: 'Already in a group. Reload the page to join another.' },
};

/** The form on the home page for creating or joining a group. */
export class JoinForm {
  private lookupTimer: ReturnType<typeof setTimeout> | null = null;
  private connected = false;
  private waitingForReply = false;

  constructor(
    private readonly el: JoinFormElements,
    private readonly connection: Pick<Connection, 'on' | 'send' | 'onStatus'>,
    onSubmit: (name: string, group: string) => void,
  ) {
    el.group.maxLength = el.name.maxLength = MAX_NAME_LENGTH;

    el.group.addEventListener('input', () => {
      this.clearError('group');
      this.scheduleLookup();
      this.update();
    });
    el.name.addEventListener('input', () => {
      this.clearError('name');
      this.update();
    });
    el.form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (el.button.disabled) return;
      this.waitingForReply = true;
      this.update();
      onSubmit(this.name, this.group);
    });

    connection.onStatus((status) => this.showStatus(status));
    connection.on('pong', ({ groups, coders }) => {
      el.serverStatus.textContent = `Connected. ${count(groups, 'group')} and ${count(coders, 'coder')} online.`;
    });
    connection.on('group-info', ({ group, members }) => {
      if (group !== this.group) return; // an answer for something typed earlier
      el.button.textContent = members > 0 ? 'Join group' : 'Create group';
      el.groupHint.textContent = members > 0 ? `${count(members, 'coder')} in this group.` : '';
    });
    this.update();
  }

  get name(): string {
    return this.el.name.value.trim();
  }

  get group(): string {
    return this.el.group.value.trim();
  }

  /** Shows why the server refused the join, on the field it concerns. */
  showJoinError(reason: JoinErrorReason): void {
    this.waitingForReply = false;
    const { field, text } = JOIN_ERRORS[reason] ?? { field: 'group', text: 'Could not join.' };
    const input = field === 'name' ? this.el.name : this.el.group;
    const hint = field === 'name' ? this.el.nameHint : this.el.groupHint;
    input.setAttribute('aria-invalid', 'true');
    hint.textContent = text;
    hint.classList.add('error');
    input.focus();
    this.update();
  }

  joined(): void {
    this.waitingForReply = false;
    if (this.lookupTimer) clearTimeout(this.lookupTimer);
    this.update();
  }

  private clearError(field: 'group' | 'name'): void {
    const input = field === 'name' ? this.el.name : this.el.group;
    const hint = field === 'name' ? this.el.nameHint : this.el.groupHint;
    if (input.getAttribute('aria-invalid') !== 'true') return;
    input.removeAttribute('aria-invalid');
    hint.textContent = '';
    hint.classList.remove('error');
  }

  private scheduleLookup(): void {
    if (this.lookupTimer) clearTimeout(this.lookupTimer);
    this.el.button.textContent = 'Create group';
    if (!this.el.group.getAttribute('aria-invalid')) this.el.groupHint.textContent = '';
    if (!this.group) return;
    this.lookupTimer = setTimeout(() => {
      this.lookupTimer = null;
      this.connection.send({ type: 'group-info', group: this.group });
    }, GROUP_LOOKUP_DELAY_MS);
  }

  private showStatus(status: ConnectionStatus): void {
    this.connected = status === 'open';
    if (status === 'connecting') this.el.serverStatus.textContent = 'Connecting to the server…';
    if (status === 'closed') this.el.serverStatus.textContent = 'Cannot reach the server. Retrying…';
    if (status === 'open' && this.group) this.connection.send({ type: 'group-info', group: this.group });
    if (status !== 'open') this.waitingForReply = false;
    this.update();
  }

  private update(): void {
    const invalid = this.el.form.querySelector('[aria-invalid="true"]') !== null;
    this.el.button.disabled = !this.connected || !this.name || !this.group || invalid || this.waitingForReply;
  }
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}
