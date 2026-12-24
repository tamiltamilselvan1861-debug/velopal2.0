import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarBlank,
  ChatCircle,
  Flag,
  MapPin,
  Newspaper,
  PaperPlaneRight,
  Plus,
  Prohibit,
  Trash,
  UsersThree,
} from '@phosphor-icons/react';
import type { CommunityPost, PostCategory, PostComment, PostFilterId, UserProfile } from '../../types';
import { TAMIL_NADU_DISTRICTS, getCitiesForDistrict } from '../../constants/tamilNadu';
import { filterCommunityPosts, formatRelativeSeconds } from '../../utils/logic';
import {
  addPostComment,
  blockPostAuthor,
  createCommunityPost,
  deleteOwnCommunityPost,
  markPostsVisited,
  readBlockedPostAuthors,
  readPostComments,
  readPosts,
  reportCommunityPost,
  subscribePostsStore,
  unblockPostAuthor,
} from '../../lib/postsStore';
import { BottomSheet, EmptyState, GlassPanel, VerifiedTick } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { GlassFilterPills } from '../glass/AdminPrimitives';

const CATEGORY_META: Record<PostCategory, { label: string; pillClass: string }> = {
  looking_for_pal: {
    label: 'Looking for a pal',
    pillClass: 'bg-pink-500/20 text-pink-700 dark:text-pink-200 border-pink-400/40',
  },
  free_weekend: {
    label: 'Free this weekend',
    pillClass: 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-200 border-cyan-400/40',
  },
  general: {
    label: 'City vibe',
    pillClass: 'bg-violet-500/20 text-violet-700 dark:text-violet-200 border-violet-400/40',
  },
};

