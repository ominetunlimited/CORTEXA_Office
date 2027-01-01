import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import {
  ACCESS_MODULES,
  ACCESS_TOKEN_EVENT,
  formatRemaining,
  type AccessModuleKey,
} from '../lib/access-control';
import {
  CHAT_EVENT,
  CHAT_REACTIONS,
  addMemberToChannel,
  canAccessChannel,
  createChatChannel,
  deleteChatMessage,
  editChatMessage,
  ensureOrgChatRooms,
  evictUserFromAllChatSpaces,
  getChatDisplayName,
  getOrCreateDirectChannel,
  getUnreadCount,
  loadChatState,
  markChannelRead,
  postChatMessage,
  removeMemberFromChannel,
  syncChatMembershipWithUsers,
  toggleMessageReaction,
  togglePinMessage,
  type ChatChannel,
  type ChatChannelKind,
  type ChatLinkedRecord,
  type ChatMessage,
} from '../lib/chat-service';
import { addFolioToFolder, loadRegistry } from '../lib/registry-suite';
import { sha256Hex } from '../lib/connect-network';
import { ModuleAccessGate } from '../components/ModuleAccessGate';
import { OminetIcon } from '../components/OminetIcon';
import { Avatar, Confirm, Field, Modal } from '../components/ui';
import {
  IcArrowLeft,
  IcBookmark,
  IcChat,
  IcCheck,
  IcCheckSquare,
  IcClock,
  IcEdit,
  IcEnvelope,
  IcFile,
  IcInfo,
  IcLink,
  IcLock,
  IcPaperclip,
  IcPin,
  IcPlus,
  IcReply,
  IcSeal,
  IcSearch,
  IcSend,
  IcShield,
  IcTrash,
  IcUserRemove,
  IcUsers,
  IcX,
} from '../components/icons';
import { cx, relTime } from '../lib/utils';

type ChatFilter = 'all' | 'internal' | 'direct' | 'connect' | 'restricted';

const FILTER_TABS: { id: ChatFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'internal', label: 'Internal' },
  { id: 'direct', label: 'Direct' },
  { id: 'connect', label: 'Connect' },
  { id: 'restricted', label: 'Restricted' },
];

function kindLabel(kind: ChatChannelKind): string {
  switch (kind) {
    case 'org': return 'Organisation';
    case 'department': return 'Department';
    case 'group': return 'Working group';
    case 'direct': return 'Direct';
    case 'restricted': return 'Restricted';
    case 'connect': return 'Connect';
  }
}

