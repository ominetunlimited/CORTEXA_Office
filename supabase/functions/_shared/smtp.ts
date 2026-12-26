/* SMTP sending for the Edge Functions (Deno). Used when Mailgun is not configured, for example with a
   Gmail account and an app password while the organisation has no sending domain yet.
   Kept in its own file so the Node tests never load the mail library. */
import nodemailer from 'npm:nodemailer@6.9.16';
import type { Mail, SendResult } from './notify.ts';

export interface SmtpConfig { host: string; port: number; user: string; pass: string; from: string }

export async function sendSmtp(cfg: SmtpConfig, to: string, mail: Mail): Promise<SendResult> {
  try {
    const t = nodemailer.createTransport({
      host: cfg.host, port: cfg.port, secure: cfg.port === 465,
      auth: { user: cfg.user, pass: cfg.pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    });
    const info = await t.sendMail({ from: cfg.from, to, subject: mail.subject, text: mail.text, html: mail.html, attachments: mail.attachments?.map((a) => ({ filename: a.filename, content: a.base64, encoding: 'base64', contentType: a.contentType })) });
    return { ok: true, ref: typeof info?.messageId === 'string' ? info.messageId : undefined };
  } catch (e) {
    /* 5xx replies from the server (bad address, bad login) will not improve on retry, except 535 which is a
       configuration fault worth surfacing as permanent too. The message never contains the password. */
    const code = Number((e as { responseCode?: number })?.responseCode ?? 0);
    const permanent = code >= 500 && code < 600;
    return { ok: false, error: permanent ? `mail server refused (${code})` : 'mail server unreachable', permanent };
  }
}