export const PostsPage: React.FC<{
  userProfile: UserProfile;
  selectedDistrict: string;
  selectedCity: string;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, selectedDistrict, selectedCity, showToast }) => {
  const [posts, setPosts] = useState<CommunityPost[]>(() => readPosts());
  const [blockedIds, setBlockedIds] = useState<string[]>(() => readBlockedPostAuthors(userProfile.uid));
  const [filter, setFilter] = useState<PostFilterId>('all');
  const [search, setSearch] = useState('');

  // Create Post sheet state
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newCategory, setNewCategory] = useState<PostCategory>('looking_for_pal');
  const [newDistrict, setNewDistrict] = useState(selectedDistrict || userProfile.district || 'Chennai');
  const [newCity, setNewCity] = useState(selectedCity || userProfile.city || 'Anna Nagar');

  // Detail + comments sheet state
  const [activePost, setActivePost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');

  // Report modal state
  const [reportTarget, setReportTarget] = useState<CommunityPost | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [showBlockedSheet, setShowBlockedSheet] = useState(false);
  const [cityCardOutOfView, setCityCardOutOfView] = useState(false);
  const cityFeedWrapperRef = useRef<HTMLDivElement | null>(null);

  const cityChoices = useMemo(() => getCitiesForDistrict(newDistrict), [newDistrict]);

  useEffect(() => {
    const el = cityFeedWrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setCityCardOutOfView(!entry.isIntersecting && entry.boundingClientRect.bottom < 90);
      },
      { threshold: 0, rootMargin: '-76px 0px 0px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    markPostsVisited(userProfile.uid);
    const sync = () => {
      const latest = readPosts();
      setPosts(latest);
      setBlockedIds(readBlockedPostAuthors(userProfile.uid));
      if (activePost) {
        const refreshed = latest.find((p) => p.id === activePost.id) || null;
        setActivePost(refreshed && !refreshed.removedByAdmin ? refreshed : null);
        setComments(readPostComments(activePost.id));
      }
    };
    sync();
    return subscribePostsStore(sync);
  }, [userProfile.uid, activePost?.id]);

  useEffect(() => {
    if (activePost) {
      setComments(readPostComments(activePost.id));
    } else {
      setComments([]);
    }
  }, [activePost]);

  const effectiveCity = selectedCity || userProfile.city || '';
  const effectiveDistrict = selectedDistrict || userProfile.district || 'Chennai';

  const visiblePosts = useMemo(
    () =>
      filterCommunityPosts({
        posts,
        filter,
        currentUid: userProfile.uid,
        userCity: effectiveCity,
        userDistrict: effectiveDistrict,
        blockedAuthorIds: blockedIds,
        search,
      }),
    [posts, filter, userProfile.uid, effectiveCity, effectiveDistrict, blockedIds, search]
  );

  const counts = useMemo(
    () => ({
      all: filterCommunityPosts({
        posts,
        filter: 'all',
        currentUid: userProfile.uid,
        blockedAuthorIds: blockedIds,
      }).length,
      my_city: filterCommunityPosts({
        posts,
        filter: 'my_city',
        currentUid: userProfile.uid,
        userCity: effectiveCity,
        userDistrict: effectiveDistrict,
        blockedAuthorIds: blockedIds,
      }).length,
      looking_for_pal: filterCommunityPosts({
        posts,
        filter: 'looking_for_pal',
        currentUid: userProfile.uid,
        blockedAuthorIds: blockedIds,
      }).length,
      free_weekend: filterCommunityPosts({
        posts,
        filter: 'free_weekend',
        currentUid: userProfile.uid,
        blockedAuthorIds: blockedIds,
      }).length,
      my_posts: filterCommunityPosts({
        posts,
        filter: 'my_posts',
        currentUid: userProfile.uid,
        blockedAuthorIds: blockedIds,
      }).length,
    }),
    [posts, userProfile.uid, effectiveCity, effectiveDistrict, blockedIds]
  );

  const handleCreatePost = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createCommunityPost(userProfile, {
      title: newTitle,
      body: newBody,
      category: newCategory,
      district: newDistrict,
      city: newCity || newDistrict,
    });
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    setNewTitle('');
    setNewBody('');
    setCreateOpen(false);
    showToast('Post published!', 'success');
  };

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePost) return;
    const res = addPostComment(activePost.id, userProfile, commentText);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    setCommentText('');
    setComments(readPostComments(activePost.id));
    showToast('Comment posted.', 'success');
  };

  const handleDeleteOwnPost = (post: CommunityPost) => {
    if (deleteOwnCommunityPost(post.id, userProfile.uid)) {
      if (activePost?.id === post.id) setActivePost(null);
      showToast('Post deleted.', 'info');
    }
  };

  const handleBlockAuthor = (post: CommunityPost) => {
    const next = blockPostAuthor(userProfile.uid, post.authorId);
    setBlockedIds(next);
    if (activePost?.authorId === post.authorId) setActivePost(null);
    showToast(`Blocked ${post.authorName}. Their posts are hidden.`, 'info');
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || submittingReport) return;
    setSubmittingReport(true);
    try {
      const res = await reportCommunityPost(reportTarget, userProfile, reportReason);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      setReportTarget(null);
      setReportReason('');
      showToast('Report sent to Admin moderation queue.', 'success');
    } finally {
      setSubmittingReport(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div ref={cityFeedWrapperRef}>
        <GlassPanel strong className="p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Newspaper size={20} weight="duotone" className="text-cyan-500 shrink-0" />
                <span>City Feed</span>
              </h2>
              <p className="text-xs text-slate-600 dark:text-white/70 truncate">
                Find weekend coffee buddies, museum pals &amp; public hangouts in {effectiveCity || effectiveDistrict}.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {blockedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowBlockedSheet(true)}
                  className="h-9 px-3 rounded-full liquid-glass text-[11px] font-bold text-slate-700 dark:text-white/80 cursor-pointer"
                >
                  Blocked ({blockedIds.length})
                </button>
              )}
              <GlassButton size="sm" data-testid="posts-city-card-create" onClick={() => setCreateOpen(true)}>
                <Plus size={15} weight="bold" />
                Post
              </GlassButton>
            </div>
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search posts by city, hangout or name…"
            aria-label="Search posts"
            className="h-11 rounded-full liquid-glass px-4 text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-white/50 outline-none glass-focus"
          />

          <GlassFilterPills
            layoutId="vp-posts-filter"
            value={filter}
            onChange={(v) => setFilter(v as PostFilterId)}
            options={[
              { id: 'all', label: 'All', count: counts.all },
              { id: 'my_city', label: 'My city', count: counts.my_city },
              { id: 'looking_for_pal', label: 'Looking for a pal', count: counts.looking_for_pal },
              { id: 'free_weekend', label: 'Free this weekend', count: counts.free_weekend },
              { id: 'my_posts', label: 'My posts', count: counts.my_posts },
            ]}
          />
        </GlassPanel>
      </div>

      {/* Small sticky "+ Post" pill appears at top after scrolling past City Feed card */}
      {visiblePosts.length > 0 && cityCardOutOfView && (
        <div className="sticky top-[74px] z-20 flex justify-end pointer-events-none">
          <button
            type="button"
            data-testid="posts-sticky-create-pill"
            onClick={() => setCreateOpen(true)}
            className="pointer-events-auto h-9 px-3.5 rounded-full liquid-glass-strong liquid-rim text-xs font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5 shadow-lg cursor-pointer glass-focus active:scale-95 transition-transform"
          >
            <Plus size={14} weight="bold" className="text-pink-500 dark:text-cyan-300" />
            <span>Post</span>
          </button>
        </div>
      )}

      {visiblePosts.length === 0 ? (
        <EmptyState
          icon={<UsersThree size={32} weight="duotone" />}
          title={filter === 'my_posts' ? 'No posts created yet' : 'No posts here yet'}
          subtitle={
            filter === 'my_city'
              ? `No hangouts posted in ${effectiveCity || effectiveDistrict} yet. Start one with the + Post button!`
              : 'Share an upcoming coffee chat, walk, or weekend plan to meet verified companions.'
          }
          action={
            <GlassButton data-testid="posts-empty-create" onClick={() => setCreateOpen(true)}>
              <Plus size={16} weight="bold" />
              Create a post
            </GlassButton>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {visiblePosts.map((post) => {
            const meta = CATEGORY_META[post.category];
            const isMine = post.authorId === userProfile.uid;
            return (
              <GlassPanel key={post.id} className="p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {post.authorPhoto ? (
                      <img
                        src={post.authorPhoto}
                        alt={post.authorName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-white/40 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-pink-500 to-violet-600 text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                        {post.authorName.slice(0, 1)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1 truncate">
                        <span className="truncate">{post.authorName}</span>
                        {post.authorVerified && <VerifiedTick size={15} />}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-white/65 flex items-center gap-1 truncate">
                        <MapPin size={12} weight="duotone" className="text-pink-500 shrink-0" />
                        <span className="truncate">{post.city}, {post.district}</span>
                        <span>· {formatRelativeSeconds(post.createdAtMs)}</span>
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border shrink-0 ${meta.pillClass}`}
                  >
                    {meta.label}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setActivePost(post)}
                  className="text-left flex flex-col gap-1 cursor-pointer glass-focus rounded-xl"
                >
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                    {post.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-white/80 whitespace-pre-wrap">
                    {post.body}
                  </p>
                </button>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/15">
                  <button
                    type="button"
                    onClick={() => setActivePost(post)}
                    className="h-9 px-3 rounded-full liquid-glass text-xs font-bold text-slate-800 dark:text-white inline-flex items-center gap-1.5 cursor-pointer glass-focus"
                  >
                    <ChatCircle size={15} weight="duotone" className="text-cyan-500" />
                    <span>{post.commentCount} Comment{post.commentCount === 1 ? '' : 's'}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    {isMine ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteOwnPost(post)}
                        aria-label={`Delete post ${post.title}`}
                        className="h-9 px-3 rounded-full liquid-glass text-xs font-bold text-rose-600 dark:text-rose-300 inline-flex items-center gap-1 cursor-pointer glass-focus"
                      >
                        <Trash size={14} weight="duotone" />
                        Delete
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setReportTarget(post)}
                          aria-label={`Report post ${post.title}`}
                          className="h-9 px-2.5 rounded-full liquid-glass text-[11px] font-bold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 cursor-pointer glass-focus"
                        >
                          <Flag size={14} weight="duotone" />
                          Report
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBlockAuthor(post)}
                          aria-label={`Block ${post.authorName}`}
                          className="h-9 px-2.5 rounded-full liquid-glass text-[11px] font-bold text-slate-700 dark:text-white/75 inline-flex items-center gap-1 cursor-pointer glass-focus"
                        >
                          <Prohibit size={14} weight="duotone" />
                          Block
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </GlassPanel>
            );
          })}
        </div>
      )}

      {/* Create Post BottomSheet */}
      <BottomSheet open={createOpen} onClose={() => setCreateOpen(false)} title="Create a post">
        <form onSubmit={handleCreatePost} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-bold text-slate-700 dark:text-white/80">Category</span>
            <div className="grid grid-cols-3 gap-2">
              {(['looking_for_pal', 'free_weekend', 'general'] as PostCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setNewCategory(cat)}
                  className={`h-10 px-2 rounded-2xl text-[11px] font-extrabold border transition-all cursor-pointer ${
                    newCategory === cat
                      ? 'bg-white text-slate-950 border-white shadow-md'
                      : 'liquid-glass text-slate-800 dark:text-white/80 border-white/25'
                  }`}
                >
                  {CATEGORY_META[cat].label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
              District
              <select
                value={newDistrict}
                onChange={(e) => {
                  const d = e.target.value;
                  setNewDistrict(d);
                  const nextCities = getCitiesForDistrict(d);
                  setNewCity(nextCities[0] || d);
                }}
                className="h-11 rounded-2xl liquid-glass px-3 text-xs text-slate-900 dark:text-white outline-none"
              >
                {TAMIL_NADU_DISTRICTS.map((d) => (
                  <option key={d.district} value={d.district}>
                    {d.district}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
              City / Area
              <select
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                className="h-11 rounded-2xl liquid-glass px-3 text-xs text-slate-900 dark:text-white outline-none"
              >
                {cityChoices.length === 0 ? (
                  <option value={newDistrict}>{newDistrict}</option>
                ) : (
                  cityChoices.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Headline
            <input
              type="text"
              maxLength={90}
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Sunday board games & filter coffee in Anna Nagar"
              className="h-11 rounded-2xl liquid-glass px-3.5 text-sm text-slate-900 dark:text-white outline-none"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Details (public venues &amp; platonic plans only)
            <textarea
              rows={4}
              maxLength={600}
              required
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
              placeholder="Share timing, neighborhood cafe/park vibe, and interests…"
              className="rounded-2xl liquid-glass p-3.5 text-sm text-slate-900 dark:text-white outline-none resize-none"
            />
          </label>

          <div data-sos-avoid="bottom-bar" className="sticky bottom-0 z-10 pt-2">
            <GlassButton type="submit" fullWidth>
              Publish post
            </GlassButton>
          </div>
        </form>
      </BottomSheet>

      {/* Post Detail & Comments BottomSheet */}
      <BottomSheet
        open={Boolean(activePost)}
        onClose={() => setActivePost(null)}
        title={activePost?.title || 'Post'}
      >
        {activePost && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {activePost.authorName}
                </span>
                {activePost.authorVerified && <VerifiedTick size={16} />}
                <span className="text-xs text-slate-600 dark:text-white/65 truncate">
                  · {activePost.city}, {activePost.district}
                </span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border shrink-0 ${
                  CATEGORY_META[activePost.category].pillClass
                }`}
              >
                {CATEGORY_META[activePost.category].label}
              </span>
            </div>

            <div className="rounded-2xl liquid-glass p-4 text-sm leading-relaxed text-slate-800 dark:text-white/90 whitespace-pre-wrap">
              {activePost.body}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-white/60">
              <CalendarBlank size={14} weight="duotone" />
              <span>Posted {formatRelativeSeconds(activePost.createdAtMs)}</span>
            </div>

            <div className="flex flex-col gap-2.5 pt-2 border-t border-white/15">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-white/65">
                Comments ({comments.length})
              </h4>

              {comments.length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-white/65 py-2">
                  No comments yet. Say hi and coordinate inside VeloPal!
                </p>
              ) : (
                <div className="flex flex-col gap-2 max-h-60 overflow-y-auto pr-1">
                  {comments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-2xl bg-white/30 dark:bg-white/8 border border-white/20 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1">
                          {c.authorName}
                          {c.authorVerified && <VerifiedTick size={13} />}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-white/55">
                          {formatRelativeSeconds(c.createdAtMs)}
                        </span>
                      </div>
                      <p className="text-slate-700 dark:text-white/85 mt-1">{c.text}</p>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleAddComment}
                data-sos-avoid="bottom-bar"
                className="sticky bottom-0 z-10 -mx-5 px-5 pt-2.5 pb-1 bg-white/80 dark:bg-slate-900/85 backdrop-blur-md border-t border-white/20 flex items-center gap-2 mt-1"
              >
                <input
                  type="text"
                  maxLength={350}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a friendly comment…"
                  aria-label="Write a comment"
                  className="flex-1 h-11 rounded-full liquid-glass px-4 text-xs text-slate-900 dark:text-white outline-none"
                />
                <GlassButton type="submit" size="sm" aria-label="Send comment">
                  <PaperPlaneRight size={16} weight="bold" />
                </GlassButton>
              </form>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Report Post BottomSheet */}
      <BottomSheet
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        title="Report post"
      >
        {reportTarget && (
          <form onSubmit={handleSubmitReport} className="flex flex-col gap-3">
            <p className="text-xs text-slate-600 dark:text-white/75">
              Reporting &ldquo;{reportTarget.title}&rdquo; by {reportTarget.authorName} sends this immediately to the Admin moderation queue.
            </p>
            <textarea
              rows={3}
              maxLength={400}
              required
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain why this post violates safety or platonic rules…"
              className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none resize-none"
            />
            <GlassButton
              type="submit"
              variant="danger"
              fullWidth
              asyncState={submittingReport ? 'loading' : 'idle'}
            >
              Submit report
            </GlassButton>
          </form>
        )}
      </BottomSheet>

      {/* Blocked authors management BottomSheet */}
      <BottomSheet
        open={showBlockedSheet}
        onClose={() => setShowBlockedSheet(false)}
        title="Blocked authors"
      >
        <div className="flex flex-col gap-2.5">
          {blockedIds.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-white/70">No blocked authors.</p>
          ) : (
            blockedIds.map((authorId) => (
              <div
                key={authorId}
                className="rounded-2xl liquid-glass p-3 flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-mono text-slate-700 dark:text-white/80 truncate">{authorId}</span>
                <GlassButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const next = unblockPostAuthor(userProfile.uid, authorId);
                    setBlockedIds(next);
                    showToast('Author unblocked.', 'success');
                  }}
                >
                  Unblock
                </GlassButton>
              </div>
            ))
          )}
        </div>
      </BottomSheet>
    </div>
  );
};
