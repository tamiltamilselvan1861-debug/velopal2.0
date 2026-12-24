import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { CommunityPost, PostCategory, PostComment, PostReportItem, UserProfile } from '../types';
import { sanitizeChatMessage, validateCommunityPostInput } from '../utils/logic';

const POSTS_KEY = 'vp_posts_v1';
const COMMENTS_KEY = 'vp_post_comments_v1';
const REPORTS_KEY = 'vp_post_reports_v1';
const BLOCKED_KEY_PREFIX = 'vp_blocked_post_users_';
const LAST_VISIT_PREFIX = 'vp_posts_last_visit_';
const CHANGE_EVENT = 'vp:posts-changed';

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function emitChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  }
}

export function subscribePostsStore(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (
      !e.key ||
      e.key === POSTS_KEY ||
      e.key === COMMENTS_KEY ||
      e.key === REPORTS_KEY ||
      e.key.startsWith(BLOCKED_KEY_PREFIX) ||
      e.key.startsWith(LAST_VISIT_PREFIX)
    ) {
      onChange();
    }
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function readPosts(): CommunityPost[] {
  if (typeof window === 'undefined') return [];
  const raw = safeParseJson<CommunityPost[]>(localStorage.getItem(POSTS_KEY), []);
  return Array.isArray(raw) ? raw : [];
}

function writePosts(posts: CommunityPost[]): void {
  try {
    localStorage.setItem(POSTS_KEY, JSON.stringify(posts));
    emitChange();
  } catch {
    // ignore quota error
  }
}

export function readPostComments(postId?: string): PostComment[] {
  if (typeof window === 'undefined') return [];
  const raw = safeParseJson<PostComment[]>(localStorage.getItem(COMMENTS_KEY), []);
  const all = Array.isArray(raw) ? raw : [];
  const filtered = postId ? all.filter((c) => c.postId === postId) : all;
  return [...filtered].sort((a, b) => a.createdAtMs - b.createdAtMs);
}

function writeComments(comments: PostComment[]): void {
  try {
    localStorage.setItem(COMMENTS_KEY, JSON.stringify(comments));
    emitChange();
  } catch {
    // ignore quota error
  }
}

export function readPostReports(): PostReportItem[] {
  if (typeof window === 'undefined') return [];
  const raw = safeParseJson<PostReportItem[]>(localStorage.getItem(REPORTS_KEY), []);
  return Array.isArray(raw) ? [...raw].sort((a, b) => b.createdAtMs - a.createdAtMs) : [];
}

function writePostReports(reports: PostReportItem[]): void {
  try {
    localStorage.setItem(REPORTS_KEY, JSON.stringify(reports));
    emitChange();
  } catch {
    // ignore quota error
  }
}

export function readBlockedPostAuthors(uid: string): string[] {
  if (typeof window === 'undefined' || !uid) return [];
  const raw = safeParseJson<string[]>(localStorage.getItem(`${BLOCKED_KEY_PREFIX}${uid}`), []);
  return Array.isArray(raw) ? raw : [];
}

export function blockPostAuthor(uid: string, targetAuthorId: string): string[] {
  const prev = readBlockedPostAuthors(uid);
  if (!uid || !targetAuthorId || targetAuthorId === uid || prev.includes(targetAuthorId)) return prev;
  const next = [...prev, targetAuthorId];
  try {
    localStorage.setItem(`${BLOCKED_KEY_PREFIX}${uid}`, JSON.stringify(next));
    emitChange();
  } catch {
    // ignore
  }
  return next;
}

export function unblockPostAuthor(uid: string, targetAuthorId: string): string[] {
  const prev = readBlockedPostAuthors(uid);
  const next = prev.filter((id) => id !== targetAuthorId);
  try {
    localStorage.setItem(`${BLOCKED_KEY_PREFIX}${uid}`, JSON.stringify(next));
    emitChange();
  } catch {
    // ignore
  }
  return next;
}

export function readPostsLastVisitedMs(uid: string): number {
  if (typeof window === 'undefined' || !uid) return 0;
  const raw = Number(localStorage.getItem(`${LAST_VISIT_PREFIX}${uid}`) || '0');
  return Number.isFinite(raw) ? raw : 0;
}

export function markPostsVisited(uid: string, nowMs = Date.now()): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    localStorage.setItem(`${LAST_VISIT_PREFIX}${uid}`, String(nowMs));
    emitChange();
  } catch {
    // ignore
  }
}

