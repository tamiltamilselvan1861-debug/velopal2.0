import React, { useEffect, useState } from 'react';
import { CheckCircle, Flag, Newspaper, Trash } from '@phosphor-icons/react';
import { collection, doc, limit, onSnapshot, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { adminResolvePostReport, readPostReports, readPosts, subscribePostsStore } from '../../lib/postsStore';
import type { CommunityPost, PostReportItem, SafetyReport } from '../../types';
import { AdminEmptyState, AdminSearchPill, AdminTitleBar, GlassFilterPills, RollingNumber, StatusChip } from '../glass/AdminPrimitives';
import { GlassButton } from '../glass/GlassButton';
import { formatRelativeSeconds, sanitizeErrorMessage } from '../../utils/logic';

export const AdminPostsPage: React.FC<{
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ showToast }) => {
  const [localReports, setLocalReports] = useState<PostReportItem[]>(() => readPostReports());
  const [posts, setPosts] = useState<CommunityPost[]>(() => readPosts());
  const [fsReports, setFsReports] = useState<SafetyReport[]>([]);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const sync = () => {
      setLocalReports(readPostReports());
      setPosts(readPosts());
    };
    sync();
    return subscribePostsStore(sync);
  }, []);

  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'reports'), limit(80)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SafetyReport, 'id'>) }))
          .filter((r) => typeof r.reason === 'string' && r.reason.startsWith('[POST:'));
        setFsReports(list);
      },
      () => setFsReports([])
    );
  }, []);

  const openLocalCount = localReports.filter((r) => r.status === 'open').length;
  const openFsCount = fsReports.filter((r) => r.status === 'open').length;
  const q = search.trim().toLowerCase();

  const visibleLocal = localReports.filter((r) => {
    if (filter === 'open' && r.status !== 'open') return false;
    if (!q) return true;
    return `${r.postTitle} ${r.postAuthorName} ${r.reporterName} ${r.reason}`.toLowerCase().includes(q);
  });

  const visibleFs = fsReports.filter((r) => {
    if (filter === 'open' && r.status !== 'open') return false;
    if (!q) return true;
    return `${r.reporterName} ${r.reason}`.toLowerCase().includes(q);
  });

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Posts Moderation"
        subtitle="Review reported community posts, dismiss false flags, or remove unsafe posts"
        icon={<Newspaper size={22} weight="duotone" />}
      />

      <div className="grid grid-cols-3 gap-2.5">
        <div className="liquid-glass-lite admin-rim rounded-[24px] p-3.5">
          <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Active Posts</p>
          <p className="text-2xl font-extrabold font-dot text-slate-900 dark:text-white mt-0.5">
            <RollingNumber value={posts.filter((p) => !p.removedByAdmin).length} />
          </p>
        </div>
        <div className="liquid-glass-lite admin-rim rounded-[24px] p-3.5">
          <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Open Reports</p>
          <p className="text-2xl font-extrabold font-dot text-rose-600 dark:text-rose-300 mt-0.5">
            <RollingNumber value={Math.max(openLocalCount, openFsCount)} />
          </p>
        </div>
        <div className="liquid-glass-lite admin-rim rounded-[24px] p-3.5">
          <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Removed</p>
          <p className="text-2xl font-extrabold font-dot text-indigo-700 dark:text-cyan-300 mt-0.5">
            <RollingNumber value={posts.filter((p) => p.removedByAdmin).length} />
          </p>
        </div>
      </div>

      <AdminSearchPill
        value={search}
        onChange={setSearch}
        placeholder="Search reported posts or reasons…"
        resultCount={visibleLocal.length + visibleFs.length}
      />

      <GlassFilterPills
        layoutId="admin-posts-filter"
        value={filter}
        onChange={(v) => setFilter(v as 'open' | 'all')}
        options={[
          { id: 'open', label: 'Open reports', count: openLocalCount + openFsCount },
          { id: 'all', label: 'All reports', count: localReports.length + fsReports.length },
        ]}
      />

      {visibleLocal.length === 0 && visibleFs.length === 0 ? (
        <AdminEmptyState
          icon={<Flag size={30} weight="duotone" />}
          subtitle="Reported community posts will appear here for moderation."
        />
      ) : (
        <div className="flex flex-col gap-2.5">
          {visibleLocal.map((rep) => (
            <div key={rep.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex flex-col gap-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{rep.postTitle}</p>
                  <p className="text-[11px] text-slate-600 dark:text-white/70">
                    Author: {rep.postAuthorName} · Reported by {rep.reporterName} · {formatRelativeSeconds(rep.createdAtMs)}
                  </p>
                </div>
                <StatusChip
                  label={rep.status}
                  tone={rep.status === 'open' ? 'pending' : rep.status === 'resolved' ? 'rejected' : 'approved'}
                />
              </div>
              <p className="rounded-2xl bg-white/30 dark:bg-white/8 px-3 py-2 text-slate-800 dark:text-white/85">
                Reason: {rep.reason}
              </p>
              {rep.status === 'open' && (
                <div className="flex items-center gap-2 flex-wrap">
                  <GlassButton
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      adminResolvePostReport(rep.id, 'remove_post');
                      showToast('Post removed from feed.', 'info');
                    }}
                  >
                    <Trash size={14} weight="duotone" />
                    Remove post
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      adminResolvePostReport(rep.id, 'dismiss');
                      showToast('Report dismissed.', 'success');
                    }}
                  >
                    <CheckCircle size={14} weight="duotone" />
                    Dismiss
                  </GlassButton>
                </div>
              )}
            </div>
          ))}

          {visibleFs.map((rep) => (
            <div key={rep.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex flex-col gap-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white">
                    Firestore Safety Report · {rep.reporterName}
                  </p>
                  <p className="text-slate-700 dark:text-white/80 mt-0.5">{rep.reason}</p>
                </div>
                <StatusChip
                  label={rep.status}
                  tone={rep.status === 'open' ? 'pending' : 'approved'}
                />
              </div>
              {rep.status === 'open' && (
                <div className="flex items-center gap-2">
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      try {
                        await updateDoc(doc(db, 'reports', rep.id), {
                          status: 'resolved',
                          adminNote: 'Reviewed in Posts moderation queue',
                          updatedAt: serverTimestamp(),
                        });
                        showToast('Report marked resolved.', 'success');
                      } catch (err) {
                        showToast(sanitizeErrorMessage(err), 'error');
                      }
                    }}
                  >
                    <CheckCircle size={14} weight="duotone" />
                    Mark resolved
                  </GlassButton>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
