import { log } from '../common/logger.js';
import { MailSendError, type Mailer, type OutgoingMail } from './mailer.js';

// The staging recipient list (SKILL.md §2.13; ADR 0043 Decision 2). Staging hands email to the mail server only
// for the addresses on STAGING_MAIL_ALLOWLIST (config.ts). The outbox worker checks it itself before a send, so
// its row ends `cancelled` (outbox.worker.ts). This guard wraps the mailer as a second check for every send,
// including the Launch 1 form emails, which go out directly without the outbox (§8.16).
// Logs never hold the address (§10.8).

/** Whether the list lets an email go to this address: always when no list applies (`null`). Case-insensitive. */
export function onMailAllowlist(list: readonly string[] | null, address: string): boolean {
  return list === null || list.includes(address.trim().toLowerCase());
}

/** A mailer that refuses, without sending, any email whose recipient is not on the list. */
export class AllowlistMailer implements Mailer {
  constructor(
    private readonly inner: Mailer,
    private readonly list: readonly string[],
  ) {}

  async send(mail: OutgoingMail): Promise<void> {
    if (!onMailAllowlist(this.list, mail.to)) {
      log('warn', 'mail.not_sent', { reason: 'not_on_staging_list' });
      // No reply code: nothing reached a mail server. Callers already handle a failed send (and log only
      // this code), so the email is simply not sent.
      throw new MailSendError('not_on_staging_list', undefined);
    }
    await this.inner.send(mail);
  }
}
