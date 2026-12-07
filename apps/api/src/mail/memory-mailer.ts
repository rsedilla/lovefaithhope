import type { Mailer, OutgoingMail } from './mailer.js';

// Development and test transport: nothing leaves the process and nothing is written to
// disk or logs. Keeps the last few messages in memory so tests can read them; they are gone
// when the process stops. Refused when APP_ENV is production (config.ts).
export class MemoryMailer implements Mailer {
  private static readonly KEEP = 20;
  private readonly messages: OutgoingMail[] = [];
  /** Tests set this to make the next sends fail. */
  failNext = 0;
  /** Tests set this to fail only messages whose recipient matches. */
  failWhen: ((mail: OutgoingMail) => boolean) | null = null;

  send(mail: OutgoingMail): Promise<void> {
    if (this.failNext > 0 || this.failWhen?.(mail)) {
      if (this.failNext > 0) {
        this.failNext -= 1;
      }
      return Promise.reject(new Error(`simulated failure for ${mail.to}`));
    }
    this.messages.push(mail);
    if (this.messages.length > MemoryMailer.KEEP) {
      this.messages.shift();
    }
    return Promise.resolve();
  }

  get sent(): readonly OutgoingMail[] {
    return this.messages;
  }

  clear(): void {
    this.messages.length = 0;
    this.failNext = 0;
    this.failWhen = null;
  }
}
