/* ==========================================================================
   CORTEXA OFFICE — INTERNAL CHAT & CONNECT MESSAGING ENGINE
   --------------------------------------------------------------------------
   Unified institutional messaging for internal teams, department channels,
   direct messages, token-gated restricted channels, and cross-organisation
   CORTEXA Connect partner workspaces.

   Key institutional guarantees:
   - Automatic offboarding eviction: when a staff member is sacked, suspended,
     or removed, they are instantly stripped from EVERY internal channel,
     DM thread, restricted room, and Connect partner workspace, and all
     their active Access Tokens are revoked.
   - Departed history hygiene: historical messages authored by a removed
     staff member display safely as "Former staff" (respecting privacy debt
     documented in the Dec 2026 CORTEXA status report).
   - Repo-ready Supabase Realtime / Postgres schema shape.
   ========================================================================== */

import type { User } from './types';
import {
  checkModuleAccess,
  revokeAllTokensForUser,
  type AccessModuleKey,
} from './access-control';

export type ChatChannelKind =
  | 'org'         // organisation-wide channel
  | 'department'  // department team room
  | 'group'       // ad-hoc internal working group
  | 'direct'      // 1-to-1 staff message
  | 'restricted'  // role / token-gated channel (Finance, Executive, Audit)
  | 'connect';    // cross-organisation CORTEXA Connect shared room

export interface ChatExternalParticipant {
  id: string;
  name: string;
  orgName: string;
  roleLabel: string;
}

export interface ChatRemovedMember {
  userId: string;
  removedAt: string;
  removedBy: string;
  reason: string;
}

export interface ChatLinkedRecord {
  kind: 'document' | 'correspondence' | 'matter' | 'task' | 'meeting';
  id: string;
  ref?: string;
  title: string;
}

export interface ChatChannel {
  id: string;
  orgId: string;
  name: string;
  description: string;
  kind: ChatChannelKind;
  departmentId?: string;
  /** If set, entering this channel enforces checkModuleAccess (role/title OR valid Access Token). */
  requiredModule?: AccessModuleKey;
  /** Connect workspace metadata for cross-organisation channels */
  connectRef?: string;
  partnerOrgs?: string[];
  externalParticipants?: ChatExternalParticipant[];
  memberIds: string[];
  removedMembers: ChatRemovedMember[];
  pinnedMessageIds: string[];
  createdById: string;
  createdAt: string;
  archived?: boolean;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  orgId: string;
  senderId: string;
  senderName: string;
  senderRole?: string;
  senderOrg?: string;
  isExternal?: boolean;
  /** Flag set once sender is removed/offboarded so UI anonymises live identity cleanly */
  senderDeparted?: boolean;
  body: string;
  replyToId?: string;
  linkedRecords?: ChatLinkedRecord[];
  /** Reaction key (Ominet icon name) -> user IDs */
  reactions: Record<string, string[]>;
  pinned?: boolean;
  system?: boolean;
  editedAt?: string;
  deletedAt?: string;
  createdAt: string;
}

export interface ChatState {
  channels: ChatChannel[];
  messages: ChatMessage[];
  /** `${userId}:${channelId}` -> ISO last-read timestamp */
  reads: Record<string, string>;
}

const CHAT_KEY = 'cortexa.chat.state.v1';
export const CHAT_EVENT = 'cortexa:chat-change';

export const CHAT_REACTIONS = [
  { key: 'like', label: 'Acknowledge' },
  { key: 'insightful', label: 'Insightful' },
  { key: 'trustworthy', label: 'Verified' },
  { key: 'celebrate', label: 'Well done' },
  { key: 'support', label: 'Support' },
  { key: 'bookmark', label: 'Bookmark' },
] as const;

function broadcast() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHAT_EVENT));
  }
}