export function ChatView() {
  const { me, org, users, departments, db, route, nav, toast, logEvent, canUser, backend } = useStore();
  const [, setTick] = useState(0);
  const [filter, setFilter] = useState<ChatFilter>(() => {
    if (route.tab === 'connect' || route.tab === 'restricted' || route.tab === 'direct' || route.tab === 'internal') {
      return route.tab;
    }
    return 'all';
  });
  const [query, setQuery] = useState('');
  const [msgQuery, setMsgQuery] = useState('');
  const [showMsgSearch, setShowMsgSearch] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(() => route.id ?? 'ch_general');
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(!!route.id);
  const [infoOpen, setInfoOpen] = useState(false);

  // Composer state
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);
  const [attached, setAttached] = useState<ChatLinkedRecord[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachSearch, setAttachSearch] = useState('');
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);

  // Modals
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [newDmOpen, setNewDmOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [evictTarget, setEvictTarget] = useState<{ userId: string; name: string; mode: 'room' | 'all' } | null>(null);
  const [promoteMsg, setPromoteMsg] = useState<ChatMessage | null>(null);

  const endRef = useRef<HTMLDivElement>(null);

  // Sync on chat or access token events
  useEffect(() => {
    const sync = () => setTick((n) => n + 1);
    window.addEventListener(CHAT_EVENT, sync);
    window.addEventListener(ACCESS_TOKEN_EVENT, sync);
    return () => {
      window.removeEventListener(CHAT_EVENT, sync);
      window.removeEventListener(ACCESS_TOKEN_EVENT, sync);
    };
  }, []);

  // Defensive offboarding reconciliation whenever users list changes
  useEffect(() => {
    if (users.length > 0) syncChatMembershipWithUsers(users);
  }, [users]);

  // Ensure any non-demo / newly created organisation gets starter chat rooms
  useEffect(() => {
    if (org && me) ensureOrgChatRooms(org.id, me);
  }, [org, me]);

  // Honor route changes (e.g. from Connect view or Dashboard)
  useEffect(() => {
    if (route.id) {
      setSelectedId(route.id);
      setMobileShowThread(true);
    }
    if (route.tab === 'connect' || route.tab === 'restricted' || route.tab === 'direct' || route.tab === 'internal') {
      setFilter(route.tab);
    }
  }, [route.id, route.tab]);

  const chat = useMemo(() => loadChatState(), [setTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const isAdmin = !!me && (me.role === 'Organisation Admin' || me.role === 'Super Admin' || canUser('manageUsers'));

  const visibleChannels = useMemo(() => {
    if (!me || !org) return [];
    const q = query.trim().toLowerCase();
    return chat.channels
      .filter((ch) => ch.orgId === org.id && !ch.archived)
      .filter((ch) => {
        if (filter === 'internal') return ch.kind === 'org' || ch.kind === 'department' || ch.kind === 'group';
        if (filter === 'direct') return ch.kind === 'direct';
        if (filter === 'connect') return ch.kind === 'connect';
        if (filter === 'restricted') return ch.kind === 'restricted';
        return true;
      })
      .filter((ch) => {
        // Show restricted channels to everyone so access-token flow is discoverable,
        // hide other staff's private DMs.
        if (ch.kind === 'direct' && !ch.memberIds.includes(me.id)) return false;
        if (ch.kind === 'restricted') return true;
        if (ch.kind === 'connect') return ch.memberIds.includes(me.id) || isAdmin;
        return true;
      })
      .filter((ch) => {
        if (!q) return true;
        const name = getChatDisplayName(ch, me.id, users).toLowerCase();
        return name.includes(q) || ch.description.toLowerCase().includes(q) || (ch.partnerOrgs ?? []).some((p) => p.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        const rank = (k: ChatChannelKind) => (k === 'org' ? 0 : k === 'restricted' ? 1 : k === 'connect' ? 2 : k === 'department' ? 3 : k === 'group' ? 4 : 5);
        return rank(a.kind) - rank(b.kind) || a.name.localeCompare(b.name);
      });
  }, [chat.channels, me, org, filter, query, users, isAdmin]);

  const activeChannel: ChatChannel | null = useMemo(() => {
    const exact = chat.channels.find((c) => c.id === selectedId);
    if (exact && org && exact.orgId === org.id) return exact;
    return visibleChannels[0] ?? null;
  }, [chat.channels, selectedId, org, visibleChannels]);

  const access = useMemo(
    () => (activeChannel ? canAccessChannel(me, activeChannel) : { allowed: false as const }),
    [activeChannel, me, setTick], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const messages = useMemo(() => {
    if (!activeChannel || !access.allowed) return [];
    const q = msgQuery.trim().toLowerCase();
    return chat.messages
      .filter((m) => m.channelId === activeChannel.id)
      .filter((m) => !q || m.body.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q));
  }, [chat.messages, activeChannel, access.allowed, msgQuery]);

  const pinnedMessages = useMemo(
    () => (activeChannel ? chat.messages.filter((m) => m.channelId === activeChannel.id && m.pinned && !m.deletedAt) : []),
    [chat.messages, activeChannel],
  );

  // Mark read on open when allowed
  useEffect(() => {
    if (me && activeChannel && access.allowed && (!window.matchMedia('(max-width: 1023px)').matches || mobileShowThread)) {
      markChannelRead(me.id, activeChannel.id);
    }
  }, [me, activeChannel, access.allowed, mobileShowThread, messages.length]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeChannel?.id, messages.length]);

  const handleSelectChannel = (ch: ChatChannel) => {
    setSelectedId(ch.id);
    setMobileShowThread(true);
    setReplyTo(null);
    setEditingMsg(null);
    setMsgQuery('');
    setShowMsgSearch(false);
    setReactionPickerFor(null);
    if (me && canAccessChannel(me, ch).allowed) {
      markChannelRead(me.id, ch.id);
    }
  };

  const handleSend = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!me || !org || !activeChannel || !access.allowed) return;
    if (editingMsg) {
      editChatMessage(editingMsg.id, me.id, draft);
      setEditingMsg(null);
      setDraft('');
      return;
    }
    if (!draft.trim() && attached.length === 0) return;
    postChatMessage({
      channelId: activeChannel.id,
      user: me,
      orgName: org.name,
      body: draft,
      replyToId: replyTo?.id,
      linkedRecords: attached,
    });
    setDraft('');
    setReplyTo(null);
    setAttached([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleOpenRecord = (rec: ChatLinkedRecord) => {
    switch (rec.kind) {
      case 'document': nav({ name: 'documents', id: rec.id }); break;
      case 'correspondence': nav({ name: 'correspondence', id: rec.id }); break;
      case 'matter': nav({ name: 'matter', id: rec.id }); break;
      case 'task': nav({ name: 'tasks', id: rec.id }); break;
      case 'meeting': nav({ name: 'meeting', id: rec.id }); break;
    }
  };

  // Candidate records for the Attach Office Record picker
  const recordCandidates = useMemo<ChatLinkedRecord[]>(() => {
    if (!org) return [];
    const q = attachSearch.trim().toLowerCase();
    const list: ChatLinkedRecord[] = [];
    db.documents.filter((d) => d.orgId === org.id && !d.archived).slice(0, 12).forEach((d) => {
      list.push({ kind: 'document', id: d.id, ref: d.fileNumber, title: d.title });
    });
    db.correspondence.filter((c) => c.orgId === org.id && !c.archived).slice(0, 10).forEach((c) => {
      list.push({ kind: 'correspondence', id: c.id, ref: c.ref, title: c.subject });
    });
    db.matters.filter((m) => m.orgId === org.id && !m.archived).slice(0, 8).forEach((m) => {
      list.push({ kind: 'matter', id: m.id, ref: m.fileNumber, title: m.title });
    });
    db.tasks.filter((t) => t.orgId === org.id && !t.archived).slice(0, 8).forEach((t) => {
      list.push({ kind: 'task', id: t.id, ref: t.ref, title: t.title });
    });
    db.meetings.filter((m) => m.orgId === org.id && !m.archived).slice(0, 6).forEach((m) => {
      list.push({ kind: 'meeting', id: m.id, ref: m.ref, title: m.title });
    });
    if (!q) return list.slice(0, 20);
    return list.filter((it) => it.title.toLowerCase().includes(q) || (it.ref ?? '').toLowerCase().includes(q) || it.kind.includes(q)).slice(0, 20);
  }, [db, org, attachSearch]);

  const handleConfirmEvict = () => {
    if (!evictTarget || !me || !activeChannel) return;
    if (evictTarget.mode === 'room') {
      removeMemberFromChannel(activeChannel.id, evictTarget.userId, me.name, 'Removed by administrator');
      logEvent('Removed member from chat channel', 'chat', `${evictTarget.name} from ${activeChannel.name}`);
      toast(`${evictTarget.name} removed from ${activeChannel.name}`, 'info');
    } else {
      const res = evictUserFromAllChatSpaces(evictTarget.userId, me.name, 'Removed from all workspace chat & Connect rooms');
      logEvent('Revoked all chat & Connect access', 'chat', `${evictTarget.name} (${res.channelsRemoved} rooms, ${res.tokensRevoked} tokens)`);
      toast(`Removed from ${res.channelsRemoved} room(s) and revoked ${res.tokensRevoked} token(s).`, 'info');
    }
    setEvictTarget(null);
  };

  if (!me || !org) return null;

  const activeName = activeChannel ? getChatDisplayName(activeChannel, me.id, users) : '';
  const channelMembers = activeChannel
    ? activeChannel.memberIds
        .map((id) => users.find((u) => u.id === id))
        .filter((u): u is NonNullable<typeof u> => !!u && u.active)
    : [];
  const totalUnread = getUnreadCount(chat, me);

  return (
    <div className="space-y-4">
      {/* Compact Workspace Header */}
      <div className={cx('flex flex-wrap items-end justify-between gap-3', mobileShowThread && 'hidden lg:flex')}>
        <div>
          <p className="cx-kicker">Internal communications &amp; Connect</p>
          <h1 className="font-editorial font-medium text-[clamp(26px,3vw,36px)] leading-tight text-ink mt-1">
            Office Chat
          </h1>
          <p className="text-[12.5px] text-ink-soft mt-1">
            Group rooms, leadership desks, direct threads, and shared CORTEXA Connect partner channels.
            {totalUnread > 0 && (
              <span className="font-mono text-[11.5px] tabular-nums text-pine-600 ml-2">
                {totalUnread} unread
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setNewDmOpen(true)}>
            <IcChat size={14} /> Direct message
          </button>
          <button type="button" className="btn-primary btn-sm" onClick={() => setNewRoomOpen(true)}>
            <IcPlus size={14} /> New room
          </button>
        </div>
      </div>

      {backend && (
        <div role="status" className="rounded-[12px] border border-brass-300/60 bg-brass-50/70 px-3.5 py-2 text-[12px] text-ink-soft flex flex-wrap items-center gap-2">
          <span className="font-semibold text-brass-700">Local preview</span>
          <span>Messages are saved in this browser while server-backed messaging tables are being provisioned.</span>
        </div>
      )}

      {/* Main Split-Pane Shell */}
      <div className={cx('card overflow-hidden grid grid-cols-1 lg:grid-cols-[292px_minmax(0,1fr)] lg:h-[calc(100dvh-235px)] lg:max-h-[820px]', mobileShowThread ? 'h-[calc(100dvh-152px)]' : 'min-h-[calc(100dvh-220px)]')}>
        {/* ── Left Pane: Channel List ── */}
        <aside
          aria-label="Chat channels"
          className={cx(
            'border-r border-line-soft flex flex-col min-h-0 bg-card',
            mobileShowThread ? 'hidden lg:flex' : 'flex',
          )}
        >
          <div className="p-3 border-b border-line-soft space-y-2.5">
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none">
                <IcSearch size={14} />
              </span>
              <input
                type="search"
                className="input !h-9 !pl-8 !text-[12.5px]"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search rooms or partners…"
                aria-label="Search channels"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {FILTER_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className={cx(
                    'px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors border',
                    filter === t.id
                      ? 'bg-surface-elevated border-pine-600/50 text-ink'
                      : 'border-transparent text-ink-faint hover:text-ink hover:bg-surface-elevated/50',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-line-soft">
            {visibleChannels.length === 0 && (
              <div className="px-4 py-10 text-center text-[12.5px] text-ink-faint">
                No conversations match this filter.
              </div>
            )}
            {visibleChannels.map((ch) => {
              const selected = activeChannel?.id === ch.id;
              const unread = getUnreadCount(chat, me, ch.id);
              const acc = canAccessChannel(me, ch);
              const title = getChatDisplayName(ch, me.id, users);
              const lastMsg = [...chat.messages].reverse().find((m) => m.channelId === ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => handleSelectChannel(ch)}
                  aria-current={selected ? 'true' : undefined}
                  className={cx(
                    'w-full px-3.5 py-3 text-left flex items-start gap-2.5 transition-colors cursor-pointer min-h-[58px]',
                    selected ? 'bg-surface-elevated' : 'hover:bg-surface-elevated/50',
                  )}
                >
                  <span
                    className={cx(
                      'w-8 h-8 rounded-[10px] border grid place-items-center shrink-0 mt-0.5',
                      selected ? 'border-pine-600/50 text-pine-600 bg-card' : 'border-line-soft text-ink-soft bg-surface-elevated/60',
                    )}
                  >
                    {ch.kind === 'restricted' ? (
                      <IcLock size={14} variant={acc.allowed ? 'outline' : 'branded'} />
                    ) : ch.kind === 'connect' ? (
                      <IcLink size={14} variant={selected ? 'branded' : 'outline'} />
                    ) : ch.kind === 'direct' ? (
                      <IcChat size={14} />
                    ) : (
                      <IcUsers size={14} />
                    )}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={cx('text-[13px] truncate flex-1', unread > 0 ? 'font-semibold text-ink' : 'font-medium text-ink')}>
                        {title}
                      </span>
                      {unread > 0 && acc.allowed && (
                        <span className="font-mono text-[10.5px] font-semibold tabular-nums text-pine-600 shrink-0">
                          {unread}
                        </span>
                      )}
                    </span>
                    <span className="block text-[11px] text-ink-faint truncate mt-0.5">
                      {!acc.allowed && ch.kind === 'restricted'
                        ? `Restricted · ${ch.requiredModule ? ACCESS_MODULES[ch.requiredModule].shortLabel : 'Token required'}`
                        : ch.kind === 'connect' && ch.partnerOrgs?.length
                          ? `Connect · ${ch.partnerOrgs[0]}`
                          : lastMsg
                            ? `${lastMsg.system ? '' : `${lastMsg.senderDeparted ? 'Former staff' : lastMsg.senderName.split(' ')[0]}: `}${lastMsg.body}`
                            : kindLabel(ch.kind)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* ── Center Pane: Conversation Stream ── */}
        <section
          aria-label={activeChannel ? activeName : 'Conversation'}
          className={cx(
            'flex flex-col min-h-0 min-w-0 bg-paper/40',
            !mobileShowThread ? 'hidden lg:flex' : 'flex',
          )}
        >
          {!activeChannel ? (
            <div className="flex-1 grid place-items-center p-8 text-center">
              <div>
                <IcChat size={28} className="text-ink-faint mx-auto mb-2" />
                <p className="text-[14px] font-medium text-ink">Select a channel to begin</p>
                <p className="text-[12px] text-ink-faint mt-1">Internal rooms and CORTEXA Connect spaces appear on the left.</p>
              </div>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <header className="px-3.5 sm:px-5 py-3 border-b border-line-soft bg-card flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="lg:hidden min-w-[38px] min-h-[38px] rounded-[10px] border border-line bg-surface-elevated grid place-items-center text-ink-soft cursor-pointer shrink-0"
                  aria-label="Back to channels"
                >
                  <IcArrowLeft size={16} />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="font-display font-semibold text-[14.5px] text-ink truncate">
                      {activeName}
                    </h2>
                    {activeChannel.kind === 'restricted' && (
                      <IcLock size={13} className="text-brass-600 shrink-0" title="Restricted channel" />
                    )}
                    {activeChannel.kind === 'connect' && (
                      <IcLink size={13} className="text-pine-600 shrink-0" title="CORTEXA Connect shared room" />
                    )}
                  </div>
                  <p className="text-[11px] text-ink-faint truncate">
                    {kindLabel(activeChannel.kind)}
                    {activeChannel.connectRef ? ` · ${activeChannel.connectRef}` : ''}
                    {activeChannel.partnerOrgs?.length ? ` · ${activeChannel.partnerOrgs.join(', ')}` : ''}
                    {` · ${channelMembers.length + (activeChannel.externalParticipants?.length ?? 0)} participants`}
                    {access.via === 'token' && access.tokenExpiresAt ? ` · Token (${formatRemaining(access.tokenExpiresAt)})` : ''}
                  </p>
                </div>

                {access.allowed && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowMsgSearch((v) => !v)}
                      className={cx(
                        'w-9 h-9 rounded-[10px] border grid place-items-center cursor-pointer transition-colors',
                        showMsgSearch ? 'border-pine-600/50 bg-surface-elevated text-ink' : 'border-transparent text-ink-soft hover:bg-surface-elevated',
                      )}
                      aria-label="Search messages in this room"
                    >
                      <IcSearch size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setInfoOpen((v) => !v)}
                      className={cx(
                        'w-9 h-9 rounded-[10px] border grid place-items-center cursor-pointer transition-colors',
                        infoOpen ? 'border-pine-600/50 bg-surface-elevated text-ink' : 'border-transparent text-ink-soft hover:bg-surface-elevated',
                      )}
                      aria-label="Room details and members"
                    >
                      <IcInfo size={16} />
                    </button>
                  </div>
                )}
              </header>

              {/* In-room search bar */}
              {showMsgSearch && access.allowed && (
                <div className="px-4 py-2 border-b border-line-soft bg-surface-elevated/50 flex items-center gap-2">
                  <input
                    type="search"
                    autoFocus
                    className="input !h-8 !text-[12px] flex-1"
                    value={msgQuery}
                    onChange={(e) => setMsgQuery(e.target.value)}
                    placeholder="Filter messages in this conversation…"
                  />
                  {msgQuery && (
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setMsgQuery('')}>
                      Clear
                    </button>
                  )}
                </div>
              )}

              {/* Gate restricted channels via ModuleAccessGate */}
              {!access.allowed ? (
                <div className="flex-1 overflow-y-auto">
                  {activeChannel.requiredModule ? (
                    <ModuleAccessGate
                      module={activeChannel.requiredModule}
                      compact
                      onBack={() => setMobileShowThread(false)}
                    >
                      <div />
                    </ModuleAccessGate>
                  ) : (
                    <div className="p-8 max-w-md mx-auto text-center">
                      <IcLock size={26} className="text-brass-600 mx-auto mb-3" />
                      <h3 className="font-display font-semibold text-[16px] text-ink">Access unavailable</h3>
                      <p className="text-[13px] text-ink-soft mt-1.5">{access.reason ?? 'You are not a member of this channel.'}</p>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Pinned strip */}
                  {pinnedMessages.length > 0 && !msgQuery && (
                    <div className="px-4 sm:px-5 py-2 border-b border-line-soft bg-surface-elevated/40 flex items-center gap-2 text-[11.5px] text-ink-soft">
                      <IcPin size={12} className="text-brass-600 shrink-0" />
                      <span className="font-medium text-ink shrink-0">Pinned:</span>
                      <span className="truncate flex-1">{pinnedMessages[pinnedMessages.length - 1].body}</span>
                    </div>
                  )}

                  {/* Message Stream */}
                  <div className="flex-1 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-3.5">
                    {activeChannel.kind === 'connect' && (
                      <div className="rounded-[12px] border border-line bg-card px-3.5 py-2.5 text-[11.5px] text-ink-soft flex items-start gap-2.5">
                        <IcShield size={14} className="text-pine-600 mt-0.5 shrink-0" />
                        <span>
                          <strong className="text-ink font-medium">CORTEXA Connect workspace.</strong> External participants see only messages and records shared inside this room, never your internal register.
                        </span>
                      </div>
                    )}

                    {messages.length === 0 && (
                      <div className="py-12 text-center text-[12.5px] text-ink-faint">
                        {msgQuery ? 'No messages match your search.' : 'No messages yet. Start the conversation below.'}
                      </div>
                    )}

                    {messages.map((m) => {
                      if (m.system) {
                        return (
                          <div key={m.id} className="text-center py-1">
                            <span className="text-[11px] text-ink-faint">
                              {m.body} · {relTime(m.createdAt)}
                            </span>
                          </div>
                        );
                      }

                      const mine = m.senderId === me.id && !m.senderDeparted;
                      const senderUser = !m.senderDeparted && !m.isExternal ? users.find((u) => u.id === m.senderId) : undefined;
                      const displayAuthor = m.senderDeparted ? 'Former staff' : m.senderName;
                      const parent = m.replyToId ? chat.messages.find((x) => x.id === m.replyToId) : undefined;
                      const reactionEntries = Object.entries(m.reactions).filter(([, list]) => list.length > 0);

                      return (
                        <article
                          key={m.id}
                          className={cx('group flex items-start gap-2.5', mine && 'flex-row-reverse')}
                        >
                          <div className="shrink-0 mt-0.5">
                            {m.senderDeparted ? (
                              <span className="w-8 h-8 rounded-full border border-line bg-surface-elevated text-ink-faint grid place-items-center text-[11px] font-medium">
                                FS
                              </span>
                            ) : (
                              <Avatar
                                name={displayAuthor}
                                color={m.isExternal ? '#3E5C76' : (senderUser?.color ?? '#146355')}
                                size={32}
                                photo={senderUser?.photo}
                              />
                            )}
                          </div>

                          <div className={cx('min-w-0 max-w-[82%] sm:max-w-[74%] flex flex-col', mine && 'items-end')}>
                            <div className={cx('flex items-baseline gap-1.5 text-[11px] mb-1 px-0.5 flex-wrap', mine && 'justify-end')}>
                              <span className="font-semibold text-ink">{displayAuthor}</span>
                              {m.isExternal && m.senderOrg && (
                                <span className="text-steel-600 font-medium">{m.senderOrg}</span>
                              )}
                              {!m.isExternal && m.senderRole && (
                                <span className="text-ink-faint hidden sm:inline">· {m.senderRole}</span>
                              )}
                              <span className="text-ink-faint font-mono text-[10px] tabular-nums">{relTime(m.createdAt)}</span>
                              {m.editedAt && <span className="text-ink-faint text-[10px]">· edited</span>}
                              {m.pinned && <IcPin size={10} className="text-brass-600" />}
                            </div>

                            <div
                              className={cx(
                                'rounded-[14px] px-3.5 py-2.5 text-[13px] leading-relaxed border break-words',
                                mine
                                  ? 'bg-surface-elevated border-pine-600/30 text-ink'
                                  : m.isExternal
                                    ? 'bg-card border-steel-500/35 text-ink'
                                    : 'bg-card border-line text-ink',
                                m.deletedAt && 'opacity-55 italic',
                              )}
                            >
                              {parent && !m.deletedAt && (
                                <div className="mb-2 pb-1.5 border-b border-line-soft text-[11px] text-ink-faint truncate max-w-[340px]">
                                  Replying to <strong className="text-ink-soft">{parent.senderDeparted ? 'Former staff' : parent.senderName}:</strong> {parent.body}
                                </div>
                              )}
                              <p className="whitespace-pre-wrap">{m.body}</p>

                              {m.linkedRecords && m.linkedRecords.length > 0 && (
                                <div className="mt-2.5 space-y-1.5">
                                  {m.linkedRecords.map((rec) => (
                                    <button
                                      key={`${rec.kind}-${rec.id}`}
                                      type="button"
                                      onClick={() => handleOpenRecord(rec)}
                                      className="w-full text-left flex items-center gap-2 rounded-[10px] border border-line bg-paper/70 hover:border-pine-600/50 px-2.5 py-2 text-[11.5px] transition-colors cursor-pointer"
                                    >
                                      <RecordKindIcon kind={rec.kind} />
                                      <span className="min-w-0 flex-1">
                                        <span className="block font-medium text-ink truncate">{rec.title}</span>
                                        <span className="block text-[10px] font-mono text-ink-faint truncate">
                                          {rec.kind.toUpperCase()}{rec.ref ? ` · ${rec.ref}` : ''}
                                        </span>
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Active Reactions */}
                            {reactionEntries.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5 px-0.5">
                                {reactionEntries.map(([rKey, ids]) => {
                                  const reacted = ids.includes(me.id);
                                  const rMeta = CHAT_REACTIONS.find((x) => x.key === rKey);
                                  return (
                                    <button
                                      key={rKey}
                                      type="button"
                                      onClick={() => toggleMessageReaction(m.id, me.id, rKey)}
                                      title={rMeta?.label ?? rKey}
                                      className={cx(
                                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] border text-[11px] font-mono tabular-nums cursor-pointer transition-colors',
                                        reacted
                                          ? 'border-pine-600/50 bg-surface-elevated text-pine-600'
                                          : 'border-line bg-card text-ink-soft hover:text-ink',
                                      )}
                                    >
                                      <OminetIcon name={rKey as never} size={12} variant={reacted ? 'branded' : 'outline'} />
                                      <span>{ids.length}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {/* Quiet action toolbar on hover/focus */}
                            {!m.deletedAt && (
                              <div className={cx('flex items-center gap-0.5 mt-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity', reactionPickerFor === m.id && 'opacity-100')}>
                                <button
                                  type="button"
                                  className="w-7 h-7 rounded-[7px] hover:bg-surface-elevated text-ink-faint hover:text-ink grid place-items-center cursor-pointer"
                                  title="React"
                                  aria-label="React to message"
                                  onClick={() => setReactionPickerFor((cur) => (cur === m.id ? null : m.id))}
                                >
                                  <OminetIcon name="like" size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="w-7 h-7 rounded-[7px] hover:bg-surface-elevated text-ink-faint hover:text-ink grid place-items-center cursor-pointer"
                                  title="Reply"
                                  aria-label="Reply to message"
                                  onClick={() => { setReplyTo(m); setEditingMsg(null); }}
                                >
                                  <IcReply size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="w-7 h-7 rounded-[7px] hover:bg-surface-elevated text-ink-faint hover:text-ink grid place-items-center cursor-pointer"
                                  title={m.pinned ? 'Unpin message' : 'Pin message'}
                                  aria-label={m.pinned ? 'Unpin message' : 'Pin message'}
                                  onClick={() => togglePinMessage(activeChannel.id, m.id)}
                                >
                                  <IcPin size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="w-7 h-7 rounded-[7px] hover:bg-surface-elevated text-ink-faint hover:text-pine-600 grid place-items-center cursor-pointer"
                                  title="Promote to File Jacket"
                                  aria-label="Promote message to File Jacket"
                                  onClick={() => setPromoteMsg(m)}
                                >
                                  <IcSeal size={13} />
                                </button>
                                {mine && (
                                  <button
                                    type="button"
                                    className="w-7 h-7 rounded-[7px] hover:bg-surface-elevated text-ink-faint hover:text-ink grid place-items-center cursor-pointer"
                                    title="Edit"
                                    aria-label="Edit message"
                                    onClick={() => { setEditingMsg({ id: m.id, text: m.body }); setDraft(m.body); setReplyTo(null); }}
                                  >
                                    <IcEdit size={13} />
                                  </button>
                                )}
                                {(mine || isAdmin) && (
                                  <button
                                    type="button"
                                    className="w-7 h-7 rounded-[7px] hover:bg-surface-elevated text-ink-faint hover:text-clay-600 grid place-items-center cursor-pointer"
                                    title="Delete"
                                    aria-label="Delete message"
                                    onClick={() => deleteChatMessage(m.id, me)}
                                  >
                                    <IcTrash size={13} />
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Inline Ominet Reaction Picker */}
                            {reactionPickerFor === m.id && (
                              <div className="mt-1 p-1 rounded-[10px] border border-line bg-card shadow-lg flex items-center gap-0.5 z-10">
                                {CHAT_REACTIONS.map((r) => (
                                  <button
                                    key={r.key}
                                    type="button"
                                    title={r.label}
                                    onClick={() => { toggleMessageReaction(m.id, me.id, r.key); setReactionPickerFor(null); }}
                                    className="w-8 h-8 rounded-[7px] hover:bg-surface-elevated grid place-items-center cursor-pointer"
                                  >
                                    <OminetIcon name={r.key} size={15} variant="branded" />
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}
                    <div ref={endRef} />
                  </div>

                  {/* Composer */}
                  <form onSubmit={handleSend} className="px-3.5 sm:px-5 py-3 border-t border-line-soft bg-card space-y-2 shrink-0">
                    {(replyTo || editingMsg) && (
                      <div className="flex items-center gap-2 text-[11.5px] text-ink-soft bg-surface-elevated/60 rounded-[8px] px-2.5 py-1.5">
                        <span className="font-medium text-ink shrink-0">
                          {editingMsg ? 'Editing message' : `Replying to ${replyTo?.senderDeparted ? 'Former staff' : replyTo?.senderName}`}
                        </span>
                        {replyTo && <span className="truncate flex-1 text-ink-faint">{replyTo.body}</span>}
                        <button
                          type="button"
                          className="ml-auto text-ink-faint hover:text-ink cursor-pointer"
                          onClick={() => { setReplyTo(null); setEditingMsg(null); setDraft(''); }}
                          aria-label="Cancel reply or edit"
                        >
                          <IcX size={13} />
                        </button>
                      </div>
                    )}

                    {attached.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {attached.map((rec) => (
                          <span
                            key={`${rec.kind}-${rec.id}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border border-line bg-surface-elevated text-[11.5px] text-ink"
                          >
                            <RecordKindIcon kind={rec.kind} />
                            <span className="truncate max-w-[160px]">{rec.title}</span>
                            <button
                              type="button"
                              className="text-ink-faint hover:text-ink cursor-pointer"
                              onClick={() => setAttached((prev) => prev.filter((x) => !(x.kind === rec.kind && x.id === rec.id)))}
                              aria-label="Remove attachment"
                            >
                              <IcX size={11} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAttachOpen(true)}
                        className="min-w-[40px] min-h-[40px] rounded-[11px] border border-line bg-surface-elevated text-ink-soft hover:text-ink grid place-items-center cursor-pointer shrink-0"
                        title="Link an office record"
                        aria-label="Link an office record"
                      >
                        <IcPaperclip size={16} />
                      </button>

                      <textarea
                        rows={1}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder={
                          activeChannel.kind === 'connect'
                            ? `Message shared Connect room (${activeChannel.partnerOrgs?.[0] ?? 'partners'})…`
                            : `Message ${activeName}…`
                        }
                        aria-label={editingMsg ? 'Edit message' : `Message ${activeName}`}
                        className="input !min-h-[40px] !max-h-[120px] !py-2.5 flex-1 resize-none"
                      />

                      <button
                        type="submit"
                        disabled={!draft.trim() && attached.length === 0}
                        className="btn-primary !h-[40px] !px-3.5 shrink-0"
                        aria-label={editingMsg ? 'Save message' : 'Send message'}
                      >
                        <IcSend size={15} />
                        <span className="hidden sm:inline">{editingMsg ? 'Save' : 'Send'}</span>
                      </button>
                    </div>
                  </form>
                </>
              )}
            </>
          )}
        </section>
      </div>

      {/* Promote Message to Official File Jacket Annex */}
      {promoteMsg && activeChannel && (
        <PromoteMessageModal
          msg={promoteMsg}
          channel={activeChannel}
          actorName={me.name}
          orgName={org.name}
          onClose={() => setPromoteMsg(null)}
          onPromoted={(folderCode, folioNo, hash) => {
            postChatMessage({
              channelId: activeChannel.id,
              user: me,
              orgName: org.name,
              body: `Promoted to File Jacket ${folderCode} · Folio #${String(folioNo).padStart(2, '0')} (SHA-256: ${hash.slice(0, 12)}…)`,
            });
            logEvent('Promoted chat message to File Jacket', 'registry', `${folderCode} #${folioNo}`);
            toast(`Frozen into File Jacket ${folderCode} (Folio #${String(folioNo).padStart(2, '0')}).`, 'success');
            setPromoteMsg(null);
          }}
        />
      )}

      {/* Room Details / Members / Offboarding Drawer Modal */}
      {activeChannel && (
        <Modal
          open={infoOpen}
          onClose={() => setInfoOpen(false)}
          title={activeName}
          subtitle={`${kindLabel(activeChannel.kind)}${activeChannel.connectRef ? ` · ${activeChannel.connectRef}` : ''}`}
          w="max-w-lg"
          footer={<button type="button" className="btn-primary" onClick={() => setInfoOpen(false)}>Done</button>}
        >
          <div className="space-y-5">
            <p className="text-[13px] text-ink-soft leading-relaxed">{activeChannel.description}</p>

            {activeChannel.requiredModule && (
              <div className="text-[12px] text-ink-soft flex items-center gap-2 pt-3 border-t border-line-soft">
                <IcLock size={14} className="text-brass-600 shrink-0" />
                <span>
                  Protected by <strong className="text-ink">{ACCESS_MODULES[activeChannel.requiredModule].label}</strong> access policy or valid scoped Access Token.
                </span>
              </div>
            )}

            {/* Internal Members */}
            <section className="pt-3 border-t border-line-soft">
              <div className="flex items-center justify-between mb-2.5">
                <h3 className="text-[12.5px] font-semibold text-ink">
                  Internal staff ({channelMembers.length})
                </h3>
                {isAdmin && activeChannel.kind !== 'direct' && (
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setAddMemberOpen(true)}>
                    <IcPlus size={13} /> Add staff
                  </button>
                )}
              </div>
              <div className="divide-y divide-line-soft max-h-[220px] overflow-y-auto">
                {channelMembers.map((u) => (
                  <div key={u.id} className="py-2 flex items-center gap-2.5">
                    <Avatar name={u.name} color={u.color} size={28} photo={u.photo} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-medium text-ink truncate">
                        {u.name}{u.id === me.id ? ' (you)' : ''}
                      </p>
                      <p className="text-[11px] text-ink-faint truncate">{u.title}</p>
                    </div>
                    {isAdmin && u.id !== me.id && (
                      <div className="flex items-center gap-1 shrink-0">
                        {activeChannel.kind !== 'direct' && (
                          <button
                            type="button"
                            className="btn-ghost btn-sm !text-[11px]"
                            onClick={() => setEvictTarget({ userId: u.id, name: u.name, mode: 'room' })}
                          >
                            Remove
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-ghost btn-sm !text-clay-600"
                          title="Remove from all channels & revoke access tokens"
                          onClick={() => setEvictTarget({ userId: u.id, name: u.name, mode: 'all' })}
                        >
                          <IcUserRemove size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* External Connect Participants */}
            {activeChannel.externalParticipants && activeChannel.externalParticipants.length > 0 && (
              <section className="pt-3 border-t border-line-soft">
                <h3 className="text-[12.5px] font-semibold text-ink mb-2">
                  External Connect partners ({activeChannel.externalParticipants.length})
                </h3>
                <div className="divide-y divide-line-soft">
                  {activeChannel.externalParticipants.map((p) => (
                    <div key={p.id} className="py-2 flex items-center gap-2.5">
                      <Avatar name={p.name} color="#3E5C76" size={28} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-medium text-ink truncate">{p.name}</p>
                        <p className="text-[11px] text-ink-faint truncate">{p.orgName} · {p.roleLabel}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Removed members log */}
            {activeChannel.removedMembers.length > 0 && (
              <section className="pt-3 border-t border-line-soft">
                <h3 className="text-[12.5px] font-semibold text-ink mb-2">
                  Revoked access history ({activeChannel.removedMembers.length})
                </h3>
                <ul className="space-y-1.5 text-[11.5px] text-ink-faint">
                  {activeChannel.removedMembers.map((r, i) => (
                    <li key={`${r.userId}-${i}`} className="flex items-center justify-between gap-2">
                      <span className="truncate">Former member · {r.reason}</span>
                      <span className="font-mono text-[10.5px] shrink-0">{relTime(r.removedAt)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </Modal>
      )}

      {/* Attach Office Record Modal */}
      <Modal
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        title="Link an office record"
        subtitle="Attach a reference card pointing straight into the institutional register."
        w="max-w-md"
        footer={<button type="button" className="btn-ghost" onClick={() => setAttachOpen(false)}>Close</button>}
      >
        <div className="space-y-3">
          <input
            type="search"
            autoFocus
            className="input"
            value={attachSearch}
            onChange={(e) => setAttachSearch(e.target.value)}
            placeholder="Search documents, letters, matters, tasks…"
          />
          <div className="divide-y divide-line-soft max-h-[300px] overflow-y-auto">
            {recordCandidates.map((rec) => {
              const selected = attached.some((x) => x.kind === rec.kind && x.id === rec.id);
              return (
                <button
                  key={`${rec.kind}-${rec.id}`}
                  type="button"
                  onClick={() => {
                    if (!selected) setAttached((prev) => [...prev, rec]);
                    setAttachOpen(false);
                    setAttachSearch('');
                  }}
                  className="w-full py-2.5 px-2 flex items-center gap-2.5 text-left hover:bg-surface-elevated rounded-[8px] cursor-pointer"
                >
                  <RecordKindIcon kind={rec.kind} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium text-ink truncate">{rec.title}</span>
                    <span className="block text-[10.5px] font-mono text-ink-faint truncate">
                      {rec.kind.toUpperCase()}{rec.ref ? ` · ${rec.ref}` : ''}
                    </span>
                  </span>
                  {selected && <IcCheck size={14} className="text-pine-600 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </Modal>

      {/* New Room Modal */}
      <NewRoomModal
        open={newRoomOpen}
        onClose={() => setNewRoomOpen(false)}
        onCreated={(ch) => {
          setSelectedId(ch.id);
          setMobileShowThread(true);
          setNewRoomOpen(false);
          toast(`Opened ${ch.name}`, 'success');
        }}
        users={users}
        departments={departments}
        me={me}
        orgId={org.id}
      />

      {/* New Direct Message Modal */}
      <Modal
        open={newDmOpen}
        onClose={() => setNewDmOpen(false)}
        title="Start a direct message"
        subtitle="Only active staff members can be messaged."
        w="max-w-md"
        footer={<button type="button" className="btn-ghost" onClick={() => setNewDmOpen(false)}>Cancel</button>}
      >
        <div className="divide-y divide-line-soft max-h-[340px] overflow-y-auto">
          {users
            .filter((u) => u.active && u.id !== me.id)
            .map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  const dm = getOrCreateDirectChannel(org.id, me, u);
                  setSelectedId(dm.id);
                  setFilter('all');
                  setMobileShowThread(true);
                  setNewDmOpen(false);
                }}
                className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-surface-elevated rounded-[8px] cursor-pointer"
              >
                <Avatar name={u.name} color={u.color} size={32} photo={u.photo} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-ink truncate">{u.name}</p>
                  <p className="text-[11px] text-ink-faint truncate">{u.title} · {u.role}</p>
                </div>
              </button>
            ))}
        </div>
      </Modal>

      {/* Add Member to Active Channel */}
      {activeChannel && (
        <Modal
          open={addMemberOpen}
          onClose={() => setAddMemberOpen(false)}
          title={`Add staff to ${activeName}`}
          w="max-w-md"
          footer={<button type="button" className="btn-ghost" onClick={() => setAddMemberOpen(false)}>Done</button>}
        >
          <div className="divide-y divide-line-soft max-h-[320px] overflow-y-auto">
            {users
              .filter((u) => u.active && !activeChannel.memberIds.includes(u.id))
              .map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    addMemberToChannel(activeChannel.id, u.id, me.name, u.name);
                    toast(`Added ${u.name}`, 'success');
                  }}
                  className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-surface-elevated rounded-[8px] cursor-pointer"
                >
                  <Avatar name={u.name} color={u.color} size={28} photo={u.photo} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-medium text-ink truncate">{u.name}</p>
                    <p className="text-[11px] text-ink-faint truncate">{u.title}</p>
                  </div>
                  <IcPlus size={14} className="text-pine-600 shrink-0" />
                </button>
              ))}
          </div>
        </Modal>
      )}

      {/* Confirm Removal / Ecosystem Eviction */}
      <Confirm
        open={!!evictTarget}
        onClose={() => setEvictTarget(null)}
        title={
          evictTarget?.mode === 'all'
            ? `Remove ${evictTarget.name} from all chat & Connect rooms?`
            : `Remove ${evictTarget?.name} from this room?`
        }
        body={
          evictTarget?.mode === 'all'
            ? 'They will be removed immediately from every internal group, direct thread, restricted room, and CORTEXA Connect workspace, and any active Access Tokens they hold will be revoked.'
            : 'They will lose access to this room immediately. Past decisions and records remain intact.'
        }
        confirmLabel={evictTarget?.mode === 'all' ? 'Remove & revoke' : 'Remove'}
        onConfirm={handleConfirmEvict}
      />
    </div>
  );
}

function RecordKindIcon({ kind }: { kind: ChatLinkedRecord['kind'] }) {
  const cls = 'text-pine-600 shrink-0';
  switch (kind) {
    case 'document': return <IcFile size={14} className={cls} />;
    case 'correspondence': return <IcEnvelope size={14} className={cls} />;
    case 'matter': return <IcSeal size={14} className={cls} />;
    case 'task': return <IcCheckSquare size={14} className={cls} />;
    case 'meeting': return <IcClock size={14} className={cls} />;
  }
}

function NewRoomModal({
  open,
  onClose,
  onCreated,
  users,
  departments,
  me,
  orgId,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (ch: ChatChannel) => void;
  users: ReturnType<typeof useStore>['users'];
  departments: ReturnType<typeof useStore>['departments'];
  me: NonNullable<ReturnType<typeof useStore>['me']>;
  orgId: string;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<ChatChannelKind>('group');
  const [departmentId, setDepartmentId] = useState('');
  const [requiredModule, setRequiredModule] = useState<AccessModuleKey>('chat-restricted');
  const [partnerOrg, setPartnerOrg] = useState('');
  const [partnerContact, setPartnerContact] = useState('');
  const [picked, setPicked] = useState<string[]>([]);

  const toggleMember = (id: string) => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = () => {
    if (!name.trim()) return;
    const ch = createChatChannel({
      orgId,
      name,
      description,
      kind,
      departmentId: departmentId || undefined,
      requiredModule: kind === 'restricted' ? requiredModule : undefined,
      partnerOrg: kind === 'connect' ? partnerOrg : undefined,
      partnerContact: kind === 'connect' ? partnerContact : undefined,
      memberIds: kind === 'org' ? users.filter((u) => u.active).map((u) => u.id) : picked,
      createdBy: me,
    });
    setName('');
    setDescription('');
    setPartnerOrg('');
    setPartnerContact('');
    setPicked([]);
    onCreated(ch);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a chat room"
      subtitle="Internal groups, restricted token-gated desks, or cross-organisation Connect rooms."
      w="max-w-lg"
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!name.trim() || (kind === 'connect' && !partnerOrg.trim())}
            onClick={handleSubmit}
          >
            Open room
          </button>
        </>
      }
    >
      <div className="space-y-3.5">
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Room name" req>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Budget Committee" />
          </Field>
          <Field label="Room type">
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as ChatChannelKind)}>
              <option value="group">Working group</option>
              <option value="department">Department room</option>
              <option value="org">Organisation-wide</option>
              <option value="restricted">Restricted (token-gated)</option>
              <option value="connect">CORTEXA Connect (partner org)</option>
            </select>
          </Field>
        </div>

        <Field label="Purpose">
          <textarea className="textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What belongs in this room?" />
        </Field>

        {kind === 'department' && (
          <Field label="Department">
            <select className="input" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">Select department…</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
        )}

        {kind === 'restricted' && (
          <Field label="Required clearance scope">
            <select className="input" value={requiredModule} onChange={(e) => setRequiredModule(e.target.value as AccessModuleKey)}>
              <option value="chat-restricted">Restricted Chat / Leadership</option>
              <option value="finance">Finance &amp; Accounts</option>
              <option value="desk-executive">Executive Desk</option>
              <option value="assets">Assets &amp; Custody</option>
              <option value="admin">Administration</option>
            </select>
          </Field>
        )}

        {kind === 'connect' && (
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Partner organisation" req>
              <input className="input" value={partnerOrg} onChange={(e) => setPartnerOrg(e.target.value)} placeholder="e.g. Ministry of Finance" />
            </Field>
            <Field label="External contact name">
              <input className="input" value={partnerContact} onChange={(e) => setPartnerContact(e.target.value)} placeholder="e.g. Dr. Musa Bello" />
            </Field>
          </div>
        )}

        {kind !== 'org' && (
          <fieldset>
            <legend className="label">Invite internal staff</legend>
            <div className="max-h-[150px] overflow-y-auto border border-line rounded-[10px] divide-y divide-line-soft mt-1">
              {users
                .filter((u) => u.active && u.id !== me.id)
                .map((u) => (
                  <label key={u.id} className="flex items-center gap-2.5 px-3 py-2 text-[12.5px] cursor-pointer hover:bg-surface-elevated/60">
                    <input type="checkbox" checked={picked.includes(u.id)} onChange={() => toggleMember(u.id)} />
                    <span className="truncate flex-1 text-ink">{u.name}</span>
                    <span className="text-[11px] text-ink-faint truncate">{u.title}</span>
                  </label>
                ))}
            </div>
          </fieldset>
        )}
      </div>
    </Modal>
  );
}

function PromoteMessageModal({
  msg,
  channel,
  actorName,
  orgName,
  onClose,
  onPromoted,
}: {
  msg: ChatMessage;
  channel: ChatChannel;
  actorName: string;
  orgName: string;
  onClose: () => void;
  onPromoted: (folderCode: string, folioNo: number, hash: string) => void;
}) {
  const folders = useMemo(() => loadRegistry().folders, []);
  const [folderId, setFolderId] = useState(folders[0]?.id ?? '');
  const [title, setTitle] = useState(`Chat confirmation — ${channel.name}`);
  const [busy, setBusy] = useState(false);

  const promote = async () => {
    if (!folderId || !title.trim()) return;
    setBusy(true);
    try {
      const folder = folders.find((f) => f.id === folderId);
      if (!folder) return;
      const hash = await sha256Hex(`${orgName}|${channel.id}|${msg.id}|${msg.senderName}|${msg.createdAt}|${msg.body}`);
      const folio = addFolioToFolder(folderId, {
        direction: 'ATTACHMENT',
        title: `${title.trim()} [SHA-256: ${hash.slice(0, 10)}]`,
        ref: `CHAT-${msg.id.slice(-6).toUpperCase()}`,
        filedByName: actorName,
      });
      if (folio) onPromoted(folder.fileCode, folio.folioNo, hash);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Promote to File Jacket"
      subtitle="Freezes this chat confirmation into an auditable registry folio with a SHA-256 integrity hash"
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={busy || !folderId || !title.trim()} onClick={() => void promote()}>
            <IcSeal size={14} /> {busy ? 'Freezing…' : 'Freeze & stamp folio'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-[12px] border border-line bg-surface-elevated/60 p-3 text-[12.5px]">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-pine-700 mb-1">
            {msg.senderDeparted ? 'Former staff' : msg.senderName} · {channel.name}
          </p>
          <p className="text-ink leading-relaxed whitespace-pre-wrap">{msg.body}</p>
        </div>
        <Field label="Folio annex title" req>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Destination Registry Folder" req>
          {folders.length === 0 ? (
            <p className="text-[12px] text-clay-700">Create a Registry Folder in Documents → Folders &amp; jackets first.</p>
          ) : (
            <select className="input" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>{f.fileCode} · {f.title} ({f.volume})</option>
              ))}
            </select>
          )}
        </Field>
      </div>
    </Modal>
  );
}

void [IcBookmark];
