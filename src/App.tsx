import React, { useEffect, useState, useCallback, useRef } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AnimatePresence } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  addDoc,
} from 'firebase/firestore';
import {
  auth,
  completeEmailSignInLink,
  db,
  getAuthStatus,
  getSavedEmailForSignIn,
  isEmailLinkCallback,
  linkEmailWithCurrentLink,
  resendVerificationEmail,
  sendEmailSignInLink,
  sendSosEmail,
  sendSosEscalationEmail,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import { DEFAULT_MAX_RATE, DEFAULT_MIN_RATE, TERMS_VERSION } from './constants/config';
import { ENV_CONFIG, getEnvAuditList } from './constants/env';
import type {
  AppSettings,
  AppTab,
  Booking,
  CallSession,
  CallType,
  SosAlert,
  SubPage,
  UserMode,
  UserProfile,
} from './types';
import {
  detectAdminBookingChanges,
  formatINR,
  getSosEscalationState,
  hasUnreadCityPosts,
  isLiveOrActiveBookingSosEnlarged,
  isLowEndDevice,
  sanitizeErrorMessage,
  shouldShowFloatingSos,
  type AdminBookingSnapshotEntry,
  type FloatingSosOverlayKind,
} from './utils/logic';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlassBackground } from './components/glass/GlassBackground';
import { BottomSheet, ToastBanner, type ToastItem } from './components/glass/GlassUI';
import { GlassButton } from './components/glass/GlassButton';
import { AppShell } from './components/layout/AppShell';
import {
  LoginScreen,
  OnboardingCarousel,
  SplashScreen,
  VerifyEmailScreen,
} from './components/onboarding/OnboardingFlow';
import { HomePage, SearchPage } from './components/pages/DiscoveryPages';
import { BookingsPage, ChatPage, LiveTrackingPage } from './components/pages/BookingsChatPages';
import {
  EmergencyContactPage,
  NotificationsPage,
  PrivacyPage,
  ProfilePage,
  ReceiptsPage,
  SettingsPage,
  TermsPage,
} from './components/pages/ProfileNotificationsPages';
import {
  FirstLoginPermissionsCard,
  IOSInstallBanner,
  PermissionsPage,
} from './components/pages/PermissionsPage';
import { EditProfilePage } from './components/pages/EditProfilePage';
import {
  refreshFcmToken,
  registerServiceWorkers,
  requestAndSaveFcmToken,
  setupForegroundMessageListener,
  showSystemNotification,
} from './lib/push';
import {
  DEFAULT_NOTIFICATION_PREFS,
  isAudioUnlocked,
  isInQuietHours,
  playNotificationSound,
  playSosSiren,
  startSosSirenLoop,
  stopSosSiren,
  subscribeAudioUnlock,
  unlockAudio,
} from './lib/sound';
import { readCachedSoundPrefs, writeCachedSoundPrefs } from './lib/soundPrefsStore';
import {
  checkComebackReminder,
  resolveNotificationRoute,
  startNearbyPartnerWatcher,
  touchUserLastActive,
} from './lib/smartNotifications';
import {
  PartnerDashboardPage,
  PartnerListingEditorPage,
  PartnerVerificationPage,
  PartnerWalletPage,
} from './components/pages/PartnerPages';
import {
  AdminAnalyticsPage,
  AdminDashboardPage,
  AdminNoShowsPage,
  AdminNotificationsPage,
  AdminPaymentsPage,
  AdminPayoutsPage,
  AdminQrHistoryPage,
  AdminReceiptsPage,
  AdminRefundsPage,
  AdminReviewsPage,
  AdminSelfCheckPage,
  AdminSettingsPage,
  AdminSimpleListPage,
  AdminVerificationsPage,
} from './components/pages/AdminPages';
import { AdminBookingsPage } from './components/pages/AdminBookingsPage';
import { AdminPostsPage } from './components/pages/AdminPostsPage';
import { PostsPage } from './components/pages/PostsPage';
import { AdminSupportPage, SupportPage } from './components/pages/SupportPages';
import { AdminProfileActivityPage } from './components/pages/AdminProfileActivityPage';
import { emitAdminProfileActivity } from './lib/profileActivity';
import {
  readBlockedPostAuthors,
  readPosts,
  readPostsLastVisitedMs,
  subscribePostsStore,
} from './lib/postsStore';
import { ActiveSosScreen, AdminSosOverlay } from './components/sos/SosOverlays';
import { CallOverlay } from './components/chat/CallOverlay';
import {
  answerIncomingCall,
  declineIncomingCall,
  startOutgoingCall,
  type ActiveCallHandle,
} from './lib/webrtc';

const SUBPAGE_TITLES: Record<Exclude<SubPage, null>, string> = {
  posts: 'Posts',
  notifications: 'Notifications',
  receipts: 'Payment Receipts',
  terms: 'Terms & Conditions',
  emergency: 'Emergency Contact',
  settings: 'Settings',
  privacy: 'Privacy Notice',
  permissions: 'Permissions',
  profile_edit: 'My Profile',
  support: 'Support & Help',
  partner_verification: 'ID Verification',
  partner_dashboard: 'Partner Dashboard',
  partner_listing: 'Edit Listing',
  partner_wallet: 'Wallet',
  live_tracking: 'Live Trip Tracking',
  admin_dashboard: 'Admin Panel',
  admin_analytics: 'Platform Analytics',
  admin_verifications: 'Partner Verification',
  admin_payments: 'Payment Proofs',
  admin_receipts: 'Payment Receipts',
  admin_payouts: 'Payouts',
  admin_refunds: 'Refunds',
  admin_reviews: 'Reviews Moderation',
  admin_posts: 'Posts Moderation',
  admin_support: 'Support Desk',
  admin_qr_history: 'QR Check-In Audit',
  admin_no_shows: 'No-Shows & Penalties',
  admin_bookings: 'Bookings',
  admin_users: 'Users',
  admin_profile_activity: 'Profile Activity',
  admin_notifications: 'Platform Notifications',
  admin_sos_reports: 'SOS & Reports',
  admin_active_meets: 'Active Meets',
  admin_health: 'Health',
  admin_errors: 'Error Logs',
  admin_self_check: 'Self-check',
  admin_settings: 'Admin Settings',
};

