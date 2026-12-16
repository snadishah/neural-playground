import type { TrainerState } from '../engine/trainer.ts';
import { parseEvent, type CommandBody, type EngineEvent } from './protocol.ts';

export interface Port {
  postMessage(message: unknown): void;
  onmessage: ((message: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  terminate(): void;
}

type Opener = Extract<CommandBody, { type: 'init' | 'restore' | 'reset' }>;

/** Main-thread side of the protocol. Drops every event that belongs to an older run. */
export class EngineClient {
  private port: Port | null = null;
  private runId = 0;
  private seq = 0;
  private eventSeq = -1;
  private waiting: { seq: number; resolve: (s: TrainerState) => void; reject: (e: Error) => void }[] = [];
  private readonly connect: () => Port;
  private readonly onEvent: (event: EngineEvent) => void;
  private readonly onCrash: (message: string) => void;

  constructor(connect: () => Port, onEvent: (event: EngineEvent) => void, onCrash: (message: string) => void) {
    this.connect = connect;
    this.onEvent = onEvent;
    this.onCrash = onCrash;
  }

  start(): void {
    this.stop();
    const port = this.connect();
    this.port = port;
    this.eventSeq = -1;
    port.onmessage = (message) => this.receive(message.data);
    port.onerror = (event) => this.crash(event.message || 'The training worker could not start');
    port.onmessageerror = () => this.crash('A message from the training worker could not be read');
  }

  stop(): void {
    this.port?.terminate();
    this.port = null;
    this.abandon('The engine was restarted');
  }

  /** Starts a new run. Anything still in flight for the old one is ignored. */
  open(command: Opener): void {
    this.runId++;
    this.abandon('A new run started');
    this.send(command);
  }

  send(command: CommandBody): number {
    const seq = this.seq++;
    this.port?.postMessage({ runId: this.runId, seq, ...command });
    return seq;
  }

  /** Full optimizer state, for saving and exporting. */
  snapshot(): Promise<TrainerState> {
    return new Promise((resolve, reject) => {
      if (!this.port) return reject(new Error('The engine is not running'));
      this.waiting.push({ seq: this.send({ type: 'snapshot' }), resolve, reject });
    });
  }

  private receive(data: unknown): void {
    const event = parseEvent(data);
    if (!event) return this.crash('The training worker sent an unreadable message');
    if (event.runId !== this.runId || event.seq <= this.eventSeq) return;
    this.eventSeq = event.seq;
    if (event.type === 'state') {
      const index = this.waiting.findIndex((w) => w.seq === event.ack);
      if (index >= 0) this.waiting.splice(index, 1)[0]!.resolve(event.state);
      return;
    }
    this.onEvent(event);
  }

  private crash(message: string): void {
    this.stop();
    this.onCrash(message);
  }

  private abandon(reason: string): void {
    const waiting = this.waiting;
    this.waiting = [];
    waiting.forEach((w) => w.reject(new Error(reason)));
  }
}