function ago(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

function seedChat(): ChatState {
  const allIds = [
    'u_1', 'u_2', 'u_3', 'u_4', 'u_5', 'u_6', 'u_7', 'u_8', 'u_9', 'u_10',
    'u_11', 'u_12', 'u_13', 'u_14', 'u_15', 'u_16', 'u_17', 'u_18', 'u_19', 'u_20',
  ];

  const channels: ChatChannel[] = [
    {
      id: 'ch_general',
      orgId: 'org_demo',
      name: 'General Secretariat',
      description: 'Organisation-wide notices, daily coordination, and official updates for all active staff.',
      kind: 'org',
      memberIds: [...allIds],
      removedMembers: [],
      pinnedMessageIds: ['msg_gen_1'],
      createdById: 'u_1',
      createdAt: ago(60 * 24 * 30),
    },
    {
      id: 'ch_registry',
      orgId: 'org_demo',
      name: 'Registry & Dispatch',
      description: 'Incoming correspondence triage, reference numbering, scanning, and courier dispatch desk.',
      kind: 'group',
      departmentId: 'dep_adm',
      memberIds: ['u_1', 'u_2', 'u_4', 'u_9', 'u_15'],
      removedMembers: [],
      pinnedMessageIds: [],
      createdById: 'u_4',
      createdAt: ago(60 * 24 * 25),
    },
    {
      id: 'ch_programmes',
      orgId: 'org_demo',
      name: 'Programmes & Field Ops',
      description: 'Field mission updates, beneficiary reporting, and M&E coordination.',
      kind: 'department',
      departmentId: 'dep_prg',
      memberIds: ['u_1', 'u_5', 'u_10', 'u_11', 'u_16'],
      removedMembers: [],
      pinnedMessageIds: [],
      createdById: 'u_5',
      createdAt: ago(60 * 24 * 22),
    },
    {
      id: 'ch_finance',
      orgId: 'org_demo',
      name: 'Finance & Audit Desk',
      description: 'Budget releases, voucher verification, payment approvals, and audit liaison. Restricted to Finance & Leadership.',
      kind: 'restricted',
      departmentId: 'dep_fin',
      requiredModule: 'finance',
      memberIds: ['u_1', 'u_3', 'u_6', 'u_12', 'u_17'],
      removedMembers: [],
      pinnedMessageIds: ['msg_fin_1'],
      createdById: 'u_6',
      createdAt: ago(60 * 24 * 20),
    },
    {
      id: 'ch_executive',
      orgId: 'org_demo',
      name: 'Executive Briefings',
      description: 'Board chair memos, policy clearances, and confidential executive decisions.',
      kind: 'restricted',
      requiredModule: 'desk-executive',
      memberIds: ['u_1', 'u_2', 'u_3'],
      removedMembers: [],
      pinnedMessageIds: [],
      createdById: 'u_1',
      createdAt: ago(60 * 24 * 18),
    },
    {
      id: 'ch_connect_grant',
      orgId: 'org_demo',
      name: 'Q4 Grant Review · Connect',
      description: 'Shared cross-organisation room with West Africa Health Trust for milestone reporting and compliance sign-off.',
      kind: 'connect',
      connectRef: 'CNT/2026/014',
      partnerOrgs: ['West Africa Health Trust', 'Federal Audit Liaison'],
      externalParticipants: [
        { id: 'ext_1', name: 'Dr. Miriam Mensah', orgName: 'West Africa Health Trust', roleLabel: 'Grants Director' },
        { id: 'ext_2', name: 'Kolawole Ade', orgName: 'Federal Audit Liaison', roleLabel: 'Observer' },
      ],
      memberIds: ['u_1', 'u_5', 'u_6', 'u_16'],
      removedMembers: [],
      pinnedMessageIds: ['msg_con_1'],
      createdById: 'u_1',
      createdAt: ago(60 * 24 * 12),
    },
    {
      id: 'ch_connect_mou',
      orgId: 'org_demo',
      name: 'Ministry Health MOU · Connect',
      description: 'Cross-agency drafting and legal review room for the 2027 Memorandum of Understanding.',
      kind: 'connect',
      connectRef: 'CNT/2026/019',
      partnerOrgs: ['Ministry of Health'],
      externalParticipants: [
        { id: 'ext_3', name: 'Barr. Halima Garba', orgName: 'Ministry of Health', roleLabel: 'Legal Counsel' },
      ],
      memberIds: ['u_1', 'u_2', 'u_3', 'u_4'],
      removedMembers: [],
      pinnedMessageIds: [],
      createdById: 'u_1',
      createdAt: ago(60 * 24 * 6),
    },
    {
      id: 'dm_u1_u2',
      orgId: 'org_demo',
      name: 'Folake Adeyemi',
      description: 'Direct office thread',
      kind: 'direct',
      memberIds: ['u_1', 'u_2'],
      removedMembers: [],
      pinnedMessageIds: [],
      createdById: 'u_1',
      createdAt: ago(60 * 24 * 14),
    },
    {
      id: 'dm_u1_u6',
      orgId: 'org_demo',
      name: 'Chinedu Umeh',
      description: 'Direct office thread',
      kind: 'direct',
      memberIds: ['u_1', 'u_6'],
      removedMembers: [],
      pinnedMessageIds: [],
      createdById: 'u_1',
      createdAt: ago(60 * 24 * 10),
    },
  ];

  const messages: ChatMessage[] = [
    {
      id: 'msg_gen_1',
      channelId: 'ch_general',
      orgId: 'org_demo',
      senderId: 'u_1',
      senderName: 'Adaeze Okonkwo',
      senderRole: 'Executive Director',
      body: 'Reminder: all outgoing circulars and official letters must pass through the Registry before dispatch. Internal updates belong here rather than external consumer apps.',
      reactions: { trustworthy: ['u_2', 'u_4', 'u_6'], like: ['u_3', 'u_5'] },
      pinned: true,
      createdAt: ago(60 * 26),
    },
    {
      id: 'msg_gen_2',
      channelId: 'ch_general',
      orgId: 'org_demo',
      senderId: 'u_4',
      senderName: 'Samuel Odum',
      senderRole: 'Records Officer',
      body: 'Morning everyone. Batch scanning for incoming physical mail closes at 15:30 today so every reference is indexed before close of business.',
      reactions: { like: ['u_2', 'u_15'] },
      createdAt: ago(180),
    },
    {
      id: 'msg_gen_3',
      channelId: 'ch_general',
      orgId: 'org_demo',
      senderId: 'u_5',
      senderName: 'Hauwa Bello',
      senderRole: 'Programmes Manager',
      body: 'Thank you Samuel. Our Q4 field compliance brief is uploaded for anyone reviewing regional milestones.',
      reactions: { insightful: ['u_1', 'u_16'] },
      createdAt: ago(42),
    },
    {
      id: 'msg_reg_1',
      channelId: 'ch_registry',
      orgId: 'org_demo',
      senderId: 'u_2',
      senderName: 'Folake Adeyemi',
      senderRole: 'Executive Secretary',
      body: 'Two urgent invitations arrived by courier from Abuja Civic Centre. Logged and awaiting clearance from the Executive Desk.',
      reactions: { like: ['u_4'] },
      createdAt: ago(110),
    },
    {
      id: 'msg_reg_2',
      channelId: 'ch_registry',
      orgId: 'org_demo',
      senderId: 'u_4',
      senderName: 'Samuel Odum',
      senderRole: 'Records Officer',
      body: 'Received and OCR-indexed. I will attach the digital copies directly to the morning briefing folder.',
      reactions: { trustworthy: ['u_2', 'u_1'] },
      createdAt: ago(38),
    },
    {
      id: 'msg_prg_1',
      channelId: 'ch_programmes',
      orgId: 'org_demo',
      senderId: 'u_16',
      senderName: 'Fatima Zubairu',
      senderRole: 'M&E Officer',
      body: 'Field enumerators have synced all Kano and Enugu baseline sheets. Checking anomaly notes before we push to the Connect review room.',
      reactions: { celebrate: ['u_5', 'u_10'] },
      createdAt: ago(95),
    },
    {
      id: 'msg_fin_1',
      channelId: 'ch_finance',
      orgId: 'org_demo',
      senderId: 'u_6',
      senderName: 'Chinedu Umeh',
      senderRole: 'Finance Manager',
      body: 'Confidential reminder: vendor payment batches require dual verification before release. Please keep all voucher discussions inside this restricted desk.',
      reactions: { trustworthy: ['u_1', 'u_3', 'u_12'] },
      pinned: true,
      createdAt: ago(60 * 14),
    },
    {
      id: 'msg_fin_2',
      channelId: 'ch_finance',
      orgId: 'org_demo',
      senderId: 'u_12',
      senderName: 'Blessing Okoro',
      senderRole: 'Accountant',
      body: 'Monthly bank reconciliation is balanced. Three supplier invoices remain in Under Review awaiting departmental sign-off.',
      reactions: { like: ['u_6'] },
      createdAt: ago(64),
    },
    {
      id: 'msg_fin_3',
      channelId: 'ch_finance',
      orgId: 'org_demo',
      senderId: 'u_1',
      senderName: 'Adaeze Okonkwo',
      senderRole: 'Executive Director',
      body: 'Approved. Also note that Tunde Alabi requested a 24-hour read token for field imprest verification — pending review in Admin Console.',
      reactions: { support: ['u_6'] },
      createdAt: ago(19),
    },
    {
      id: 'msg_exe_1',
      channelId: 'ch_executive',
      orgId: 'org_demo',
      senderId: 'u_3',
      senderName: 'Dr. Emmanuel Eze',
      senderRole: 'Board Chair',
      body: 'Please circulate the revised governance charter draft ahead of Thursday’s Board session.',
      reactions: { like: ['u_1', 'u_2'] },
      createdAt: ago(140),
    },
    {
      id: 'msg_con_1',
      channelId: 'ch_connect_grant',
      orgId: 'org_demo',
      senderId: 'ext_1',
      senderName: 'Dr. Miriam Mensah',
      senderRole: 'Grants Director',
      senderOrg: 'West Africa Health Trust',
      isExternal: true,
      body: 'Thank you for opening the Q4 Review room. Our team will only review files submitted into this Connect workspace and will sign off on milestone 3 here.',
      reactions: { trustworthy: ['u_1', 'u_5'] },
      pinned: true,
      createdAt: ago(60 * 9),
    },
    {
      id: 'msg_con_2',
      channelId: 'ch_connect_grant',
      orgId: 'org_demo',
      senderId: 'u_5',
      senderName: 'Hauwa Bello',
      senderRole: 'Programmes Manager',
      senderOrg: 'Cortexa Demo Foundation',
      body: 'Welcome Dr. Mensah. The consolidated disbursement table and M&E summary will be attached before 17:00 today.',
      reactions: { like: ['ext_1', 'u_6'] },
      createdAt: ago(55),
    },
    {
      id: 'msg_con_3',
      channelId: 'ch_connect_mou',
      orgId: 'org_demo',
      senderId: 'ext_3',
      senderName: 'Barr. Halima Garba',
      senderRole: 'Legal Counsel',
      senderOrg: 'Ministry of Health',
      isExternal: true,
      body: 'Clause 7.2 regarding shared archival retention has been redlined and looks balanced from our legal desk.',
      reactions: { insightful: ['u_1', 'u_3'] },
      createdAt: ago(28),
    },
    {
      id: 'msg_dm_1',
      channelId: 'dm_u1_u2',
      orgId: 'org_demo',
      senderId: 'u_2',
      senderName: 'Folake Adeyemi',
      senderRole: 'Executive Secretary',
      body: 'Director, your 14:00 briefing pack with the Board Chair is ready inside the Executive Desk.',
      reactions: { like: ['u_1'] },
      createdAt: ago(16),
    },
    {
      id: 'msg_dm_2',
      channelId: 'dm_u1_u6',
      orgId: 'org_demo',
      senderId: 'u_6',
      senderName: 'Chinedu Umeh',
      senderRole: 'Finance Manager',
      body: 'I have flagged two budget lines crossing 80% utilisation ahead of Friday’s leadership review.',
      reactions: { like: ['u_1'] },
      createdAt: ago(75),
    },
  ];

  // Mark older messages read so the user starts with crisp realistic unread indicators
  const reads: Record<string, string> = {
    'u_1:ch_general': ago(60),
    'u_1:ch_programmes': ago(120),
    'u_1:ch_finance': ago(120),
    'u_1:ch_connect_grant': ago(120),
    'u_1:ch_connect_mou': ago(120),
    'u_1:dm_u1_u2': ago(120),
  };

  return { channels, messages, reads };
}

export function loadChatState(): ChatState {
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    if (!raw) {
      const initial = seedChat();
      localStorage.setItem(CHAT_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as ChatState;
    if (!parsed || !Array.isArray(parsed.channels) || !Array.isArray(parsed.messages)) {
      const initial = seedChat();
      localStorage.setItem(CHAT_KEY, JSON.stringify(initial));
      return initial;
    }
    return {
      channels: parsed.channels,
      messages: parsed.messages,
      reads: parsed.reads ?? {},
    };
  } catch {
    return seedChat();
  }
}

export function saveChatState(state: ChatState) {
  try { localStorage.setItem(CHAT_KEY, JSON.stringify(state)); } catch { /* ignore */ }
  broadcast();
}

/** Ensures a non-demo organisation has starter channels instead of an empty screen. */
export function ensureOrgChatRooms(orgId: string, creator: User) {
  const st = loadChatState();
  if (st.channels.some((c) => c.orgId === orgId)) return;
  const now = new Date().toISOString();
  const genId = `ch_gen_${orgId.slice(0, 8)}`;
  const regId = `ch_reg_${orgId.slice(0, 8)}`;
  st.channels.push(
    {
      id: genId,
      orgId,
      name: 'General Secretariat',
      description: 'Organisation-wide notices, coordination, and official updates.',
      kind: 'org',
      memberIds: [creator.id],
      removedMembers: [],
      pinnedMessageIds: [],
      createdById: creator.id,
      createdAt: now,
    },
    {
      id: regId,
      orgId,
      name: 'Registry & Dispatch',
      description: 'Incoming correspondence triage, filing, and dispatch coordination.',
      kind: 'group',
      memberIds: [creator.id],
      removedMembers: [],
      pinnedMessageIds: [],
      createdById: creator.id,
      createdAt: now,
    },
  );
  st.messages.push({
    id: `msg_boot_${Date.now().toString(36)}`,
    channelId: genId,
    orgId,
    senderId: 'system',
    senderName: 'System',
    body: 'General Secretariat room initialised. Use Promote to File Jacket on any message to freeze it into an official record.',
    reactions: {},
    system: true,
    createdAt: now,
  });
  saveChatState(st);
}

export function canAccessChannel(user: User | null | undefined, channel: ChatChannel): {
  allowed: boolean;
  reason?: string;
  via?: 'role' | 'title' | 'token' | 'member' | 'denied';
  tokenExpiresAt?: string;
} {
  if (!user || !user.active) {
    return { allowed: false, via: 'denied', reason: 'Your account has been deactivated or removed from this workspace.' };
  }
  const wasRemoved = channel.removedMembers.some((r) => r.userId === user.id) && !channel.memberIds.includes(user.id);
  if (wasRemoved) {
    return { allowed: false, via: 'denied', reason: 'Your membership in this channel was revoked.' };
  }
  if (channel.requiredModule) {
    const decision = checkModuleAccess(user, channel.requiredModule);
    if (!decision.allowed) {
      return {
        allowed: false,
        via: 'denied',
        reason: decision.reason,
      };
    }
    if (decision.via === 'token') {
      return {
        allowed: true,
        via: 'token',
        tokenExpiresAt: decision.token?.expiresAt,
      };
    }
    return { allowed: true, via: decision.via };
  }
  if (channel.kind === 'org') return { allowed: true, via: 'member' };
  if (channel.memberIds.includes(user.id)) return { allowed: true, via: 'member' };
  if (user.role === 'Organisation Admin' || user.role === 'Super Admin') {
    return channel.kind === 'direct'
      ? { allowed: false, via: 'denied', reason: 'Private direct conversation between other staff members.' }
      : { allowed: true, via: 'role' };
  }
  return { allowed: false, via: 'denied', reason: 'Only invited members may enter this channel.' };
}

export function getUnreadCount(state: ChatState, user: User | null | undefined, channelId?: string): number {
  if (!user || !user.active) return 0;
  const targets = channelId
    ? state.channels.filter((c) => c.id === channelId)
    : state.channels.filter((c) => c.orgId === user.orgId && !c.archived && canAccessChannel(user, c).allowed);

  let count = 0;
  for (const ch of targets) {
    const lastRead = state.reads[`${user.id}:${ch.id}`];
    for (const m of state.messages) {
      if (m.channelId !== ch.id || m.deletedAt || m.senderId === user.id) continue;
      if (!lastRead || m.createdAt > lastRead) count += 1;
    }
  }
  return count;
}

export function markChannelRead(userId: string, channelId: string) {
  const st = loadChatState();
  const key = `${userId}:${channelId}`;
  const now = new Date().toISOString();
  if (st.reads[key] && st.reads[key] >= now) return;
  st.reads[key] = now;
  saveChatState(st);
}

export function postChatMessage(input: {
  channelId: string;
  user: User;
  orgName: string;
  body: string;
  replyToId?: string;
  linkedRecords?: ChatLinkedRecord[];
}): ChatMessage | null {
  const text = input.body.trim();
  if (!text && (!input.linkedRecords || input.linkedRecords.length === 0)) return null;
  const st = loadChatState();
  const ch = st.channels.find((c) => c.id === input.channelId);
  if (!ch) return null;
  const msg: ChatMessage = {
    id: `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    channelId: ch.id,
    orgId: ch.orgId,
    senderId: input.user.id,
    senderName: input.user.name,
    senderRole: input.user.title,
    senderOrg: ch.kind === 'connect' ? input.orgName : undefined,
    body: text,
    replyToId: input.replyToId,
    linkedRecords: input.linkedRecords && input.linkedRecords.length ? input.linkedRecords : undefined,
    reactions: {},
    createdAt: new Date().toISOString(),
  };
  st.messages.push(msg);
  st.reads[`${input.user.id}:${ch.id}`] = msg.createdAt;
  saveChatState(st);
  return msg;
}

export function toggleMessageReaction(messageId: string, userId: string, reactionKey: string) {
  const st = loadChatState();
  const msg = st.messages.find((m) => m.id === messageId);
  if (!msg) return;
  const list = msg.reactions[reactionKey] ?? [];
  if (list.includes(userId)) {
    const filtered = list.filter((id) => id !== userId);
    if (filtered.length === 0) delete msg.reactions[reactionKey];
    else msg.reactions[reactionKey] = filtered;
  } else {
    msg.reactions[reactionKey] = [...list, userId];
  }
  saveChatState(st);
}

export function togglePinMessage(channelId: string, messageId: string) {
  const st = loadChatState();
  const ch = st.channels.find((c) => c.id === channelId);
  const msg = st.messages.find((m) => m.id === messageId && m.channelId === channelId);
  if (!ch || !msg) return;
  const pinned = !msg.pinned;
  msg.pinned = pinned;
  if (pinned) {
    if (!ch.pinnedMessageIds.includes(messageId)) ch.pinnedMessageIds.push(messageId);
  } else {
    ch.pinnedMessageIds = ch.pinnedMessageIds.filter((id) => id !== messageId);
  }
  saveChatState(st);
}

export function editChatMessage(messageId: string, userId: string, newBody: string) {
  const trimmed = newBody.trim();
  if (!trimmed) return;
  const st = loadChatState();
  const msg = st.messages.find((m) => m.id === messageId && m.senderId === userId && !m.deletedAt);
  if (!msg) return;
  msg.body = trimmed;
  msg.editedAt = new Date().toISOString();
  saveChatState(st);
}

export function deleteChatMessage(messageId: string, user: User) {
  const st = loadChatState();
  const msg = st.messages.find((m) => m.id === messageId);
  if (!msg) return;
  const isAdmin = user.role === 'Organisation Admin' || user.role === 'Super Admin';
  if (msg.senderId !== user.id && !isAdmin) return;
  msg.deletedAt = new Date().toISOString();
  msg.body = 'Message removed';
  msg.linkedRecords = undefined;
  msg.pinned = false;
  saveChatState(st);
}

export function createChatChannel(input: {
  orgId: string;
  name: string;
  description: string;
  kind: ChatChannelKind;
  departmentId?: string;
  requiredModule?: AccessModuleKey;
  memberIds: string[];
  partnerOrg?: string;
  partnerContact?: string;
  createdBy: User;
}): ChatChannel {
  const st = loadChatState();
  const memberSet = new Set([input.createdBy.id, ...input.memberIds]);
  const id = `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const channel: ChatChannel = {
    id,
    orgId: input.orgId,
    name: input.name.trim(),
    description: input.description.trim() || 'Internal office communication channel.',
    kind: input.kind,
    departmentId: input.departmentId,
    requiredModule: input.kind === 'restricted' ? (input.requiredModule ?? 'chat-restricted') : undefined,
    connectRef: input.kind === 'connect' ? `CNT/${new Date().getFullYear()}/${String(Math.floor(100 + Math.random() * 899))}` : undefined,
    partnerOrgs: input.kind === 'connect' && input.partnerOrg ? [input.partnerOrg.trim()] : undefined,
    externalParticipants:
      input.kind === 'connect' && input.partnerOrg
        ? [{
            id: `ext_${Date.now().toString(36)}`,
            name: input.partnerContact?.trim() || 'Partner Representative',
            orgName: input.partnerOrg.trim(),
            roleLabel: 'External Partner',
          }]
        : undefined,
    memberIds: Array.from(memberSet),
    removedMembers: [],
    pinnedMessageIds: [],
    createdById: input.createdBy.id,
    createdAt: new Date().toISOString(),
  };

  st.channels.push(channel);
  st.messages.push({
    id: `msg_sys_${Date.now().toString(36)}`,
    channelId: id,
    orgId: input.orgId,
    senderId: 'system',
    senderName: 'System',
    body: `${input.createdBy.name} opened this ${input.kind === 'connect' ? 'CORTEXA Connect shared room' : input.kind === 'restricted' ? 'restricted channel' : 'channel'}.`,
    reactions: {},
    system: true,
    createdAt: new Date().toISOString(),
  });
  st.reads[`${input.createdBy.id}:${id}`] = new Date().toISOString();
  saveChatState(st);
  return channel;
}

export function getOrCreateDirectChannel(orgId: string, me: User, peer: User): ChatChannel {
  const st = loadChatState();
  const existing = st.channels.find(
    (c) =>
      c.kind === 'direct' &&
      c.orgId === orgId &&
      c.memberIds.includes(me.id) &&
      c.memberIds.includes(peer.id),
  );
  if (existing) return existing;
  const id = `dm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const channel: ChatChannel = {
    id,
    orgId,
    name: peer.name,
    description: `Direct office thread with ${peer.title}`,
    kind: 'direct',
    memberIds: [me.id, peer.id],
    removedMembers: [],
    pinnedMessageIds: [],
    createdById: me.id,
    createdAt: new Date().toISOString(),
  };
  st.channels.push(channel);
  saveChatState(st);
  return channel;
}

export function addMemberToChannel(channelId: string, userId: string, actorName: string, userName: string) {
  const st = loadChatState();
  const ch = st.channels.find((c) => c.id === channelId);
  if (!ch) return;
  if (!ch.memberIds.includes(userId)) ch.memberIds.push(userId);
  ch.removedMembers = ch.removedMembers.filter((r) => r.userId !== userId);
  st.messages.push({
    id: `msg_sys_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 4)}`,
    channelId,
    orgId: ch.orgId,
    senderId: 'system',
    senderName: 'System',
    body: `${actorName} added ${userName} to this room.`,
    reactions: {},
    system: true,
    createdAt: new Date().toISOString(),
  });
  saveChatState(st);
}

export function removeMemberFromChannel(
  channelId: string,
  userId: string,
  actorName: string,
  reason = 'Membership revoked',
) {
  const st = loadChatState();
  const ch = st.channels.find((c) => c.id === channelId);
  if (!ch) return;
  if (!ch.memberIds.includes(userId)) return;
  ch.memberIds = ch.memberIds.filter((id) => id !== userId);
  ch.removedMembers.push({
    userId,
    removedAt: new Date().toISOString(),
    removedBy: actorName,
    reason,
  });
  st.messages.push({
    id: `msg_sys_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 4)}`,
    channelId,
    orgId: ch.orgId,
    senderId: 'system',
    senderName: 'System',
    body: `A member was removed from this room by ${actorName}. Access ended immediately.`,
    reactions: {},
    system: true,
    createdAt: new Date().toISOString(),
  });
  saveChatState(st);
}

/**
 * Automatic ecosystem eviction when a staff member is sacked, suspended,
 * deactivated, or removed from the organisation.
 *
 * 1. Strips user from EVERY internal channel, department group, restricted room,
 *    direct thread, and CORTEXA Connect shared room.
 * 2. Marks historical message authorship cleanly as departed ("Former staff").
 * 3. Logs permanent removal notice inside every affected room.
 * 4. Revokes every scoped Access Token belonging to or redeemed by that staff member.
 */
export function evictUserFromAllChatSpaces(
  userId: string,
  actorName: string,
  reason = 'Staff removed from organisation',
): { channelsRemoved: number; tokensRevoked: number; messagesAnonymised: number } {
  const st = loadChatState();
  const nowIso = new Date().toISOString();
  let channelsRemoved = 0;

  for (const ch of st.channels) {
    if (ch.memberIds.includes(userId)) {
      ch.memberIds = ch.memberIds.filter((id) => id !== userId);
      if (!ch.removedMembers.some((r) => r.userId === userId)) {
        ch.removedMembers.push({
          userId,
          removedAt: nowIso,
          removedBy: actorName,
          reason,
        });
      }
      st.messages.push({
        id: `msg_evict_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        channelId: ch.id,
        orgId: ch.orgId,
        senderId: 'system',
        senderName: 'System',
        body: `Former staff member automatically removed from this ${ch.kind === 'connect' ? 'CORTEXA Connect room' : 'channel'} following offboarding.`,
        reactions: {},
        system: true,
        createdAt: nowIso,
      });
      channelsRemoved += 1;
    }
  }

  let messagesAnonymised = 0;
  for (const m of st.messages) {
    if (m.senderId === userId && !m.senderDeparted) {
      m.senderDeparted = true;
      m.senderName = 'Former staff';
      m.senderRole = 'Removed member';
      messagesAnonymised += 1;
    }
  }

  if (channelsRemoved > 0 || messagesAnonymised > 0) {
    saveChatState(st);
  }

  const tokensRevoked = revokeAllTokensForUser(userId, actorName, reason);
  return { channelsRemoved, tokensRevoked, messagesAnonymised };
}

