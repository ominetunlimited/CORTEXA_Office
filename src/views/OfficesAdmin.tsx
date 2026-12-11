import { useState } from 'react';
import { useStore } from '../lib/store';
import { Field, Modal, Avatar, EmptyState } from '../components/ui';
import { IcPlus } from '../components/icons';
import { OFFICE_TYPES, OFFICE_MEMBER_ROLES, type Office, type OfficeMemberRole } from '../lib/types';

/* Offices: the organisation's executive and administrative units, each with a head and a small team. */
export function OfficesTab() {
  const { db, me, users, saveOffice, setOfficeMember, removeOfficeMember } = useStore();
  const offices = db.offices.filter((o) => o.orgId === me?.orgId).sort((a, b) => a.name.localeCompare(b.name));
  const [edit, setEdit] = useState<Office | 'new' | null>(null);
  const [team, setTeam] = useState<Office | null>(null);
  const name = (id?: string) => users.find((u) => u.id === id)?.name ?? 'No head assigned';
  const parentName = (id?: string) => offices.find((o) => o.id === id)?.name;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <p className="text-[12.5px] text-ink-soft flex-1">Offices group the people who work for an executive or a unit. They are for structure and clarity; access is still controlled by roles and permissions.</p>
        <button className="btn-primary" onClick={() => setEdit('new')}><IcPlus size={14} /> New office</button>
      </div>
      {offices.length === 0 ? <EmptyState icon={<IcPlus size={20} />} title="No offices yet" body="Create the first office, for example the Office of the Director, and add its team." /> : (
        <div className="grid md:grid-cols-2 gap-3">
          {offices.map((o) => (
            <section key={o.id} className="card p-4" data-office={o.code}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-ink">{o.name} <span className="ref text-ink-faint ml-1">{o.code}</span></p>
                  <p className="text-[11.5px] text-ink-faint">{o.officeType}{parentName(o.parentOfficeId) ? ` · under ${parentName(o.parentOfficeId)}` : ''} · {o.status}</p>
                  <p className="text-[12px] text-ink-soft mt-1">Head: {name(o.headUserId)}</p>
                  {o.description && <p className="text-[12px] text-ink-faint mt-1">{o.description}</p>}
                </div>
                <div className="flex gap-1">
                  <button className="btn-ghost btn-sm" onClick={() => setTeam(o)}>Team ({o.members?.length ?? 0})</button>
                  <button className="btn-ghost btn-sm" onClick={() => setEdit(o)}>Edit</button>
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
      {edit && <OfficeModal office={edit === 'new' ? undefined : edit} offices={offices} onClose={() => setEdit(null)} onSave={(v) => { saveOffice(v); setEdit(null); }} />}
      {team && <TeamModal office={offices.find((o) => o.id === team.id) ?? team} onClose={() => setTeam(null)} onSet={setOfficeMember} onRemove={removeOfficeMember} />}
    </div>
  );
}

function OfficeModal({ office, offices, onClose, onSave }: { office?: Office; offices: Office[]; onClose: () => void; onSave: (v: Parameters<ReturnType<typeof useStore>['saveOffice']>[0]) => void }) {
  const { users, me } = useStore();
  const [code, setCode] = useState(office?.code ?? ''); const [nm, setNm] = useState(office?.name ?? ''); const [type, setType] = useState(office?.officeType ?? 'Executive');
  const [desc, setDesc] = useState(office?.description ?? ''); const [parent, setParent] = useState(office?.parentOfficeId ?? ''); const [head, setHead] = useState(office?.headUserId ?? ''); const [status, setStatus] = useState(office?.status ?? 'Active');
  const valid = nm.trim() && /^[A-Za-z0-9-]{1,12}$/.test(code.trim());
  return (
    <Modal open onClose={onClose} title={office ? 'Edit office' : 'New office'}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!valid} onClick={() => onSave({ id: office?.id, code: code.trim(), name: nm.trim(), officeType: type, description: desc.trim() || undefined, parentId: parent || undefined, headUserId: head || undefined, status })}>{office ? 'Save changes' : 'Create office'}</button></>}>
      <div className="space-y-3">
        <Field label="Name" req><input className="input" value={nm} onChange={(e) => setNm(e.target.value)} placeholder="Office of the Director" /></Field>
        <Field label="Code" req hint="Up to 12 letters, digits or hyphens. It cannot be changed later."><input className="input" value={code} disabled={!!office} onChange={(e) => setCode(e.target.value)} placeholder="DIR" /></Field>
        <Field label="Type"><select className="input" value={type} onChange={(e) => setType(e.target.value as Office['officeType'])}>{OFFICE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Sits under"><select className="input" value={parent} onChange={(e) => setParent(e.target.value)}><option value="">Top level</option>{offices.filter((o) => o.id !== office?.id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <Field label="Head of office"><select className="input" value={head} onChange={(e) => setHead(e.target.value)}><option value="">Not assigned</option>{users.filter((u) => u.active && u.orgId === me?.orgId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Description"><textarea className="input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
        {office && <Field label="Status"><select className="input" value={status} onChange={(e) => setStatus(e.target.value as 'Active' | 'Inactive')}><option>Active</option><option>Inactive</option></select></Field>}
      </div>
    </Modal>
  );
}

function TeamModal({ office, onClose, onSet, onRemove }: { office: Office; onClose: () => void; onSet: (o: string, u: string, r: OfficeMemberRole) => void; onRemove: (o: string, u: string) => void }) {
  const { users, me } = useStore();
  const [who, setWho] = useState(''); const [role, setRole] = useState<OfficeMemberRole>('Member');
  const members = office.members ?? [];
  const candidates = users.filter((u) => u.active && u.orgId === me?.orgId && !members.some((m) => m.userId === u.id));
  return (
    <Modal open onClose={onClose} title={`${office.name}: team`} subtitle="Membership describes who works for this office. It does not grant access to anything."
      footer={<button className="btn-ghost" onClick={onClose}>Done</button>}>
      <div className="space-y-3">
        {members.length === 0 ? <p className="text-[12.5px] text-ink-faint">No team members yet.</p> : (
          <ul className="divide-y divide-line-soft">{members.map((m) => {
            const u = users.find((x) => x.id === m.userId);
            return (
              <li key={m.userId} className="py-2 flex items-center gap-2" data-member={u?.name}>
                {u && <Avatar name={u.name} color={u.color} size={24} />}
                <span className="text-[13px] flex-1 truncate">{u?.name ?? 'Former member'}</span>
                <select className="input !w-auto !py-1 text-[12px]" aria-label={`Role of ${u?.name}`} value={m.officeRole} onChange={(e) => onSet(office.id, m.userId, e.target.value as OfficeMemberRole)}>{OFFICE_MEMBER_ROLES.map((r) => <option key={r}>{r}</option>)}</select>
                <button className="btn-ghost btn-sm !text-clay-600" onClick={() => onRemove(office.id, m.userId)}>Remove</button>
              </li>
            );
          })}</ul>
        )}
        <div className="flex gap-2 items-end pt-2 border-t border-line-soft">
          <div className="flex-1"><Field label="Add a person"><select className="input" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose…</option>{candidates.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field></div>
          <div><Field label="Role"><select className="input" value={role} onChange={(e) => setRole(e.target.value as OfficeMemberRole)}>{OFFICE_MEMBER_ROLES.map((r) => <option key={r}>{r}</option>)}</select></Field></div>
          <button className="btn-primary" disabled={!who} onClick={() => { onSet(office.id, who, role); setWho(''); }}>Add</button>
        </div>
      </div>
    </Modal>
  );
}
