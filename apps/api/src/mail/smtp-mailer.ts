import nodemailer, { type Transporter } from 'nodemailer';
import type { SmtpSettings } from '../config/config.js';
import { MailSendError, type Mailer, type OutgoingMail } from './mailer.js';

// Amazon SES over SMTP through nodemailer (ADR 0064, SKILL.md §2.22). Host, port and the
// SMTP key come from the server env only (§1.11). TLS is required: port 465 uses TLS from
// the start, other ports must upgrade with STARTTLS.
/**
 * For tests only: trust this certificate and no other, so a fake SMTP server on the test machine can offer
 * STARTTLS with a throwaway certificate (ADR 0038 Decision 8). Node's `tls.ca` replaces the default list of
 * authorities, it does not add to it: a mailer made with this could not reach a real mail server. Certificate
 * checking stays on. No setting reaches this: the API never passes it (app.ts mailerFor).
 */
export interface OnlyTrust {
  readonly ca: string;
  readonly servername: string;
}

export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter;

  constructor(
    settings: SmtpSettings,
    private readonly from: string,
    onlyTrust?: OnlyTrust,
  ) {
    this.transporter = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
      requireTLS: settings.port !== 465,
      auth: { user: settings.user, pass: settings.pass },
      ...(onlyTrust ? { tls: { ca: onlyTrust.ca, servername: onlyTrust.servername } } : {}),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      dnsTimeout: 10_000,
      // Message content is built by us; still, never let content pull in files or URLs.
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false,
      debug: false,
    });
  }

  async send(mail: OutgoingMail): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.from,
        to: mail.to,
        replyTo: mail.replyTo,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
    } catch (error) {
      const e = error as { code?: unknown; responseCode?: unknown };
      throw new MailSendError(
        typeof e.code === 'string' && /^[A-Z_]{2,32}$/.test(e.code) ? e.code : 'UNKNOWN',
        typeof e.responseCode === 'number' ? e.responseCode : undefined,
      );
    }
  }
}