/** Counts how many channels a staff member currently sits inside (for Offboard modal preview). */
export function countUserChatMemberships(userId: string): number {
  const st = loadChatState();
  return st.channels.filter((c) => c.memberIds.includes(userId)).length;
}

/** Defensive reconciliation: ensures no inactive/deleted user remains in any chat room. */
export function syncChatMembershipWithUsers(users: User[]) {
  if (!users.length) return;
  const inactiveIds = new Set(users.filter((u) => !u.active).map((u) => u.id));
  const knownIds = new Set(users.map((u) => u.id));
  const st = loadChatState();
  const toEvict = new Set<string>();
  for (const ch of st.channels) {
    for (const id of ch.memberIds) {
      if (inactiveIds.has(id) || (id.startsWith('u_') && !knownIds.has(id))) {
        toEvict.add(id);
      }
    }
  }
  toEvict.forEach((uid) => {
    evictUserFromAllChatSpaces(uid, 'System', 'Automatic sync after account deactivation');
  });
}

export function getChatDisplayName(ch: ChatChannel, meId: string, users: User[]): string {
  if (ch.kind !== 'direct') return ch.name;
  const otherId = ch.memberIds.find((id) => id !== meId);
  if (!otherId) return 'Former staff';
  const found = users.find((u) => u.id === otherId);
  return found && found.active ? found.name : 'Former staff';
}