function VeloPalApp() {
  const params = new URLSearchParams(window.location.search);
  const autoStart = params.get('autostart') === '1';
  const sharedTripId = params.get('trip') || '';

  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('vp_theme');
      return saved ? saved === 'dark' : true; // dark default
    } catch {
      return true;
    }
  });
  const [reduceEffects, setReduceEffects] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('vp_reduce_effects');
      if (saved !== null) return saved === 'true';
    } catch {
      // ignore
    }
    return isLowEndDevice();
  });

  const [phase, setPhase] = useState<'splash' | 'onboarding' | 'app'>(() => {
    if (autoStart || sharedTripId) return 'app';
    try {
      if (localStorage.getItem('vp_onboarded') === 'true') return 'app';
    } catch {
      // ignore
    }
    return 'splash';
  });

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [mode, setMode] = useState<UserMode>(() => {
    try {
      return localStorage.getItem('vp_mode') === 'partner' ? 'partner' : 'customer';
    } catch {
      return 'customer';
    }
  });

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [subPage, setSubPage] = useState<SubPage>(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/posts') return 'posts';
    return null;
  });
  const [activeChatBookingId, setActiveChatBookingId] = useState<string | null>(null);
  const [trackingBooking, setTrackingBooking] = useState<Booking | null>(null);
  const [selectedDistrict, setSelectedDistrict] = useState('Chennai');
  const [selectedCity, setSelectedCity] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [postsRevision, setPostsRevision] = useState(0);
  const [activeBookingFlags, setActiveBookingFlags] = useState<Array<{ status?: string; trackerStage?: string }>>([]);
  const [overlayModalKind, setOverlayModalKind] = useState<FloatingSosOverlayKind>('none');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [toast, setToast] = useState<ToastItem | null>(null);

  const [settings, setSettings] = useState<AppSettings>({
    upiId: ENV_CONFIG.UPI_ID || '',
    minRate: DEFAULT_MIN_RATE,
    maxRate: DEFAULT_MAX_RATE,
    commissionPercent: 15,
    fixedPlatformFee: 0,
    platformFeeEnabled: true,
    upiChangeLog: [],
  });

  const [myActiveSos, setMyActiveSos] = useState<SosAlert | null>(null);
  const [adminSosAlerts, setAdminSosAlerts] = useState<SosAlert[]>([]);
  const [focusSosAlertId, setFocusSosAlertId] = useState<string | null>(() => {
    const initialAlert = params.get('alertId') || params.get('alert') || '';
    return initialAlert || null;
  });
  const [alarmModeOn, setAlarmModeOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem('vp_admin_alarm_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [audioReady, setAudioReady] = useState<boolean>(() => isAudioUnlocked());
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [adminActivityUnread, setAdminActivityUnread] = useState(0);
  const [emailLinkPromptOpen, setEmailLinkPromptOpen] = useState(false);
  const [emailLinkConfirmInput, setEmailLinkConfirmInput] = useState('');
  const [emailLinkCompleting, setEmailLinkCompleting] = useState(false);
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [localCallStream, setLocalCallStream] = useState<MediaStream | null>(null);
  const [remoteCallStream, setRemoteCallStream] = useState<MediaStream | null>(null);
  const [callMuted, setCallMuted] = useState(false);
  const [callVideoOff, setCallVideoOff] = useState(false);
  const [callElapsedSeconds, setCallElapsedSeconds] = useState(0);
  const callHandleRef = useRef<ActiveCallHandle | null>(null);
  const callAnsweredAtRef = useRef<number | null>(null);
  const activeCallRef = useRef<CallSession | null>(null);
  activeCallRef.current = activeCall;
  const sosSendingRef = useRef(false);
  const userProfileRef = useRef<UserProfile | null>(null);
  userProfileRef.current = userProfile;
  const selectedDistrictRef = useRef(selectedDistrict);
  selectedDistrictRef.current = selectedDistrict;
  const selectedCityRef = useRef(selectedCity);
  selectedCityRef.current = selectedCity;
  const comebackCheckedRef = useRef<string | null>(null);
  const seenAdminSosIdsRef = useRef<Set<string>>(new Set());
  const adminSosInitialRef = useRef(true);
  const seenAdminBookingsMapRef = useRef<Map<string, AdminBookingSnapshotEntry>>(new Map());
  const adminBookingsInitialRef = useRef(true);
  const wakeLockRef = useRef<{ release?: () => Promise<void>; addEventListener?: (ev: string, fn: () => void) => void } | null>(null);

  const showToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'error' = 'info', actionLabel?: string, onAction?: () => void) => {
      const id = Date.now();
      setToast({ id, message, tone, actionLabel, onAction });
      setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 4200);
    },
    []
  );

  // Sync theme & reduce effects on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('vp_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [dark]);

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-effects', reduceEffects);
    try {
      localStorage.setItem('vp_reduce_effects', String(reduceEffects));
    } catch {
      // ignore
    }
  }, [reduceEffects]);

  // Network listeners
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Firestore connection test & Service Worker registration on boot
  useEffect(() => {
    void testConnection();
    void registerServiceWorkers();
  }, []);

  // Sync /posts route with subPage and browser history
  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname === '/posts') {
        setSubPage('posts');
      } else {
        setSubPage((prev) => (prev === 'posts' ? null : prev));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    return subscribePostsStore(() => setPostsRevision((r) => r + 1));
  }, []);

  const navigateSubPage = useCallback((next: SubPage) => {
    setSubPage(next);
    setOverlayModalKind('none');
    if (typeof window === 'undefined') return;
    if (next === 'posts' && window.location.pathname !== '/posts') {
      window.history.pushState({}, '', '/posts');
    } else if (next !== 'posts' && window.location.pathname === '/posts') {
      window.history.pushState({}, '', '/');
    }
  }, []);

  // Unlock Web Audio API on first user tap/key gesture & track live unlock status
  useEffect(() => {
    setAudioReady(isAudioUnlocked());
    const unsubUnlock = subscribeAudioUnlock((unlocked) => setAudioReady(unlocked));
    const onFirstGesture = () => {
      void unlockAudio();
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture);
    return () => {
      unsubUnlock();
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, []);

  // Call timer while connected
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'active') {
      callAnsweredAtRef.current = null;
      setCallElapsedSeconds(0);
      return;
    }
    if (!callAnsweredAtRef.current) {
      callAnsweredAtRef.current = Date.now();
    }
    const id = window.setInterval(() => {
      if (callAnsweredAtRef.current) {
        setCallElapsedSeconds(Math.max(0, Math.floor((Date.now() - callAnsweredAtRef.current) / 1000)));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeCall?.id, activeCall?.status]);

  const resetCallState = useCallback(() => {
    callHandleRef.current?.dispose();
    callHandleRef.current = null;
    callAnsweredAtRef.current = null;
    setActiveCall(null);
    setLocalCallStream(null);
    setRemoteCallStream(null);
    setCallMuted(false);
    setCallVideoOff(false);
    setCallElapsedSeconds(0);
  }, []);

  const handleAcceptCallDoc = useCallback(
    async (callToAccept: CallSession) => {
      const uid = firebaseUser?.uid;
      if (!uid) return;
      try {
        callHandleRef.current?.dispose();
        const handle = await answerIncomingCall({
          call: callToAccept,
          userId: uid,
          onCallDocUpdate: (updated) => setActiveCall(updated),
          onRemoteStream: (stream) => setRemoteCallStream(stream),
          onClosed: (reason) => {
            resetCallState();
            if (reason === 'declined') showToast('Call declined.', 'info');
            else if (reason === 'missed') showToast('Missed call.', 'info');
          },
          onError: (msg) => showToast(msg, 'error'),
        });
        callHandleRef.current = handle;
        setLocalCallStream(handle.localStream);
      } catch (err) {
        showToast(sanitizeErrorMessage(err), 'error');
        resetCallState();
      }
    },
    [firebaseUser?.uid, resetCallState, showToast]
  );

  // Handle notification & incoming-call clicks from service worker or URL params
  useEffect(() => {
    const processCallUrlParam = async () => {
      if (!firebaseUser?.uid) return;
      const url = new URL(window.location.href);
      const callId = url.searchParams.get('call');
      const action = url.searchParams.get('action');
      if (!callId) return;
      url.searchParams.delete('call');
      url.searchParams.delete('action');
      window.history.replaceState({}, document.title, url.pathname + url.search);
      try {
        const snap = await getDoc(doc(db, 'calls', callId));
        if (!snap.exists()) return;
        const call = { id: snap.id, ...(snap.data() as Omit<CallSession, 'id'>) };
        if (call.status !== 'ringing') return;
        if (action === 'decline') {
          await declineIncomingCall(call, firebaseUser.uid);
          resetCallState();
        } else if (action === 'accept') {
          await handleAcceptCallDoc(call);
        } else {
          setActiveCall(call);
        }
      } catch {
        // ignore stale deep link
      }
    };
    void processCallUrlParam();

    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'VP_CALL_ACTION' && e.data.callId && firebaseUser?.uid) {
        const callId = String(e.data.callId);
        const action = String(e.data.action || 'open');
        void getDoc(doc(db, 'calls', callId)).then((snap) => {
          if (!snap.exists()) return;
          const call = { id: snap.id, ...(snap.data() as Omit<CallSession, 'id'>) };
          if (call.status !== 'ringing') return;
          if (action === 'decline') {
            void declineIncomingCall(call, firebaseUser.uid);
            resetCallState();
          } else if (action === 'accept') {
            void handleAcceptCallDoc(call);
          } else {
            setActiveCall(call);
          }
        });
        return;
      }
      if (e.data?.type === 'VP_NOTIF_CLICK') {
        const clickedAlertId =
          typeof e.data.alertId === 'string' && e.data.alertId
            ? e.data.alertId
            : typeof e.data.targetId === 'string'
            ? e.data.targetId
            : '';
        if (e.data.targetScreen === 'admin_sos_reports' && clickedAlertId) {
          setFocusSosAlertId(clickedAlertId);
        }
        const route = resolveNotificationRoute({
          type: typeof e.data.notifType === 'string' ? e.data.notifType : undefined,
          targetScreen: typeof e.data.targetScreen === 'string' ? e.data.targetScreen : 'notifications',
          targetId: typeof e.data.targetId === 'string' ? e.data.targetId : undefined,
        });
        if (route.subPage) {
          setSubPage(route.subPage as SubPage);
        } else {
          setSubPage(null);
          if (route.tab === 'chat' && route.bookingId) {
            setActiveChatBookingId(route.bookingId);
          }
          if (route.tab) {
            setActiveTab(route.tab);
          }
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [firebaseUser?.uid, handleAcceptCallDoc, resetCallState]);

  useEffect(() => {
    if (!firebaseUser?.uid) return;
    const url = new URL(window.location.href);
    const notifTarget = url.searchParams.get('notif');
    const alertParam =
      url.searchParams.get('alertId') ||
      url.searchParams.get('id') ||
      url.searchParams.get('alert') ||
      '';
    if (!notifTarget && !alertParam) return;
    if (alertParam && (notifTarget === 'admin_sos_reports' || url.searchParams.has('alertId') || url.searchParams.has('alert'))) {
      setFocusSosAlertId(alertParam);
    }
    url.searchParams.delete('notif');
    url.searchParams.delete('alertId');
    url.searchParams.delete('id');
    url.searchParams.delete('alert');
    window.history.replaceState({}, document.title, url.pathname + url.search);
    if (notifTarget) {
      const route = resolveNotificationRoute({ targetScreen: notifTarget });
      if (route.subPage) {
        setSubPage(route.subPage as SubPage);
      } else if (route.tab) {
        setSubPage(null);
        setActiveTab(route.tab);
      }
    }
  }, [firebaseUser?.uid]);

  // Auth listener
  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
    });
  }, []);

  // Handle incoming Firebase Email Link sign-in or linking callback
  useEffect(() => {
    if (!authReady || !isEmailLinkCallback()) return;
    const savedEmail = getSavedEmailForSignIn();
    if (!savedEmail) {
      setEmailLinkPromptOpen(true);
      return;
    }
    const finish = async () => {
      try {
        if (auth.currentUser) {
          await linkEmailWithCurrentLink(savedEmail);
          showToast('Email sign-in linked to your account!', 'success');
        } else {
          await completeEmailSignInLink(savedEmail);
          showToast('Signed in via email link!', 'success');
        }
        setPhase('app');
      } catch (err) {
        showToast(sanitizeErrorMessage(err), 'error');
      }
    };
    void finish();
  }, [authReady, showToast]);

  const authStatus = getAuthStatus(firebaseUser, authReady);

  // Silent URL/back-nav guard: any non-admin visiting an admin path/query/hash goes straight to Home
  useEffect(() => {
    if (!authReady) return;
    const checkAdminUrl = () => {
      const url = new URL(window.location.href);
      const pathLower = url.pathname.toLowerCase();
      const hashLower = url.hash.toLowerCase();
      const pageParam = (url.searchParams.get('page') || url.searchParams.get('tab') || '').toLowerCase();
      const isTryingAdminUrl =
        pathLower.startsWith('/admin') ||
        hashLower.includes('admin') ||
        pageParam.startsWith('admin');
      if (isTryingAdminUrl && !authStatus.isAdmin) {
        window.history.replaceState({}, document.title, '/');
        setSubPage(null);
        setActiveTab('home');
      }
    };
    checkAdminUrl();
    window.addEventListener('popstate', checkAdminUrl);
    return () => window.removeEventListener('popstate', checkAdminUrl);
  }, [authReady, authStatus.isAdmin]);

  // If the admin email signed in with a non-Google provider, treat strictly as normal user
  useEffect(() => {
    if (authStatus.state === 'ready' && authStatus.wrongProviderForAdmin) {
      showToast('Use Google sign-in to open the admin area', 'info');
    }
  }, [authStatus.state, authStatus.wrongProviderForAdmin, showToast]);

  // Bootstrap & listen to user profile + settings
  useEffect(() => {
    if (authStatus.state !== 'ready' || !authStatus.user) {
      setUserProfile(null);
      return;
    }
    const u = authStatus.user;
    const userRef = doc(db, 'users', u.uid);

    const ensureProfile = async () => {
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const safeDisplayName = (u.displayName || 'VeloPal Member').trim().slice(0, 80) || 'VeloPal Member';
          const safePhotoUrl =
            u.photoURL && u.photoURL.startsWith('https://') && u.photoURL.length <= 500
              ? u.photoURL
              : '';
          await setDoc(userRef, {
            uid: u.uid,
            displayName: safeDisplayName,
            photoURL: safePhotoUrl,
            district: 'Chennai',
            city: '',
            is18Confirmed: true,
            termsAcceptedVersion: TERMS_VERSION,
            termsAcceptedAt: serverTimestamp(),
            partnerStatus: 'not_submitted',
            verifiedName: '',
            blocked: false,
            ratingAvg: 0,
            ratingCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          void emitAdminProfileActivity(null, {
            uid: u.uid,
            displayName: safeDisplayName,
            photoURL: safePhotoUrl,
            district: 'Chennai',
            city: '',
          });
          await setDoc(
            doc(db, 'users', u.uid, 'private', 'info'),
            {
              uid: u.uid,
              email: u.email || '',
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      } catch {
        // Ignore if rules reject during cold boot
      }
    };
    void ensureProfile();

    const unsubUser = onSnapshot(userRef, (snap) => {
      if (snap.exists()) {
        const raw = snap.data() as UserProfile;
        if (raw.soundPrefs) {
          writeCachedSoundPrefs(u.uid, raw.soundPrefs);
        }
        const cachedSound = raw.soundPrefs || readCachedSoundPrefs(u.uid) || undefined;
        const p: UserProfile = { ...raw, ...(cachedSound ? { soundPrefs: cachedSound } : {}) };
        setUserProfile(p);
        if (p.district) setSelectedDistrict(p.district);
        if (comebackCheckedRef.current !== u.uid) {
          comebackCheckedRef.current = u.uid;
          void checkComebackReminder(p, (title, body) => {
            showToast(`${title}: ${body}`, 'info');
          }).finally(() => {
            void touchUserLastActive(u.uid);
          });
        }
      }
    }, () => {
      // Ignore permission/offline listener errors until rules are deployed
    });

    const unsubNearbyPartners = startNearbyPartnerWatcher({
      uid: u.uid,
      userProfileRef,
      selectedDistrictRef,
      selectedCityRef,
    });

    const unsubSettings = onSnapshot(doc(db, 'settings', 'platform'), (snap) => {
      if (snap.exists()) {
        setSettings((prev) => ({ ...prev, ...(snap.data() as Partial<AppSettings>) }));
      }
    }, () => {
      // Ignore permission/offline listener errors gracefully
    });

    let seenNotifIds = new Set<string>();
    let initialNotifLoad = true;
    const unsubNotifs = onSnapshot(
      query(collection(db, 'notifications'), where('userId', '==', u.uid), limit(50)),
      (snap) => {
        setUnreadCount(snap.docs.filter((d) => d.data().read === false).length);
        if (initialNotifLoad) {
          snap.docs.forEach((d) => seenNotifIds.add(d.id));
          initialNotifLoad = false;
          return;
        }
        snap.docChanges().forEach((chg) => {
          if (chg.type === 'added' && !seenNotifIds.has(chg.doc.id)) {
            seenNotifIds.add(chg.doc.id);
            const data = chg.doc.data();
            if (data.read === false) {
              const isSos = data.type === 'sos';
              const cur = userProfileRef.current;
              const np = { ...DEFAULT_NOTIFICATION_PREFS, ...(cur?.notificationPrefs || {}) };
              if (isSos || !isInQuietHours(np)) {
                playNotificationSound(cur?.soundPrefs, np, isSos);
                showToast(`${String(data.title || 'VeloPal')}: ${String(data.body || '')}`, isSos ? 'error' : 'info');
              }
            }
          }
        });
      },
      () => {
        // Ignore permission/offline listener errors gracefully
      }
    );

    void refreshFcmToken(u.uid);
    let unsubFcm = () => {};
    void setupForegroundMessageListener((msg) => {
      const isSos = msg.type === 'sos';
      const cur = userProfileRef.current;
      playNotificationSound(cur?.soundPrefs, cur?.notificationPrefs, isSos);
      showToast(`${msg.title}: ${msg.body}`, isSos ? 'error' : 'info');
    }).then((fn) => {
      unsubFcm = fn;
    });

    const unsubMySos = onSnapshot(
      query(collection(db, 'sos_alerts'), where('userId', '==', u.uid), limit(10)),
      (snap) => {
        const active = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SosAlert, 'id'>) }))
          .find((a) => a.status !== 'resolved');
        setMyActiveSos(active || null);
      },
      () => {
        setMyActiveSos(null);
      }
    );

    const unsubIncomingCalls = onSnapshot(
      query(collection(db, 'calls'), where('calleeId', '==', u.uid), where('status', '==', 'ringing'), limit(5)),
      (snap) => {
        const blockedCallers = userProfileRef.current?.blockedCallers || [];
        const allRinging = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CallSession, 'id'>) }));
        allRinging.forEach((c) => {
          if (c.status === 'ringing' && blockedCallers.includes(c.callerId)) {
            void declineIncomingCall(c, u.uid).catch(() => undefined);
          }
        });
        const ringing = allRinging.find(
          (c) => c.status === 'ringing' && !blockedCallers.includes(c.callerId)
        );
        if (ringing) {
          if (!activeCallRef.current) {
            setActiveCall(ringing);
            const cur = userProfileRef.current;
            playNotificationSound(cur?.soundPrefs, cur?.notificationPrefs, false);
          }
        } else if (
          activeCallRef.current &&
          activeCallRef.current.calleeId === u.uid &&
          activeCallRef.current.status === 'ringing' &&
          !callHandleRef.current
        ) {
          setActiveCall(null);
        }
      },
      () => {
        // Ignore rule/offline errors gracefully
      }
    );

    let custActive: Array<{ status?: string; trackerStage?: string }> = [];
    let partActive: Array<{ status?: string; trackerStage?: string }> = [];
    const syncActiveFlags = () => setActiveBookingFlags([...custActive, ...partActive]);
    const unsubCustActive = onSnapshot(
      query(collection(db, 'bookings'), where('customerId', '==', u.uid), where('status', '==', 'confirmed'), limit(10)),
      (snap) => {
        custActive = snap.docs.map((d) => ({
          status: String(d.data().status || ''),
          trackerStage: d.data().trackerStage ? String(d.data().trackerStage) : undefined,
        }));
        syncActiveFlags();
      },
      () => {
        custActive = [];
        syncActiveFlags();
      }
    );
    const unsubPartActive = onSnapshot(
      query(collection(db, 'bookings'), where('partnerId', '==', u.uid), where('status', '==', 'confirmed'), limit(10)),
      (snap) => {
        partActive = snap.docs.map((d) => ({
          status: String(d.data().status || ''),
          trackerStage: d.data().trackerStage ? String(d.data().trackerStage) : undefined,
        }));
        syncActiveFlags();
      },
      () => {
        partActive = [];
        syncActiveFlags();
      }
    );

    return () => {
      unsubUser();
      unsubNearbyPartners();
      unsubSettings();
      unsubNotifs();
      unsubMySos();
      unsubIncomingCalls();
      unsubFcm();
      unsubCustActive();
      unsubPartActive();
    };
  }, [authStatus.state, authStatus.user]);

  // Admin real-time SOS listener & profile activity unread badge (strictly hidden from non-admins)
  useEffect(() => {
    if (!authStatus.isAdmin) {
      setAdminSosAlerts([]);
      setAdminActivityUnread(0);
      return;
    }
    const unsubSos = onSnapshot(
      query(collection(db, 'sos_alerts'), limit(40)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SosAlert, 'id'>) }))
          .filter((a) => a.status !== 'resolved');
        list.sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
        if (adminSosInitialRef.current) {
          list.forEach((a) => seenAdminSosIdsRef.current.add(a.id));
          adminSosInitialRef.current = false;
        } else {
          list.forEach((a) => seenAdminSosIdsRef.current.add(a.id));
        }
        setAdminSosAlerts(list);
      },
      () => {
        setAdminSosAlerts([]);
      }
    );
    const unsubProfileActivity = onSnapshot(
      query(collection(db, 'admin_profile_activity'), limit(100)),
      (snap) => {
        setAdminActivityUnread(snap.docs.filter((d) => d.data().read === false).length);
      },
      () => {
        setAdminActivityUnread(0);
      }
    );
    const unsubAdminBookings = onSnapshot(
      query(collection(db, 'bookings'), limit(100)),
      (snap) => {
        const nextBookings = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) }));
        if (adminBookingsInitialRef.current) {
          const initMap = new Map<string, AdminBookingSnapshotEntry>();
          nextBookings.forEach((b) => initMap.set(b.id, { status: b.status, trackerStage: b.trackerStage }));
          seenAdminBookingsMapRef.current = initMap;
          adminBookingsInitialRef.current = false;
          return;
        }
        const diff = detectAdminBookingChanges(seenAdminBookingsMapRef.current, nextBookings);
        seenAdminBookingsMapRef.current = diff.nextMap;
        if (diff.added.length > 0) {
          const latest = diff.added[0];
          const detail = `${latest.customerName} booked ${latest.partnerName} (${latest.city}) · ${formatINR(latest.amount)}`;
          playNotificationSound(userProfileRef.current?.soundPrefs, undefined, false);
          showToast(
            diff.added.length === 1
              ? `New Booking Received! ${detail}`
              : `New Booking Received! (${diff.added.length} new bookings)`,
            'info',
            'View',
            () => setSubPage('admin_bookings')
          );
          void showSystemNotification('New Booking Received!', detail, {
            tag: `admin_booking_${latest.id}`,
            targetScreen: 'admin_bookings',
            targetId: latest.id,
          });
        } else if (diff.statusChanged.length > 0) {
          const changed = diff.statusChanged[0].booking;
          playNotificationSound(userProfileRef.current?.soundPrefs, undefined, false);
          showToast(
            `Booking #${changed.id.slice(0, 8)}: ${changed.customerName} → ${changed.partnerName} updated to ${changed.status.replace(/_/g, ' ')}`,
            'info',
            'Open',
            () => setSubPage('admin_bookings')
          );
        }
      },
      () => {}
    );
    return () => {
      unsubSos();
      unsubProfileActivity();
      unsubAdminBookings();
    };
  }, [authStatus.isAdmin, showToast]);

  const requestAdminWakeLock = useCallback(async () => {
    const nav = navigator as unknown as {
      wakeLock?: {
        request: (type: 'screen') => Promise<{
          release?: () => Promise<void>;
          addEventListener?: (ev: string, fn: () => void) => void;
        }>;
      };
    };
    if (!nav.wakeLock || document.visibilityState !== 'visible') return false;
    try {
      if (wakeLockRef.current) return true;
      const sentinel = await nav.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
      return true;
    } catch {
      setWakeLockActive(false);
      return false;
    }
  }, []);

  const releaseAdminWakeLock = useCallback(async () => {
    const cur = wakeLockRef.current;
    wakeLockRef.current = null;
    setWakeLockActive(false);
    if (cur?.release) {
      await cur.release().catch(() => {});
    }
  }, []);

  const handleEnableEmergencyAlerts = useCallback(async () => {
    const soundOk = await unlockAudio();
    setAudioReady(soundOk);
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      await Notification.requestPermission().catch(() => {});
    }
    if (authStatus.user?.uid && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      await requestAndSaveFcmToken(authStatus.user.uid).catch(() => {});
    }
    if (authStatus.isAdmin) {
      await requestAdminWakeLock();
    }
    showToast(
      soundOk ? 'Emergency sound & alert permissions ready.' : 'Emergency alerts updated.',
      'success'
    );
  }, [authStatus.isAdmin, authStatus.user?.uid, requestAdminWakeLock, showToast]);

  const handleToggleAlarmMode = useCallback(
    async (next: boolean) => {
      setAlarmModeOn(next);
      try {
        localStorage.setItem('vp_admin_alarm_mode', String(next));
      } catch {
        // ignore
      }
      if (next) {
        await handleEnableEmergencyAlerts();
      } else if (adminSosAlerts.length === 0) {
        await releaseAdminWakeLock();
      }
    },
    [adminSosAlerts.length, handleEnableEmergencyAlerts, releaseAdminWakeLock]
  );

  // Admin Alarm Mode Wake Lock lifecycle (re-acquires automatically when returning to tab)
  useEffect(() => {
    const shouldHold = authStatus.isAdmin && (alarmModeOn || adminSosAlerts.length > 0);
    if (!shouldHold) {
      void releaseAdminWakeLock();
      return;
    }
    void requestAdminWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void requestAdminWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [alarmModeOn, adminSosAlerts.length, authStatus.isAdmin, releaseAdminWakeLock, requestAdminWakeLock]);

  // Continuous looping Admin SOS siren for active unacknowledged alerts + 60s escalation + visibility resume
  useEffect(() => {
    const unackAlerts = authStatus.isAdmin
      ? adminSosAlerts.filter((a) => a.status === 'active')
      : [];
    if (unackAlerts.length === 0) {
      stopSosSiren();
      return;
    }

    const syncSiren = (forceRestart = false) => {
      const now = Date.now();
      const escalated = unackAlerts.some((a) => getSosEscalationState(a, now).isEscalated60s);
      startSosSirenLoop({ escalated, forceRestart });
    };

    syncSiren(false);
    const escalationTimer = window.setInterval(() => syncSiren(false), 3000);
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void unlockAudio();
        syncSiren(true);
      }
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    return () => {
      window.clearInterval(escalationTimer);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      stopSosSiren();
    };
  }, [adminSosAlerts, authStatus.isAdmin]);

  // Keep updating user's live SOS GPS every 5s
  useEffect(() => {
    if (!myActiveSos || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const point = { lat: pos.coords.latitude, lng: pos.coords.longitude, ts: Date.now() };
        const trail = [...(myActiveSos.trail || []), point].slice(-30);
        try {
          await updateDoc(doc(db, 'sos_alerts', myActiveSos.id), {
            lat: point.lat,
            lng: point.lng,
            trail,
            locationDenied: false,
            lastLocationAt: Date.now(),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // ignore transient update failure
        }
      },
      async () => {
        try {
          await updateDoc(doc(db, 'sos_alerts', myActiveSos.id), {
            locationDenied: true,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // ignore
        }
      },
      { enableHighAccuracy: true, maximumAge: 3000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
    // Only restart watch when alert ID changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myActiveSos?.id]);

  const handleChangeMode = (nextMode: UserMode) => {
    setMode(nextMode);
    setSubPage(null);
    try {
      localStorage.setItem('vp_mode', nextMode);
    } catch {
      // ignore
    }
  };

  const handleStartCall = async (booking: Booking, callType: CallType) => {
    if (!userProfile) return;
    if (activeCallRef.current) {
      showToast('You already have a call in progress.', 'info');
      return;
    }
    try {
      const handle = await startOutgoingCall({
        booking,
        caller: userProfile,
        callType,
        onCallDocUpdate: (call) => setActiveCall(call),
        onRemoteStream: (stream) => setRemoteCallStream(stream),
        onClosed: (reason) => {
          resetCallState();
          if (reason === 'declined') showToast('Call was declined.', 'info');
          else if (reason === 'missed') showToast('No answer.', 'info');
        },
        onError: (msg) => showToast(msg, 'error'),
      });
      callHandleRef.current = handle;
      setLocalCallStream(handle.localStream);
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
      resetCallState();
    }
  };

  const handleDeclineActiveCall = async () => {
    if (!activeCall || !firebaseUser?.uid) {
      resetCallState();
      return;
    }
    try {
      await declineIncomingCall(activeCall, firebaseUser.uid);
    } finally {
      resetCallState();
    }
  };

  const handleEndActiveCall = async () => {
    try {
      if (callHandleRef.current) {
        await callHandleRef.current.endCall(callAnsweredAtRef.current);
      } else if (activeCall && firebaseUser?.uid) {
        await updateDoc(doc(db, 'calls', activeCall.id), {
          status: activeCall.status === 'active' ? 'ended' : 'cancelled',
          endedBy: firebaseUser.uid,
          endedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } finally {
      resetCallState();
    }
  };

  const handleTriggerSos = async () => {
    if (sosSendingRef.current) return;
    if (!userProfile) {
      showToast('Sign in to send an SOS alert.', 'error');
      return;
    }
    sosSendingRef.current = true;
    // Play audible emergency siren immediately inside the user gesture so mobile browsers allow sound
    playSosSiren(5000);
    try {
      const ref = await addDoc(collection(db, 'sos_alerts'), {
        userId: userProfile.uid,
        name: userProfile.displayName,
        verifiedName: userProfile.verifiedName || '',
        role: mode,
        photoURL: userProfile.photoURL || '',
        phone: userProfile.phone || '',
        city: userProfile.city || selectedCity || '',
        district: userProfile.district || selectedDistrict || '',
        verified: userProfile.partnerStatus === 'approved',
        emergencyContact: userProfile.emergencyContact || null,
        lat: null,
        lng: null,
        trail: [],
        locationDenied: false,
        lastLocationAt: Date.now(),
        createdAtMs: Date.now(),
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      void sendSosEmail({
        alertId: ref.id,
        userName: userProfile.displayName,
        role: mode,
        mapLink: `${window.location.origin}/?alert=${ref.id}`,
      });
      showToast('SOS sent immediately!', 'error');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setTimeout(() => {
        sosSendingRef.current = false;
      }, 2000);
    }
  };

  const fireConfetti = () => {
    try {
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
    } catch {
      // ignore
    }
  };

  // Public read-only live trip link (?trip=<bookingId>)
  if (sharedTripId) {
    return (
      <>
        <GlassBackground reduceEffects={reduceEffects} />
        <div className="max-w-2xl mx-auto p-4 py-6">
          <LiveTrackingPage booking={null} tripBookingId={sharedTripId} />
        </div>
      </>
    );
  }

  // Splash & Onboarding flow
  if (phase === 'splash') {
    return (
      <>
        <GlassBackground reduceEffects={reduceEffects} />
        <SplashScreen onDone={() => setPhase('onboarding')} />
      </>
    );
  }

  if (phase === 'onboarding') {
    return (
      <>
        <GlassBackground reduceEffects={reduceEffects} />
        <OnboardingCarousel
          onFinish={() => {
            try {
              localStorage.setItem('vp_onboarded', 'true');
            } catch {
              // ignore
            }
            setPhase('app');
          }}
        />
      </>
    );
  }

  // Loading auth state (never show error while loading)
  if (authStatus.state === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <GlassBackground reduceEffects={reduceEffects} />
        <p className="text-sm font-bold text-slate-800 dark:text-white">Loading VeloPal…</p>
      </div>
    );
  }

  if (authStatus.state === 'signed_out') {
    return (
      <>
        <GlassBackground reduceEffects={reduceEffects} />
        <LoginScreen
          dark={dark}
          onToggleTheme={() => setDark((d) => !d)}
          onGoogleLogin={async () => {
            await signInWithGoogle();
          }}
          onSendEmailLink={async (email) => {
            await sendEmailSignInLink(email);
            showToast('Sign-in link sent! Check your inbox.', 'success');
          }}
        />
        <BottomSheet
          open={emailLinkPromptOpen}
          onClose={() => setEmailLinkPromptOpen(false)}
          title="Confirm your email"
        >
          <div className="flex flex-col gap-3">
            <p className="text-xs text-slate-600 dark:text-white/75 leading-relaxed">
              You opened your sign-in link on a different device. Enter the same email address to finish signing in securely.
            </p>
            <input
              type="email"
              value={emailLinkConfirmInput}
              onChange={(e) => setEmailLinkConfirmInput(e.target.value)}
              placeholder="you@example.com"
              className="h-12 rounded-full liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
            />
            <GlassButton
              fullWidth
              asyncState={emailLinkCompleting ? 'loading' : 'idle'}
              onClick={async () => {
                if (!emailLinkConfirmInput.trim()) return;
                setEmailLinkCompleting(true);
                try {
                  if (auth.currentUser) {
                    await linkEmailWithCurrentLink(emailLinkConfirmInput);
                    showToast('Email linked to your account!', 'success');
                  } else {
                    await completeEmailSignInLink(emailLinkConfirmInput);
                    showToast('Signed in via email link!', 'success');
                  }
                  setEmailLinkPromptOpen(false);
                } catch (err) {
                  showToast(sanitizeErrorMessage(err), 'error');
                } finally {
                  setEmailLinkCompleting(false);
                }
              }}
            >
              Finish sign-in
            </GlassButton>
          </div>
        </BottomSheet>
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  if (authStatus.state === 'unverified' && authStatus.user) {
    return (
      <>
        <GlassBackground reduceEffects={reduceEffects} />
        <VerifyEmailScreen
          onResend={async () => {
            await resendVerificationEmail(authStatus.user!);
          }}
          onRefresh={async () => {
            await authStatus.user!.reload();
            setFirebaseUser(auth.currentUser);
          }}
          onSignOut={signOutUser}
        />
      </>
    );
  }

  const effectiveProfile: UserProfile = userProfile || {
    uid: authStatus.user!.uid,
    displayName: authStatus.user!.displayName || 'VeloPal Member',
    photoURL: authStatus.user!.photoURL || '',
    is18Confirmed: true,
    partnerStatus: 'not_submitted',
  };

  // Strictly block Partner-only subpages in Customer Mode & ALL Admin pages for non-admins
  let safeSubPage = subPage;
  if (
    mode === 'customer' &&
    safeSubPage &&
    safeSubPage.startsWith('partner_')
  ) {
    safeSubPage = null;
  }
  if (!authStatus.isAdmin && safeSubPage && safeSubPage.startsWith('admin_')) {
    safeSubPage = null;
  }
  const effectiveActiveTab: AppTab =
    !authStatus.isAdmin && subPage?.startsWith('admin_') ? 'home' : activeTab;

  const hasNewCityPosts =
    postsRevision >= 0 &&
    hasUnreadCityPosts({
      posts: readPosts(),
      currentUid: effectiveProfile.uid,
      userCity: selectedCity || effectiveProfile.city,
      userDistrict: selectedDistrict || effectiveProfile.district,
      lastVisitedMs: readPostsLastVisitedMs(effectiveProfile.uid),
      blockedAuthorIds: readBlockedPostAuthors(effectiveProfile.uid),
    });

  const enlargeSos = isLiveOrActiveBookingSosEnlarged({
    subPage: safeSubPage,
    activeBookings: activeBookingFlags,
  });

  const showFloatingSos = shouldShowFloatingSos({
    hasActiveSosOverlay: Boolean(
      myActiveSos || (authStatus.isAdmin && adminSosAlerts.length > 0) || activeCall
    ),
    activeTab: effectiveActiveTab,
    subPage: safeSubPage,
    modalKind: emailLinkPromptOpen ? 'other_modal' : overlayModalKind,
    activeBookings: activeBookingFlags,
  });

  const renderContent = () => {
    if (safeSubPage) {
      switch (safeSubPage) {
        case 'posts':
          return (
            <PostsPage
              userProfile={effectiveProfile}
              selectedDistrict={selectedDistrict}
              selectedCity={selectedCity}
              showToast={showToast}
            />
          );
        case 'notifications':
          return (
            <NotificationsPage
              userProfile={effectiveProfile}
              showToast={showToast}
              onOpenTarget={(notif) => {
                const route = resolveNotificationRoute(notif);
                if (route.subPage) {
                  const target = route.subPage as SubPage;
                  if (target && target.startsWith('partner_') && mode === 'customer') {
                    setMode('partner');
                  }
                  navigateSubPage(target);
                  return;
                }
                navigateSubPage(null);
                if (route.tab === 'chat' && route.bookingId) {
                  setActiveChatBookingId(route.bookingId);
                }
                if (route.tab) {
                  setActiveTab(route.tab);
                }
              }}
            />
          );
        case 'receipts':
          return <ReceiptsPage userProfile={effectiveProfile} mode={mode} showToast={showToast} />;
        case 'terms':
          return <TermsPage />;
        case 'privacy':
          return <PrivacyPage />;
        case 'emergency':
          return (
            <EmergencyContactPage
              userProfile={effectiveProfile}
              showToast={showToast}
              onTriggerSos={handleTriggerSos}
              onShortTapSos={() => showToast('Hold 2 seconds to send SOS', 'info')}
            />
          );
        case 'permissions':
          return <PermissionsPage userProfile={effectiveProfile} showToast={showToast} />;
        case 'profile_edit':
          return (
            <EditProfilePage
              userProfile={effectiveProfile}
              showToast={showToast}
              onBack={() => setSubPage(null)}
              onOpenSettings={() => setSubPage('settings')}
            />
          );
        case 'settings':
          return (
            <SettingsPage
              userProfile={effectiveProfile}
              dark={dark}
              onToggleTheme={() => setDark((d) => !d)}
              reduceEffects={reduceEffects}
              onToggleReduceEffects={() => setReduceEffects((r) => !r)}
              isAdmin={authStatus.isAdmin}
              authProvider={authStatus.provider}
              emailVerified={authStatus.emailVerified}
              onOpenPrivacy={() => setSubPage('privacy')}
              onOpenPermissions={() => setSubPage('permissions')}
              onResetSosPosition={() => {
                try {
                  localStorage.removeItem('vp_sos_y');
                  localStorage.removeItem('vp_sos_y_posts');
                } catch {
                  // ignore
                }
                window.dispatchEvent(new Event('vp:sos-position-reset'));
                showToast('SOS position reset above Profile tab.', 'success');
              }}
              showToast={showToast}
            />
          );
        case 'support':
          return <SupportPage userProfile={effectiveProfile} mode={mode} showToast={showToast} />;
        case 'partner_verification':
          return <PartnerVerificationPage userProfile={effectiveProfile} showToast={showToast} />;
        case 'partner_dashboard':
          return <PartnerDashboardPage userProfile={effectiveProfile} />;
        case 'partner_listing':
          return <PartnerListingEditorPage userProfile={effectiveProfile} settings={settings} showToast={showToast} />;
        case 'partner_wallet':
          return <PartnerWalletPage userProfile={effectiveProfile} showToast={showToast} />;
        case 'live_tracking':
          return <LiveTrackingPage booking={trackingBooking} userProfile={effectiveProfile} mode={mode} showToast={showToast} />;
        case 'admin_dashboard':
          return (
            <AdminDashboardPage
              settings={settings}
              onOpenSubPage={setSubPage}
              showToast={showToast}
              onTriggerConfetti={fireConfetti}
              alarmModeOn={alarmModeOn}
              onToggleAlarmMode={handleToggleAlarmMode}
              wakeLockActive={wakeLockActive}
              audioReady={audioReady}
              onEnableAlerts={handleEnableEmergencyAlerts}
            />
          );
        case 'admin_analytics':
          return <AdminAnalyticsPage settings={settings} onOpenSubPage={setSubPage} showToast={showToast} />;
        case 'admin_verifications':
          return <AdminVerificationsPage settings={settings} showToast={showToast} />;
        case 'admin_payments':
          return <AdminPaymentsPage settings={settings} showToast={showToast} onTriggerConfetti={fireConfetti} />;
        case 'admin_receipts':
          return <AdminReceiptsPage showToast={showToast} />;
        case 'admin_payouts':
          return <AdminPayoutsPage showToast={showToast} />;
        case 'admin_refunds':
          return <AdminRefundsPage showToast={showToast} />;
        case 'admin_reviews':
          return <AdminReviewsPage showToast={showToast} />;
        case 'admin_posts':
          return <AdminPostsPage showToast={showToast} />;
        case 'admin_support':
          return (
            <AdminSupportPage
              adminUid={authStatus.user?.uid || effectiveProfile.uid}
              adminName={authStatus.user?.displayName || 'VeloPal Admin'}
              showToast={showToast}
            />
          );
        case 'admin_qr_history':
          return <AdminQrHistoryPage showToast={showToast} />;
        case 'admin_no_shows':
          return <AdminNoShowsPage settings={settings} showToast={showToast} />;
        case 'admin_bookings':
          return <AdminBookingsPage settings={settings} showToast={showToast} onTriggerConfetti={fireConfetti} />;
        case 'admin_users':
          return <AdminSimpleListPage key="users" kind="users" showToast={showToast} />;
        case 'admin_profile_activity':
          return (
            <AdminProfileActivityPage
              isAuthorizedAdmin={authStatus.isAdmin}
              onOpenSubPage={setSubPage}
              showToast={showToast}
            />
          );
        case 'admin_notifications':
          return <AdminNotificationsPage showToast={showToast} />;
        case 'admin_sos_reports':
          return <AdminSimpleListPage key="sos_reports" kind="sos_reports" showToast={showToast} />;
        case 'admin_active_meets':
          return <AdminSimpleListPage key="active_meets" kind="active_meets" showToast={showToast} />;
        case 'admin_health':
          return <AdminSimpleListPage key="health" kind="health" showToast={showToast} />;
        case 'admin_errors':
          return <AdminSimpleListPage key="errors" kind="errors" showToast={showToast} />;
        case 'admin_self_check':
          return (
            <AdminSelfCheckPage
              settings={settings}
              adminUid={authStatus.user?.uid}
              adminEmail={authStatus.user?.email || undefined}
              alarmModeOn={alarmModeOn}
              wakeLockActive={wakeLockActive}
              onEnableAlerts={handleEnableEmergencyAlerts}
              showToast={showToast}
            />
          );
        case 'admin_settings':
          return <AdminSettingsPage settings={settings} showToast={showToast} />;
      }
    }

    switch (effectiveActiveTab) {
      case 'home':
        return (
          <HomePage
            userProfile={effectiveProfile}
            settings={settings}
            selectedDistrict={selectedDistrict}
            selectedCity={selectedCity}
            onChangeLocation={(d, c) => {
              setSelectedDistrict(d);
              setSelectedCity(c);
            }}
            showToast={showToast}
            reduceEffects={reduceEffects}
            onGoToBookings={() => setActiveTab('bookings')}
            onModalVisibilityChange={setOverlayModalKind}
          />
        );
      case 'search':
        return (
          <SearchPage
            userProfile={effectiveProfile}
            settings={settings}
            selectedDistrict={selectedDistrict}
            selectedCity={selectedCity}
            onChangeLocation={(d, c) => {
              setSelectedDistrict(d);
              setSelectedCity(c);
            }}
            showToast={showToast}
            reduceEffects={reduceEffects}
            onGoToBookings={() => setActiveTab('bookings')}
            onModalVisibilityChange={setOverlayModalKind}
          />
        );
      case 'bookings':
        return (
          <BookingsPage
            userProfile={effectiveProfile}
            settings={settings}
            mode={mode}
            showToast={showToast}
            onOpenChat={(bid) => {
              setActiveChatBookingId(bid);
              setActiveTab('chat');
            }}
            onOpenTracking={(booking) => {
              setTrackingBooking(booking);
              setSubPage('live_tracking');
            }}
            onOpenEmergencyContact={() => setSubPage('emergency')}
            onSosCreated={(alert) => setMyActiveSos(alert)}
            onModalVisibilityChange={setOverlayModalKind}
          />
        );
      case 'chat':
        return (
          <ChatPage
            userProfile={effectiveProfile}
            mode={mode}
            activeBookingId={activeChatBookingId}
            onSelectBooking={setActiveChatBookingId}
            showToast={showToast}
            onStartCall={handleStartCall}
            onOpenEmergencyContact={() => setSubPage('emergency')}
            onSosCreated={(alert) => setMyActiveSos(alert)}
            onModalVisibilityChange={setOverlayModalKind}
          />
        );
      case 'profile':
        return (
          <ProfilePage
            userProfile={effectiveProfile}
            mode={mode}
            onChangeMode={handleChangeMode}
            isAdmin={authStatus.isAdmin}
            onOpenSubPage={navigateSubPage}
            onGoBookings={() => setActiveTab('bookings')}
          />
        );
    }
  };

  const missingRequiredKeys = authStatus.isAdmin
    ? getEnvAuditList().filter((k) => k.required && k.status === 'missing')
    : [];

  return (
    <>
      <GlassBackground reduceEffects={reduceEffects} />
      <AppShell
        activeTab={effectiveActiveTab}
        onSelectTab={(t) => {
          navigateSubPage(null);
          setActiveTab(t);
        }}
        subPage={safeSubPage}
        subPageTitle={safeSubPage ? SUBPAGE_TITLES[safeSubPage] : undefined}
        onBack={() => {
          if (safeSubPage && safeSubPage.startsWith('admin_') && safeSubPage !== 'admin_dashboard') {
            navigateSubPage('admin_dashboard');
          } else {
            navigateSubPage(null);
          }
        }}
        unreadCount={
          authStatus.isAdmin && safeSubPage?.startsWith('admin_')
            ? adminActivityUnread
            : unreadCount
        }
        onOpenNotifications={() => {
          if (authStatus.isAdmin && safeSubPage?.startsWith('admin_')) {
            navigateSubPage('admin_profile_activity');
          } else {
            navigateSubPage('notifications');
          }
        }}
        hasNewCityPosts={hasNewCityPosts && safeSubPage !== 'posts'}
        onOpenPosts={() => navigateSubPage('posts')}
        onTriggerSos={handleTriggerSos}
        onShortTapSos={() => showToast('Hold 2 seconds to send SOS', 'info')}
        enlargeSos={enlargeSos}
        hideFloatingSos={!showFloatingSos}
        isOffline={isOffline}
        adminSosCount={authStatus.isAdmin ? adminSosAlerts.length : 0}
        onOpenAdminSos={authStatus.isAdmin ? () => navigateSubPage('admin_sos_reports') : undefined}
        bannerSlot={
          <div className="flex flex-col gap-2">
            {authStatus.isAdmin && adminSosAlerts.length > 0 && (
              <div
                data-testid="admin-sos-persistent-banner"
                className="w-full rounded-2xl bg-gradient-to-r from-red-600 via-rose-600 to-red-700 border border-red-200/75 px-4 py-2.5 text-xs font-extrabold text-white shadow-[0_12px_30px_-8px_rgba(239,68,68,0.85)] flex flex-wrap items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-white animate-ping shrink-0" />
                  <span>
                    SOS active ({adminSosAlerts.length}) — {adminSosAlerts[0].name}
                    {adminSosAlerts[0].status === 'active' ? ' (unacknowledged)' : ' (seen)'}
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  {!audioReady && (
                    <button
                      type="button"
                      onClick={() => void handleEnableEmergencyAlerts()}
                      className="min-h-[34px] px-3 rounded-full bg-amber-300 text-slate-950 font-extrabold cursor-pointer"
                    >
                      Enable sound
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = adminSosAlerts[0]?.id || '';
                      setFocusSosAlertId(null);
                      window.setTimeout(() => setFocusSosAlertId(targetId), 10);
                    }}
                    className="min-h-[34px] px-3 rounded-full bg-white text-red-700 font-extrabold cursor-pointer"
                  >
                    Open SOS overlay
                  </button>
                </div>
              </div>
            )}
            {authStatus.isAdmin &&
              adminSosAlerts.length === 0 &&
              (!audioReady || (typeof Notification !== 'undefined' && Notification.permission !== 'granted')) && (
                <div
                  data-testid="admin-enable-alerts-banner"
                  className="w-full rounded-2xl bg-indigo-500/15 border border-indigo-400/40 px-4 py-2 text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2"
                >
                  <span>Enable emergency alerts for instant loud SOS sirens &amp; notifications</span>
                  <button
                    type="button"
                    onClick={() => void handleEnableEmergencyAlerts()}
                    className="min-h-[34px] px-3 rounded-full bg-rose-600 text-white text-[11px] font-extrabold shrink-0 cursor-pointer"
                  >
                    Enable emergency alerts
                  </button>
                </div>
              )}
            <IOSInstallBanner />
            {!safeSubPage && effectiveActiveTab === 'home' && (
              <FirstLoginPermissionsCard
                uid={effectiveProfile.uid}
                onOpenPermissions={() => setSubPage('permissions')}
              />
            )}
            {authStatus.isAdmin && missingRequiredKeys.length > 0 && safeSubPage !== 'admin_self_check' ? (
              <button
                type="button"
                onClick={() => setSubPage('admin_self_check')}
                className="w-full text-left rounded-2xl bg-amber-500/20 border border-amber-400/50 px-4 py-2 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2 cursor-pointer"
              >
                <span>Admin notice: {missingRequiredKeys.length} required config key(s) missing</span>
                <span className="underline shrink-0">Open Self-check</span>
              </button>
            ) : authStatus.wrongProviderForAdmin ? (
              <div className="w-full rounded-2xl bg-sky-500/15 border border-sky-400/40 px-4 py-2 text-xs font-bold text-sky-800 dark:text-sky-200">
                Use Google sign-in to open the admin area
              </div>
            ) : null}
          </div>
        }
      >
        {renderContent()}
      </AppShell>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      <CallOverlay
        call={activeCall}
        currentUid={effectiveProfile.uid}
        localStream={localCallStream}
        remoteStream={remoteCallStream}
        muted={callMuted}
        videoOff={callVideoOff}
        elapsedSeconds={callElapsedSeconds}
        onAccept={() => {
          if (activeCall) void handleAcceptCallDoc(activeCall);
        }}
        onDecline={() => {
          void handleDeclineActiveCall();
        }}
        onEnd={() => {
          void handleEndActiveCall();
        }}
        onToggleMute={() => {
          if (callHandleRef.current) {
            setCallMuted(callHandleRef.current.toggleMute());
          }
        }}
        onToggleVideo={() => {
          if (callHandleRef.current) {
            setCallVideoOff(callHandleRef.current.toggleVideo());
          }
        }}
      />

      <AnimatePresence>
        {myActiveSos && (
          <ActiveSosScreen
            key={myActiveSos.id}
            alert={myActiveSos}
            onEscalated60s={(elapsedSeconds) => {
              void sendSosEscalationEmail({
                alertId: myActiveSos.id,
                userName: myActiveSos.name,
                role: myActiveSos.role,
                mapLink: `${window.location.origin}/?alert=${myActiveSos.id}`,
                bookingSummary: myActiveSos.bookingSummary,
                elapsedSeconds,
              });
            }}
            onStopSos={async () => {
              stopSosSiren();
              await updateDoc(doc(db, 'sos_alerts', myActiveSos.id), {
                status: 'resolved',
                updatedAt: serverTimestamp(),
              });
              showToast('SOS stopped. Glad you are safe!', 'success');
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {authStatus.isAdmin && (
          <AdminSosOverlay
            key="admin-sos-overlay"
            alerts={adminSosAlerts}
            focusAlertId={focusSosAlertId}
            audioReady={audioReady}
            onUnlockAlerts={handleEnableEmergencyAlerts}
            onAcknowledge={async (id) => {
              stopSosSiren();
              await updateDoc(doc(db, 'sos_alerts', id), {
                status: 'seen',
                acknowledgedAt: Date.now(),
                updatedAt: serverTimestamp(),
              });
            }}
            onResolve={async (id, note) => {
              stopSosSiren();
              await updateDoc(doc(db, 'sos_alerts', id), {
                status: 'resolved',
                resolvedNote: note,
                updatedAt: serverTimestamp(),
              });
              setFocusSosAlertId((prev) => (prev === id ? null : prev));
              showToast('SOS alert resolved.', 'success');
            }}
          />
        )}
      </AnimatePresence>
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <VeloPalApp />
    </ErrorBoundary>
  );
}
