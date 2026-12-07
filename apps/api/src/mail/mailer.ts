// The small Mailer interface from ADR 0005 §2 (SKILL.md §2.22). Launch 1 sends directly
// (no outbox, nothing stored, §8.16); Launch 2 moves sending into the outbox worker behind
// this same interface.

export interface OutgoingMail {
  readonly to: string;
  readonly replyTo: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export interface Mailer {
  send(mail: OutgoingMail): Promise<void>;
}

export const MAILER = Symbol('MAILER');

/**
 * A send failure reduced to what may be logged: a short code and, if any, the SMTP reply
 * code. The original error message can hold email addresses, so it is never kept.
 */
export class MailSendError extends Error {
  constructor(
    readonly code: string,
    readonly responseCode: number | undefined,
  ) {
    super('mail_send_failed');
    this.name = 'MailSendError';
  }
}
