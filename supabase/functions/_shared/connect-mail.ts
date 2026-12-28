/* The words of Connect's emails. They name the inviting organisation and the workspace reference, never the title,
   purpose, documents or discussion. */
import type { Mail } from './notify.ts';

export type ConnectMail = {
  id: string; kind: 'invitation' | 'activity' | 'withdrawn' | 'removed'; participant_kind: 'organisation' | 'individual';
  ref: string; from_name: string; email: string | null; has_account: boolean; expires_at: string | null;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function buildConnectEmail(d: ConnectMail, site: string): Mail {
  const base = site.replace(/\/+$/, '');
  const link = !d.has_account && d.participant_kind === 'individual' ? `${base}/?guest=1` : `${base}/`;
  const until = d.expires_at ? new Date(d.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  const how = d.has_account ? 'Sign in' : d.participant_kind === 'individual' ? 'Create a personal account' : 'Sign in to your organisation, or register it,';
  const m = {
    invitation: {
      subject: `${d.from_name} invited you to work together on CORTEXA`,
      head: 'You have a CORTEXA Connect invitation',
      lines: [`${d.from_name} has invited you to a shared workspace (${d.ref}) on CORTEXA Connect.`,
        `${how} using this email address (${d.email}), then open Connect to accept or decline.`,
        `${until ? `The invitation lasts until ${until}. ` : ''}If you were not expecting it, ignore this message.`],
      button: 'Open CORTEXA',
    },
    activity: {
      subject: `New activity in CORTEXA Connect workspace ${d.ref}`,
      head: 'There is new activity',
      lines: [`Something new is waiting for you in workspace ${d.ref}, led by ${d.from_name}.`, 'Sign in and open Connect to see it. This email carries no details for your protection.'],
      button: 'Open CORTEXA',
    },
    withdrawn: {
      subject: `An invitation from ${d.from_name} was withdrawn`,
      head: 'Invitation withdrawn',
      lines: [`${d.from_name} has withdrawn its invitation to CORTEXA Connect workspace ${d.ref}. You do not need to do anything.`],
      button: '',
    },
    removed: {
      subject: `Your access to CORTEXA Connect workspace ${d.ref} has ended`,
      head: 'Access ended',
      lines: [`You no longer have access to workspace ${d.ref}, led by ${d.from_name}. What you already submitted stays on the shared record.`],
      button: '',
    },
  }[d.kind];
  const sign = 'CORTEXA Office. Your office never closes. Work never stops.';
  const text = [...m.lines, ...(m.button ? [link] : []), sign].join('\n\n');
  const html = `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;color:#191936">
<h2 style="margin:0 0 12px">${esc(m.head)}</h2>
${m.lines.map((l) => `<p>${esc(l)}</p>`).join('\n')}
${m.button ? `<p><a href="${esc(link)}" style="display:inline-block;background:#0B8CD0;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${m.button}</a></p>` : ''}
<p style="font-size:12px;color:#66677A">${sign}</p></div>`;
  return { subject: m.subject, text, html };
}
