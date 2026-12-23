import React, { useEffect, useState } from 'react';
import {
  Lifebuoy,
  PaperPlaneTilt,
  UploadSimple,
  ChatCenteredText,
  Clock,
  CheckCircle,
  ArrowLeft,
} from '@phosphor-icons/react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { emitAdminEvent, formatActivityDateTime } from '../../lib/profileActivity';
import {
  PROOF_ACCEPT_ATTR,
  uploadProofFileWithFallback,
  validateProofFile,
} from '../../lib/storageFallback';
import { SUPPORT_CATEGORIES } from '../../constants/config';
import type {
  Booking,
  SupportMessage,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketStatus,
  UserMode,
  UserProfile,
} from '../../types';
import { isValidSupportStatusTransition, sanitizeErrorMessage } from '../../utils/logic';
import { EmptyState, GlassPanel, StatusLabel } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { AdminSearchPill, AdminTitleBar, GlassFilterPills } from '../glass/AdminPrimitives';

const STATUS_TONE: Record<SupportTicketStatus, 'warning' | 'info' | 'success' | 'neutral'> = {
  open: 'warning',
  in_progress: 'info',
  resolved: 'success',
  closed: 'neutral',
};

export const SupportPage: React.FC<{
  userProfile: UserProfile;
  mode: UserMode;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, mode, showToast }) => {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [myBookings, setMyBookings] = useState<Booking[]>([]);
  const [filter, setFilter] = useState<SupportTicketStatus | 'all'>('all');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);

  // Create form state
  const [category, setCategory] = useState<SupportTicketCategory>('booking');
  const [subject, setSubject] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [initialMessage, setInitialMessage] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reply state
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);

  useEffect(() => {
    const q = query(
      collection(db, 'support_tickets'),
      where('userId', '==', userProfile.uid),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }));
        list.sort((a, b) => (b.updatedAt?.toMillis?.() || b.createdAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.createdAt?.toMillis?.() || 0));
        setTickets(list);
      },
      () => setTickets([])
    );
  }, [userProfile.uid]);

  useEffect(() => {
    const field = mode === 'partner' ? 'partnerId' : 'customerId';
    const q = query(collection(db, 'bookings'), where(field, '==', userProfile.uid), limit(15));
    return onSnapshot(
      q,
      (snap) => {
        setMyBookings(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) })));
      },
      () => setMyBookings([])
    );
  }, [userProfile.uid, mode]);

  useEffect(() => {
    if (!selectedTicketId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'support_tickets', selectedTicketId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(60)
    );
    return onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportMessage, 'id'>) })));
      },
      () => setMessages([])
    );
  }, [selectedTicketId]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSub = subject.trim().slice(0, 160);
    const cleanMsg = initialMessage.trim().slice(0, 1200);
    if (cleanSub.length < 4 || cleanMsg.length < 6) {
      showToast('Enter a brief subject and describe how we can help.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      let screenshotStorageType: 'storage' | 'firestore_inline' | 'none' = 'none';
      let screenshotUrl = '';
      let screenshotMimeType = '';

      if (screenshotFile) {
        try {
          const uploaded = await uploadProofFileWithFallback({
            storagePathBase: `support/${userProfile.uid}/${Date.now()}_attachment`,
            file: screenshotFile,
            maxDim: 1000,
            maxImageBytes: 200_000,
          });
          screenshotStorageType = uploaded.storageType === 'storage' ? 'storage' : 'firestore_inline';
          screenshotUrl = uploaded.url || '';
          screenshotMimeType = uploaded.mimeType || screenshotFile.type || 'image/jpeg';
        } catch {
          showToast('Screenshot could not be attached; sending ticket text.', 'info');
        }
      }

      const ref = await addDoc(collection(db, 'support_tickets'), {
        userId: userProfile.uid,
        userName: (userProfile.displayName || 'VeloPal Member').slice(0, 80),
        userRole: mode,
        category,
        subject: cleanSub,
        ...(bookingId ? { bookingId } : {}),
        status: 'open',
        screenshotStorageType,
        screenshotUrl,
        screenshotMimeType,
        lastMessagePreview: cleanMsg.slice(0, 180),
        messageCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'support_tickets', ref.id, 'messages'), {
        ticketId: ref.id,
        senderId: userProfile.uid,
        senderName: (userProfile.displayName || 'VeloPal Member').slice(0, 80),
        senderRole: 'user',
        text: cleanMsg,
        ...(screenshotUrl ? { screenshotUrl, screenshotMimeType } : {}),
        createdAt: serverTimestamp(),
      });

      void emitAdminEvent({
        userId: userProfile.uid,
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        photoThumb: userProfile.photoThumb,
        eventType: 'support_created',
        title: 'New support ticket created.',
        summary: `${userProfile.displayName} (${mode}) opened "${cleanSub}" [${category}].`,
        changedFields: [ref.id, category],
        district: userProfile.district,
        city: userProfile.city,
        dedupRef: ref.id,
      });

      setSubject('');
      setBookingId('');
      setInitialMessage('');
      setScreenshotFile(null);
      setSelectedTicketId(ref.id);
      showToast('Support ticket submitted! Our Admin team will reply shortly.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const ticket = tickets.find((t) => t.id === selectedTicketId);
    const clean = replyText.trim().slice(0, 1200);
    if (!ticket || !clean || replyBusy) return;
    setReplyBusy(true);
    try {
      await addDoc(collection(db, 'support_tickets', ticket.id, 'messages'), {
        ticketId: ticket.id,
        senderId: userProfile.uid,
        senderName: (userProfile.displayName || 'VeloPal Member').slice(0, 80),
        senderRole: 'user',
        text: clean,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'support_tickets', ticket.id), {
        lastMessagePreview: clean.slice(0, 180),
        messageCount: (ticket.messageCount || messages.length) + 1,
        status: ticket.status === 'resolved' || ticket.status === 'closed' ? 'open' : ticket.status,
        updatedAt: serverTimestamp(),
      });
      setReplyText('');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setReplyBusy(false);
    }
  };

  const activeTicket = tickets.find((t) => t.id === selectedTicketId) || null;

  if (activeTicket) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <GlassButton size="sm" variant="secondary" onClick={() => setSelectedTicketId(null)}>
            <ArrowLeft size={15} weight="bold" /> All tickets
          </GlassButton>
          <StatusLabel
            status={activeTicket.status.replace('_', ' ')}
            tone={STATUS_TONE[activeTicket.status]}
          />
        </div>

        <GlassPanel className="p-4 flex flex-col gap-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-pink-600 dark:text-cyan-300">
            {SUPPORT_CATEGORIES.find((c) => c.id === activeTicket.category)?.label || activeTicket.category}
          </p>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{activeTicket.subject}</h2>
          {activeTicket.bookingId && (
            <p className="text-[11px] text-slate-600 dark:text-white/70 font-mono">
              Booking: {activeTicket.bookingId}
            </p>
          )}
        </GlassPanel>

        <GlassPanel className="p-4 max-h-96 overflow-y-auto flex flex-col gap-2.5">
          {messages.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-white/60 text-center py-6">
              Loading conversation…
            </p>
          ) : (
            messages.map((m) => {
              const isUser = m.senderRole === 'user';
              return (
                <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <span className="text-[10px] font-bold text-slate-500 dark:text-white/55 mb-0.5 px-1">
                    {isUser ? 'You' : 'VeloPal Support'} · {formatActivityDateTime(m.createdAt)}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-[20px] px-4 py-2.5 text-sm ${
                      isUser
                        ? 'bg-gradient-to-r from-pink-500 to-violet-600 text-white'
                        : 'liquid-glass-strong text-slate-900 dark:text-white border border-cyan-400/35'
                    }`}
                  >
                    <p className="leading-relaxed">{m.text}</p>
                    {m.screenshotUrl && (
                      <img
                        src={m.screenshotUrl}
                        alt="Support attachment"
                        className="mt-2 max-h-40 rounded-xl object-contain bg-white/10"
                      />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </GlassPanel>

        <form onSubmit={handleSendReply} className="flex items-center gap-2">
          <input
            type="text"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Write a follow-up message…"
            className="flex-1 h-12 rounded-full liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
          />
          <GlassButton type="submit" variant="icon" disabled={replyBusy} aria-label="Send reply">
            <PaperPlaneTilt size={19} weight="duotone" />
          </GlassButton>
        </form>
      </div>
    );
  }

  const visibleTickets = tickets.filter((t) => filter === 'all' || t.status === filter);

  return (
    <div className="flex flex-col gap-5">
      <GlassPanel strong className="p-5 flex flex-col gap-3.5">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-pink-500 to-violet-600 text-white flex items-center justify-center shrink-0">
            <Lifebuoy size={22} weight="duotone" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">New Support Ticket</h2>
            <p className="text-xs text-slate-600 dark:text-white/70">
              Need help with a UPI payment, booking, refund, or safety concern? Message VeloPal Admin.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateTicket} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
              <span>Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportTicketCategory)}
                className="h-11 rounded-2xl liquid-glass px-3 text-xs text-slate-900 dark:text-white outline-none"
              >
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id} className="text-slate-900">
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
              <span>Related booking (optional)</span>
              <select
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value)}
                className="h-11 rounded-2xl liquid-glass px-3 text-xs text-slate-900 dark:text-white outline-none"
              >
                <option value="" className="text-slate-900">None</option>
                {myBookings.map((b) => (
                  <option key={b.id} value={b.id} className="text-slate-900">
                    {b.date} · {mode === 'partner' ? b.customerName : b.partnerName} (#{b.id.slice(0, 8)})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <input
            type="text"
            maxLength={160}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (e.g. Refund status or UTR verification question)"
            className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
          />

          <textarea
            rows={3}
            maxLength={1200}
            value={initialMessage}
            onChange={(e) => setInitialMessage(e.target.value)}
            placeholder="Describe what happened so our Admin team can help fast…"
            className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
          />

          <label className="h-11 rounded-2xl liquid-glass px-4 flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white cursor-pointer">
            <span className="flex items-center gap-2 truncate">
              <UploadSimple size={16} weight="duotone" />
              {screenshotFile ? screenshotFile.name : 'Attach screenshot (optional)'}
            </span>
            <input
              type="file"
              accept={PROOF_ACCEPT_ATTR}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                if (!f) {
                  setScreenshotFile(null);
                  return;
                }
                const v = validateProofFile(f);
                if (!v.ok) {
                  showToast(v.error || 'Unsupported file.', 'error');
                  return;
                }
                setScreenshotFile(f);
              }}
            />
          </label>

          <GlassButton type="submit" fullWidth asyncState={submitting ? 'loading' : 'idle'}>
            Submit support ticket
          </GlassButton>
        </form>
      </GlassPanel>

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <ChatCenteredText size={16} weight="duotone" /> Your Tickets ({tickets.length})
          </h3>
          <GlassFilterPills
            layoutId="vp-support-user-filter"
            value={filter}
            onChange={(v) => setFilter(v as SupportTicketStatus | 'all')}
            options={[
              { id: 'all', label: 'All', count: tickets.length },
              { id: 'open', label: 'Open', count: tickets.filter((t) => t.status === 'open').length },
              { id: 'in_progress', label: 'Active', count: tickets.filter((t) => t.status === 'in_progress').length },
              { id: 'resolved', label: 'Resolved', count: tickets.filter((t) => t.status === 'resolved').length },
            ]}
          />
        </div>

        {visibleTickets.length === 0 ? (
          <EmptyState
            icon={<Lifebuoy size={30} weight="duotone" />}
            title="No support tickets"
            subtitle="Your support requests and Admin replies appear here."
          />
        ) : (
          visibleTickets.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedTicketId(t.id)}
              className="text-left rounded-[24px] liquid-glass liquid-rim p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/25 dark:hover:bg-white/10 transition"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{t.subject}</p>
                  <StatusLabel status={t.status.replace('_', ' ')} tone={STATUS_TONE[t.status]} />
                </div>
                {t.lastMessagePreview && (
                  <p className="text-xs text-slate-600 dark:text-white/75 truncate mt-1">{t.lastMessagePreview}</p>
                )}
                <p className="text-[11px] text-slate-500 dark:text-white/55 mt-1 flex items-center gap-1">
                  <Clock size={11} /> {formatActivityDateTime(t.updatedAt || t.createdAt)}
                </p>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

export const AdminSupportPage: React.FC<{
  adminUid: string;
  adminName: string;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ adminUid, adminName, showToast }) => {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [filter, setFilter] = useState<SupportTicketStatus | 'all'>('open');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = query(collection(db, 'support_tickets'), limit(80));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }));
        list.sort((a, b) => (b.updatedAt?.toMillis?.() || b.createdAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.createdAt?.toMillis?.() || 0));
        setTickets(list);
      },
      () => setTickets([])
    );
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'support_tickets', selectedId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(80)
    );
    return onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportMessage, 'id'>) })));
      },
      () => setMessages([])
    );
  }, [selectedId]);

  const active = tickets.find((t) => t.id === selectedId) || null;

  const handleStatusChange = async (ticket: SupportTicket, nextStatus: SupportTicketStatus) => {
    if (!isValidSupportStatusTransition(ticket.status, nextStatus)) {
      showToast('Reopen a closed ticket before setting other statuses.', 'info');
      return;
    }
    try {
      await updateDoc(doc(db, 'support_tickets', ticket.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'notifications'), {
        userId: ticket.userId,
        title: `Support ticket ${nextStatus.replace('_', ' ')}`,
        body: `"${ticket.subject}" status changed to ${nextStatus.replace('_', ' ')}.`,
        type: 'support',
        targetScreen: 'support',
        targetId: ticket.id,
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
      showToast(`Ticket marked ${nextStatus.replace('_', ' ')}.`, 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  const handleSendAdminReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = reply.trim().slice(0, 1200);
    if (!active || !clean || busy) return;
    setBusy(true);
    try {
      await addDoc(collection(db, 'support_tickets', active.id, 'messages'), {
        ticketId: active.id,
        senderId: adminUid,
        senderName: adminName || 'VeloPal Support',
        senderRole: 'admin',
        text: clean,
        createdAt: serverTimestamp(),
      });
      const nextStatus: SupportTicketStatus = active.status === 'open' ? 'in_progress' : active.status;
      await updateDoc(doc(db, 'support_tickets', active.id), {
        lastMessagePreview: clean.slice(0, 180),
        messageCount: (active.messageCount || messages.length) + 1,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'notifications'), {
        userId: active.userId,
        title: 'Support team replied',
        body: clean.slice(0, 160),
        type: 'support',
        targetScreen: 'support',
        targetId: active.id,
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
      setReply('');
      showToast('Reply sent to user.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const needle = search.trim().toLowerCase();
  const visible = tickets.filter((t) => {
    if (filter !== 'all' && t.status !== filter) return false;
    if (!needle) return true;
    return `${t.subject} ${t.userName} ${t.category} ${t.bookingId || ''}`.toLowerCase().includes(needle);
  });

  if (active) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <GlassButton size="sm" variant="secondary" onClick={() => setSelectedId(null)}>
            <ArrowLeft size={15} weight="bold" /> Back to inbox
          </GlassButton>
          <div className="flex items-center gap-1.5 flex-wrap">
            {(['open', 'in_progress', 'resolved', 'closed'] as SupportTicketStatus[]).map((st) => (
              <GlassButton
                key={st}
                size="sm"
                variant={active.status === st ? 'primary' : 'secondary'}
                onClick={() => handleStatusChange(active, st)}
              >
                {st.replace('_', ' ')}
              </GlassButton>
            ))}
          </div>
        </div>

        <GlassPanel className="p-4 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-pink-600 dark:text-cyan-300">
              {active.userName} ({active.userRole}) · {active.category}
            </p>
            <StatusLabel status={active.status.replace('_', ' ')} tone={STATUS_TONE[active.status]} />
          </div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{active.subject}</h3>
          {active.bookingId && (
            <p className="text-xs font-mono text-slate-600 dark:text-white/70">Booking: {active.bookingId}</p>
          )}
        </GlassPanel>

        <GlassPanel className="p-4 max-h-96 overflow-y-auto flex flex-col gap-2.5">
          {messages.map((m) => {
            const isAdminMsg = m.senderRole === 'admin';
            return (
              <div key={m.id} className={`flex flex-col ${isAdminMsg ? 'items-end' : 'items-start'}`}>
                <span className="text-[10px] font-bold text-slate-500 dark:text-white/55 mb-0.5">
                  {isAdminMsg ? 'Admin Support' : active.userName} · {formatActivityDateTime(m.createdAt)}
                </span>
                <div
                  className={`max-w-[85%] rounded-[20px] px-4 py-2.5 text-sm ${
                    isAdminMsg
                      ? 'bg-gradient-to-r from-cyan-500 to-indigo-600 text-white'
                      : 'liquid-glass-strong text-slate-900 dark:text-white'
                  }`}
                >
                  <p>{m.text}</p>
                  {m.screenshotUrl && (
                    <img
                      src={m.screenshotUrl}
                      alt="User screenshot"
                      className="mt-2 max-h-40 rounded-xl object-contain bg-white/10"
                    />
                  )}
                </div>
              </div>
            );
          })}
        </GlassPanel>

        <form onSubmit={handleSendAdminReply} className="flex items-center gap-2">
          <input
            type="text"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder="Write Admin reply to user…"
            className="flex-1 h-12 rounded-full liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
          />
          <GlassButton type="submit" disabled={busy}>
            <CheckCircle size={16} weight="bold" /> Reply
          </GlassButton>
        </form>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Support Desk"
        subtitle="Customer & partner tickets with live replies"
        icon={<Lifebuoy size={22} weight="duotone" />}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search subject, user, or booking ID…" />
      <GlassFilterPills
        layoutId="vp-admin-support-filter"
        value={filter}
        onChange={(v) => setFilter(v as SupportTicketStatus | 'all')}
        options={[
          { id: 'open', label: 'Open', count: tickets.filter((t) => t.status === 'open').length },
          { id: 'in_progress', label: 'In progress', count: tickets.filter((t) => t.status === 'in_progress').length },
          { id: 'resolved', label: 'Resolved', count: tickets.filter((t) => t.status === 'resolved').length },
          { id: 'closed', label: 'Closed', count: tickets.filter((t) => t.status === 'closed').length },
          { id: 'all', label: 'All', count: tickets.length },
        ]}
      />

      {visible.length === 0 ? (
        <GlassPanel className="p-6 text-center text-sm text-slate-600 dark:text-white/70">
          No support tickets in this queue.
        </GlassPanel>
      ) : (
        visible.map((t) => (
          <GlassPanel key={t.id} className="p-4 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{t.subject}</p>
                <StatusLabel status={t.status.replace('_', ' ')} tone={STATUS_TONE[t.status]} />
              </div>
              <p className="text-xs text-slate-600 dark:text-white/75 truncate mt-0.5">
                {t.userName} · {t.category} · {formatActivityDateTime(t.updatedAt || t.createdAt)}
              </p>
            </div>
            <GlassButton size="sm" onClick={() => setSelectedId(t.id)}>
              Open
            </GlassButton>
          </GlassPanel>
        ))
      )}
    </div>
  );
};
