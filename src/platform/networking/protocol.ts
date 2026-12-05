import { z } from 'zod';
import type { Connection } from './transport';

export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_CHARS = 16_384;

const envelopeSchema = z.strictObject({
  v: z.number().int(),
  roomId: z.string().min(1).max(16),
  roundId: z.string().max(40).nullable(),
  id: z.string().min(8).max(40),
  seq: z.number().int().positive(),
  type: z.string().min(1).max(40),
  payload: z.record(z.string(), z.unknown()),
});

export type Envelope = z.infer<typeof envelopeSchema>;

export type RejectReason =
  | 'oversized'
  | 'malformed'
  | 'version'
  | 'wrong-room'
  | 'duplicate'
  | 'out-of-order'
  | 'invalid-payload';

export interface MessageMeta {
  roundId: string | null;
  seq: number;
}

interface ChannelOptions<In> {
  roomId: string;
  /** Schema for incoming messages, shaped as `{ type, ...payload }`. */
  incoming: z.ZodType<In>;
  /** Round the sender believes is current; stamped on outgoing envelopes. */
  getRoundId: () => string | null;
  onMessage: (message: In, meta: MessageMeta) => void;
  onReject?: (reason: RejectReason) => void;
  onClose?: () => void;
}

interface HeartbeatOptions {
  intervalMs: number;
  timeoutMs: number;
}

const RECENT_IDS = 256;

/**
 * Typed, validated message channel on top of a raw Connection.
 *
 * Every message travels in a versioned envelope. Incoming messages are size-checked,
 * schema-validated, de-duplicated by message ID and required to arrive with strictly
 * increasing sequence numbers. The sender's identity is the connection itself: nothing
 * inside a message is trusted to say who sent it.
 */
export class Channel<In extends { type: string }, Out extends { type: string }> {
  private seq = 0;
  private lastSeq = 0;
  private recentIds: string[] = [];
  private lastHeard = Date.now();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  constructor(
    private readonly connection: Connection,
    private readonly options: ChannelOptions<In>,
  ) {
    connection.onData((data) => this.handle(data));
    connection.onClose(() => {
      if (this.closed) return;
      this.closed = true;
      this.stopHeartbeat();
      options.onClose?.();
    });
  }

  isOpen(): boolean {
    return !this.closed && this.connection.isOpen();
  }

  send(message: Out): void {
    this.sendRaw(message.type, message);
  }

  /** Closes locally without firing `onClose` (the caller already knows). */
  close(): void {
    this.closed = true;
    this.stopHeartbeat();
    this.connection.close();
  }

  /** Sends PINGs and closes the connection when the other side goes silent. */
  startHeartbeat({ intervalMs, timeoutMs }: HeartbeatOptions): void {
    this.stopHeartbeat();
    if (this.connection.watchesLiveness) return;
    this.lastHeard = Date.now();
    this.heartbeat = setInterval(() => {
      if (Date.now() - this.lastHeard > timeoutMs) {
        // Not `this.close()`: a silent peer is an unexpected loss and must reach onClose.
        this.connection.close();
        return;
      }
      this.sendRaw('PING', { type: 'PING' });
    }, intervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private sendRaw(type: string, message: { type: string }): void {
    if (!this.isOpen()) return;
    const { type: _type, ...payload } = message;
    const envelope: Envelope = {
      v: PROTOCOL_VERSION,
      roomId: this.options.roomId,
      roundId: this.options.getRoundId(),
      id: crypto.randomUUID(),
      seq: ++this.seq,
      type,
      payload,
    };
    this.connection.send(envelope);
  }

  private handle(data: unknown): void {
    const reject = (reason: RejectReason) => this.options.onReject?.(reason);

    let size: number;
    try {
      size = typeof data === 'string' ? data.length : JSON.stringify(data).length;
    } catch {
      return reject('malformed');
    }
    if (size > MAX_MESSAGE_CHARS) return reject('oversized');

    const parsed = envelopeSchema.safeParse(data);
    if (!parsed.success) return reject('malformed');
    const envelope = parsed.data;

    if (envelope.v !== PROTOCOL_VERSION) return reject('version');
    if (envelope.roomId !== this.options.roomId) return reject('wrong-room');
    if (this.recentIds.includes(envelope.id)) return reject('duplicate');
    if (envelope.seq <= this.lastSeq) return reject('out-of-order');

    this.lastSeq = envelope.seq;
    this.recentIds.push(envelope.id);
    if (this.recentIds.length > RECENT_IDS) this.recentIds.shift();
    this.lastHeard = Date.now();

    if (envelope.type === 'PING') return this.sendRaw('PONG', { type: 'PONG' });
    if (envelope.type === 'PONG') return;

    const message = this.options.incoming.safeParse({ ...envelope.payload, type: envelope.type });
    if (!message.success) return reject('invalid-payload');
    this.options.onMessage(message.data, { roundId: envelope.roundId, seq: envelope.seq });
  }
}
