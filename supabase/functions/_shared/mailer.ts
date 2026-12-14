/* Chooses how email leaves CORTEXA. Provider-independent: Mailgun when configured, otherwise SMTP.
   Moving to a verified domain later means setting the Mailgun secrets; no code changes. */
import { sendMailgun, type Fetch, type Mail, type SendResult } from './notify.ts';
import type { SmtpConfig } from './smtp.ts';

export type Mailer = { provider: 'mailgun' | 'smtp'; send: (to: string, mail: Mail) => Promise<SendResult> };
type Env = (name: string) => string | undefined;

export function smtpConfig(env: Env): SmtpConfig | null {
  const host = env('SMTP_HOST'), user = env('SMTP_USER'), pass = env('SMTP_PASS');
  if (!host || !user || !pass) return null;
  const port = Number(env('SMTP_PORT') ?? '465');
  return { host, port: Number.isFinite(port) && port > 0 ? port : 465, user, pass, from: env('SMTP_FROM') || user };
}

export function resolveMailer(env: Env, f: Fetch, loadSmtp: () => Promise<typeof import('./smtp.ts')>): Mailer | null {
  const key = env('MAILGUN_API_KEY'), domain = env('MAILGUN_DOMAIN'), from = env('MAILGUN_FROM');
  if (key && domain && from) {
    const cfg = { key, domain, from, region: env('MAILGUN_REGION') ?? 'eu' };
    return { provider: 'mailgun', send: (to, mail) => sendMailgun(f, cfg, to, mail) };
  }
  const smtp = smtpConfig(env);
  if (smtp) return { provider: 'smtp', send: async (to, mail) => (await loadSmtp()).sendSmtp(smtp, to, mail) };
  return null;
}
