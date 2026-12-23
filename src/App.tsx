import React, { useEffect, useState, useCallback, useRef } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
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
  SosAlert,
  SubPage,
  UserMode,
  UserProfile,
} from './types';
import { isLowEndDevice, sanitizeErrorMessage } from './utils/logic';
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
  setupForegroundMessageListener,
} from './lib/push';
import { DEFAULT_NOTIFICATION_PREFS, isInQuietHours, playNotificationSound, unlockAudio } from './lib/sound';
import {
  checkComebackReminder,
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
  AdminDashboardPage,
  AdminPaymentsPage,
  AdminPayoutsPage,
  AdminRefundsPage,
  AdminSelfCheckPage,
  AdminSettingsPage,
  AdminSimpleListPage,
  AdminVerificationsPage,
} from './components/pages/AdminPages';
import { AdminProfileActivityPage } from './components/pages/AdminProfileActivityPage';
import { emitAdminProfileActivity } from './lib/profileActivity';
import { ActiveSosScreen, AdminSosOverlay } from './components/sos/SosOverlays';

const SUBPAGE_TITLES: Record<Exclude<SubPage, null>, string> = {
  notifications: 'Notifications',
  terms: 'Terms & Conditions',
  emergency: 'Emergency Contact',
  settings: 'Settings',
  privacy: 'Privacy Notice',
  permissions: 'Permissions',
  profile_edit: 'My Profile',
  partner_verification: 'ID Verification',
  partner_dashboard: 'Partner Dashboard',
  partner_listing: 'Edit Listing',
  partner_wallet: 'Wallet',
  live_tracking: 'Live Trip Tracking',
  admin_dashboard: 'Admin Panel',
  admin_verifications: 'Partner Verification',
  admin_payments: 'Payments',
  admin_payouts: 'Payouts',
  admin_refunds: 'Refunds',
  admin_bookings: 'Bookings',
  admin_users: 'Users',
  admin_profile_activity: 'Profile Activity',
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
  const [subPage, setSubPage] = useState<SubPage>(null);
  const [activeChatBookingId, setActiveChatBookingId] = useState<string | null>(null);
  const [trackingBooking, setTrackingBooking] = useState<Booking | null>(null);
  const [selectedDistrict, setSelectedDistrict] = useState('Chennai');
  const [selectedCity, setSelectedCity] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [toast, setToast] = useState<ToastItem | null>(null);

  const [settings, setSettings] = useState<AppSettings>({
    upiId: ENV_CONFIG.UPI_ID || '',
    minRate: DEFAULT_MIN_RATE,
    maxRate: DEFAULT_MAX_RATE,
    commissionPercent: 15,
    upiChangeLog: [],
  });

  const [myActiveSos, setMyActiveSos] = useState<SosAlert | null>(null);
  const [adminSosAlerts, setAdminSosAlerts] = useState<SosAlert[]>([]);
  const [adminActivityUnread, setAdminActivityUnread] = useState(0);
  const [emailLinkPromptOpen, setEmailLinkPromptOpen] = useState(false);
  const [emailLinkConfirmInput, setEmailLinkConfirmInput] = useState('');
  const [emailLinkCompleting, setEmailLinkCompleting] = useState(false);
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

  // Unlock Web Audio API on first user tap/key gesture for cute notification sounds & SOS siren
  useEffect(() => {
    const onFirstGesture = () => {
      void unlockAudio();
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture);
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, []);

  // Handle notification click deep-links from service worker
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'VP_NOTIF_CLICK') {
        const screen = String(e.data.targetScreen || 'notifications');
        if (screen === 'bookings' || screen === 'chat' || screen === 'home') {
          setSubPage(null);
          setActiveTab(screen as AppTab);
        } else if (screen.startsWith('admin_')) {
          setSubPage(screen as SubPage);
        } else {
          setSubPage(screen as SubPage);
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);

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
          await setDoc(userRef, {
            uid: u.uid,
            displayName: u.displayName || 'VeloPal Member',
            photoURL: u.photoURL || '',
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
            displayName: u.displayName || 'VeloPal Member',
            photoURL: u.photoURL || '',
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
        const p = snap.data() as UserProfile;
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
      }
    );

    return () => {
      unsubUser();
      unsubNearbyPartners();
      unsubSettings();
      unsubNotifs();
      unsubMySos();
      unsubFcm();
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
          const hasNew = list.some((a) => !seenAdminSosIdsRef.current.has(a.id));
          list.forEach((a) => seenAdminSosIdsRef.current.add(a.id));
          if (hasNew) {
            playNotificationSound(undefined, undefined, true);
          }
        }
        setAdminSosAlerts(list);
      }
    );
    const unsubProfileActivity = onSnapshot(
      query(collection(db, 'admin_profile_activity'), limit(100)),
      (snap) => {
        setAdminActivityUnread(snap.docs.filter((d) => d.data().read === false).length);
      }
    );
    return () => {
      unsubSos();
      unsubProfileActivity();
    };
  }, [authStatus.isAdmin]);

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

  const handleTriggerSos = async () => {
    if (sosSendingRef.current) return;
    if (!userProfile) {
      showToast('Sign in to send an SOS alert.', 'error');
      return;
    }
    sosSendingRef.current = true;
    try {
      const ref = await addDoc(collection(db, 'sos_alerts'), {
        userId: userProfile.uid,
        name: userProfile.displayName,
        verifiedName: userProfile.verifiedName || '',
        role: mode,
        photoURL: userProfile.photoURL || '',
        verified: userProfile.partnerStatus === 'approved',
        emergencyContact: userProfile.emergencyContact || null,
        lat: null,
        lng: null,
        trail: [],
        locationDenied: false,
        lastLocationAt: Date.now(),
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

  const renderContent = () => {
    if (safeSubPage) {
      switch (safeSubPage) {
        case 'notifications':
          return <NotificationsPage userProfile={effectiveProfile} showToast={showToast} />;
        case 'terms':
          return <TermsPage />;
        case 'privacy':
          return <PrivacyPage />;
        case 'emergency':
          return <EmergencyContactPage userProfile={effectiveProfile} showToast={showToast} />;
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
              showToast={showToast}
            />
          );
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
          return <AdminDashboardPage settings={settings} onOpenSubPage={setSubPage} showToast={showToast} onTriggerConfetti={fireConfetti} />;
        case 'admin_verifications':
          return <AdminVerificationsPage settings={settings} showToast={showToast} />;
        case 'admin_payments':
          return <AdminPaymentsPage showToast={showToast} onTriggerConfetti={fireConfetti} />;
        case 'admin_payouts':
          return <AdminPayoutsPage showToast={showToast} />;
        case 'admin_refunds':
          return <AdminRefundsPage showToast={showToast} />;
        case 'admin_bookings':
          return <AdminSimpleListPage kind="bookings" showToast={showToast} />;
        case 'admin_users':
          return <AdminSimpleListPage kind="users" showToast={showToast} />;
        case 'admin_profile_activity':
          return <AdminProfileActivityPage isAuthorizedAdmin={authStatus.isAdmin} showToast={showToast} />;
        case 'admin_sos_reports':
          return <AdminSimpleListPage kind="sos_reports" showToast={showToast} />;
        case 'admin_active_meets':
          return <AdminSimpleListPage kind="active_meets" showToast={showToast} />;
        case 'admin_health':
          return <AdminSimpleListPage kind="health" showToast={showToast} />;
        case 'admin_errors':
          return <AdminSimpleListPage kind="errors" showToast={showToast} />;
        case 'admin_self_check':
          return (
            <AdminSelfCheckPage
              settings={settings}
              adminUid={authStatus.user?.uid}
              adminEmail={authStatus.user?.email || undefined}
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
          />
        );
      case 'bookings':
        return (
          <BookingsPage
            userProfile={effectiveProfile}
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
          />
        );
      case 'profile':
        return (
          <ProfilePage
            userProfile={effectiveProfile}
            mode={mode}
            onChangeMode={handleChangeMode}
            isAdmin={authStatus.isAdmin}
            onOpenSubPage={setSubPage}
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
          setSubPage(null);
          setActiveTab(t);
        }}
        subPage={safeSubPage}
        subPageTitle={safeSubPage ? SUBPAGE_TITLES[safeSubPage] : undefined}
        onBack={() => {
          if (safeSubPage && safeSubPage.startsWith('admin_') && safeSubPage !== 'admin_dashboard') {
            setSubPage('admin_dashboard');
          } else {
            setSubPage(null);
          }
        }}
        unreadCount={
          authStatus.isAdmin && safeSubPage?.startsWith('admin_')
            ? adminActivityUnread
            : unreadCount
        }
        onOpenNotifications={() => {
          if (authStatus.isAdmin && safeSubPage?.startsWith('admin_')) {
            setSubPage('admin_profile_activity');
          } else {
            setSubPage('notifications');
          }
        }}
        onTriggerSos={handleTriggerSos}
        onShortTapSos={() => showToast('Hold 2 seconds to send SOS', 'info')}
        isOffline={isOffline}
        adminSosCount={authStatus.isAdmin ? adminSosAlerts.length : 0}
        onOpenAdminSos={authStatus.isAdmin ? () => setSubPage('admin_sos_reports') : undefined}
        bannerSlot={
          <div className="flex flex-col gap-2">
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

      {myActiveSos && (
        <ActiveSosScreen
          alert={myActiveSos}
          onStopSos={async () => {
            await updateDoc(doc(db, 'sos_alerts', myActiveSos.id), {
              status: 'resolved',
              updatedAt: serverTimestamp(),
            });
            showToast('SOS stopped. Glad you are safe!', 'success');
          }}
        />
      )}

      {authStatus.isAdmin && (
        <AdminSosOverlay
          alerts={adminSosAlerts}
          onAcknowledge={async (id) => {
            await updateDoc(doc(db, 'sos_alerts', id), { status: 'seen', updatedAt: serverTimestamp() });
          }}
          onResolve={async (id, note) => {
            await updateDoc(doc(db, 'sos_alerts', id), {
              status: 'resolved',
              resolvedNote: note,
              updatedAt: serverTimestamp(),
            });
            showToast('SOS alert resolved.', 'success');
          }}
        />
      )}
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
