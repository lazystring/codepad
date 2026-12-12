import type { Connection, ConnectionStatus } from './connection';
import { MAX_NAME_LENGTH, type JoinErrorReason } from './protocol';

export interface JoinFormElements {
  form: HTMLFormElement;
  room: HTMLInputElement;
  roomHint: HTMLElement;
  name: HTMLInputElement;
  nameHint: HTMLElement;
  button: HTMLButtonElement;
  serverStatus: HTMLElement;
}

/** How long to wait after typing a room name before asking who is in it. */
export const ROOM_LOOKUP_DELAY_MS = 300;

const NAME_STORAGE_KEY = 'codepad.name';

const JOIN_ERRORS: Record<JoinErrorReason, { field: 'room' | 'name'; text: string }> = {
  'name-taken': { field: 'name', text: 'Someone in this room already has that name.' },
  'invalid-name': { field: 'name', text: 'Enter a name of up to 24 characters.' },
  'group-full': { field: 'room', text: 'This room is full (16 people).' },
  'invalid-group': { field: 'room', text: 'Enter a room name of up to 24 characters.' },
  'already-joined': { field: 'room', text: 'You are already in a room. Reload to join another.' },
};

/** The form on the home page for creating or joining a room. */
export class JoinForm {
  private lookupTimer: ReturnType<typeof setTimeout> | null = null;
  private connected = false;
  private waitingForReply = false;

  constructor(
    private readonly el: JoinFormElements,
    private readonly connection: Pick<Connection, 'on' | 'send' | 'onStatus'>,
    onSubmit: (name: string, room: string) => void,
    initialRoom: string,
  ) {
    el.room.maxLength = el.name.maxLength = MAX_NAME_LENGTH;
    el.room.value = initialRoom;
    el.name.value = localStorage.getItem(NAME_STORAGE_KEY) ?? '';

    el.room.addEventListener('input', () => {
      this.clearError('room');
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
      localStorage.setItem(NAME_STORAGE_KEY, this.name);
      this.waitingForReply = true;
      this.update();
      onSubmit(this.name, this.room);
    });

    connection.onStatus((status) => this.showStatus(status));
    connection.on('pong', ({ coders }) => {
      this.setServerStatus('open', `Online · ${count(coders, 'person', 'people')} coding now`);
    });
    connection.on('group-info', ({ group, members }) => {
      if (group !== this.room) return; // an answer for something typed earlier
      el.button.textContent = members > 0 ? 'Join room' : 'Create room';
      el.roomHint.textContent = members > 0 ? `${count(members, 'person', 'people')} here now.` : '';
    });
    this.update();
  }

  get name(): string {
    return this.el.name.value.trim();
  }

  get room(): string {
    return this.el.room.value.trim();
  }

  /** Puts the cursor where the user most likely needs to type. */
  focus(): void {
    (this.name ? this.el.button : this.el.name).focus();
  }

  /** Shows why the server refused the join, on the field it concerns. */
  showJoinError(reason: JoinErrorReason): void {
    this.waitingForReply = false;
    const { field, text } = JOIN_ERRORS[reason] ?? { field: 'room', text: 'Could not join.' };
    const [input, hint] = this.fieldElements(field);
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

  private fieldElements(field: 'room' | 'name'): [HTMLInputElement, HTMLElement] {
    return field === 'name' ? [this.el.name, this.el.nameHint] : [this.el.room, this.el.roomHint];
  }

  private clearError(field: 'room' | 'name'): void {
    const [input, hint] = this.fieldElements(field);
    if (input.getAttribute('aria-invalid') !== 'true') return;
    input.removeAttribute('aria-invalid');
    hint.textContent = '';
    hint.classList.remove('error');
  }

  private scheduleLookup(): void {
    if (this.lookupTimer) clearTimeout(this.lookupTimer);
    this.el.button.textContent = 'Create room';
    if (!this.el.room.getAttribute('aria-invalid')) this.el.roomHint.textContent = '';
    if (!this.room) return;
    this.lookupTimer = setTimeout(() => {
      this.lookupTimer = null;
      this.connection.send({ type: 'group-info', group: this.room });
    }, ROOM_LOOKUP_DELAY_MS);
  }

  private showStatus(status: ConnectionStatus): void {
    this.connected = status === 'open';
    if (status === 'connecting') this.setServerStatus(status, 'Connecting…');
    if (status === 'closed') this.setServerStatus(status, 'Offline · retrying…');
    if (status === 'open' && this.room) this.connection.send({ type: 'group-info', group: this.room });
    if (status !== 'open') this.waitingForReply = false;
    this.update();
  }

  private setServerStatus(status: ConnectionStatus, text: string): void {
    this.el.serverStatus.dataset.status = status;
    this.el.serverStatus.textContent = text;
  }

  private update(): void {
    const invalid = this.el.form.querySelector('[aria-invalid="true"]') !== null;
    this.el.button.disabled = !this.connected || !this.name || !this.room || invalid || this.waitingForReply;
  }
}

function count(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
