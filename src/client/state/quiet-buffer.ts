/**
 * Quiet Mode's local hospitality buffer (Spec #22 §21).
 *
 * While Quiet Mode is on, received hospitality and encouragements are held
 * silently instead of surfacing as popups. Toggling Quiet Mode off releases
 * them in arrival order so the Courtyard warms back up gently, never in a burst.
 */
export type HospitalityKind = "tea" | "encouragement" | "presence";

export interface HospitalityEvent {
  id: string;
  kind: HospitalityKind;
  /** Zero-guilt copy rendered locally when the event is finally released. */
  label: string;
}

export class QuietBuffer {
  private queue: HospitalityEvent[] = [];

  constructor(private readonly isQuiet: () => boolean) {}

  /**
   * Offer an event to the buffer. Returns true when Quiet Mode held it, and
   * false when it should be delivered immediately.
   */
  receive(event: HospitalityEvent): boolean {
    if (!this.isQuiet()) return false;
    this.queue.push(event);
    return true;
  }

  /** Drain the buffer only once Quiet Mode is off; otherwise hold everything. */
  release(): HospitalityEvent[] {
    if (this.isQuiet()) return [];
    const released = this.queue;
    this.queue = [];
    return released;
  }

  size(): number {
    return this.queue.length;
  }

  clear(): void {
    this.queue = [];
  }
}