export function createCommunityPost(
  author: UserProfile,
  input: { title: string; body: string; category: PostCategory; district: string; city: string }
): { ok: true; post: CommunityPost } | { ok: false; error: string } {
  const validated = validateCommunityPostInput(input);
  if (!validated.ok) return validated;

  const now = Date.now();
  const post: CommunityPost = {
    id: `post_${now}_${Math.random().toString(36).slice(2, 7)}`,
    authorId: author.uid,
    authorName: author.displayName || 'VeloPal Member',
    authorPhoto: author.photoThumb || author.photoURL || '',
    authorVerified: author.partnerStatus === 'approved',
    district: validated.data.district,
    city: validated.data.city,
    category: validated.data.category,
    title: validated.data.title,
    body: validated.data.body,
    commentCount: 0,
    reportCount: 0,
    removedByAdmin: false,
    createdAtMs: now,
    updatedAtMs: now,
  };
  writePosts([post, ...readPosts()]);
  return { ok: true, post };
}

export function deleteOwnCommunityPost(postId: string, uid: string): boolean {
  const all = readPosts();
  const target = all.find((p) => p.id === postId && p.authorId === uid);
  if (!target) return false;
  writePosts(all.filter((p) => p.id !== postId));
  writeComments(readPostComments().filter((c) => c.postId !== postId));
  return true;
}

export function addPostComment(
  postId: string,
  author: UserProfile,
  rawText: string
): { ok: true; comment: PostComment } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (trimmed.length < 2 || trimmed.length > 350) {
    return { ok: false, error: 'Comment must be between 2 and 350 characters.' };
  }
  const checked = sanitizeChatMessage(trimmed);
  if (checked.hadBannedTerm) {
    return { ok: false, error: 'Comments must stay friendly, platonic, and strictly on VeloPal.' };
  }
  const now = Date.now();
  const comment: PostComment = {
    id: `cmt_${now}_${Math.random().toString(36).slice(2, 7)}`,
    postId,
    authorId: author.uid,
    authorName: author.displayName || 'VeloPal Member',
    authorPhoto: author.photoThumb || author.photoURL || '',
    authorVerified: author.partnerStatus === 'approved',
    text: checked.text,
    createdAtMs: now,
  };
  const nextComments = [...readPostComments(), comment];
  writeComments(nextComments);

  const countForPost = nextComments.filter((c) => c.postId === postId).length;
  const nextPosts = readPosts().map((p) =>
    p.id === postId ? { ...p, commentCount: countForPost, updatedAtMs: now } : p
  );
  writePosts(nextPosts);
  return { ok: true, comment };
}

export async function reportCommunityPost(
  post: CommunityPost,
  reporter: UserProfile,
  rawReason: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanReason = rawReason.trim().slice(0, 400);
  if (cleanReason.length < 4) {
    return { ok: false, error: 'Please describe why you are reporting this post.' };
  }

  const now = Date.now();
  const item: PostReportItem = {
    id: `prep_${now}_${Math.random().toString(36).slice(2, 7)}`,
    postId: post.id,
    postTitle: post.title,
    postAuthorId: post.authorId,
    postAuthorName: post.authorName,
    reporterId: reporter.uid,
    reporterName: reporter.displayName || 'VeloPal Member',
    reason: cleanReason,
    status: 'open',
    createdAtMs: now,
  };
  writePostReports([item, ...readPostReports()]);
  writePosts(
    readPosts().map((p) =>
      p.id === post.id ? { ...p, reportCount: (p.reportCount || 0) + 1 } : p
    )
  );

  // Best-effort sync to Firestore `reports` safety collection (no rules change needed)
  try {
    if (auth.currentUser?.emailVerified || auth.currentUser?.providerData.some((p) => p.providerId === 'google.com')) {
      await addDoc(collection(db, 'reports'), {
        reporterId: reporter.uid,
        reporterName: (reporter.displayName || 'Member').slice(0, 80),
        targetUid: post.authorId,
        reason: `[POST:${post.id}] ${post.title.slice(0, 80)} — ${cleanReason}`.slice(0, 780),
        status: 'open',
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Offline or unverified email still retains local moderation queue entry
  }
  return { ok: true };
}

export function adminResolvePostReport(
  reportId: string,
  action: 'remove_post' | 'dismiss'
): void {
  const reports = readPostReports();
  const target = reports.find((r) => r.id === reportId);
  if (!target) return;

  const nextStatus = action === 'remove_post' ? 'resolved' : 'dismissed';
  writePostReports(
    reports.map((r) =>
      r.id === reportId || (action === 'remove_post' && r.postId === target.postId)
        ? { ...r, status: nextStatus }
        : r
    )
  );

  if (action === 'remove_post') {
    writePosts(
      readPosts().map((p) =>
        p.id === target.postId ? { ...p, removedByAdmin: true, updatedAtMs: Date.now() } : p
      )
    );
  }
}
