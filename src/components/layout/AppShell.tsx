import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, useMotionValue } from 'framer-motion';
import {
  House,
  MagnifyingGlass,
  CalendarCheck,
  ChatCircleDots,
  UserCircle,
  Bell,
  Newspaper,
  ArrowLeft,
  WifiSlash,
  ShieldCheck,
  Siren,
} from '@phosphor-icons/react';
import { BRAND_NAME, LOGO_URL } from '../../constants/config';
import type { AppTab, SubPage } from '../../types';
import { computeFloatingSosPlacement } from '../../utils/logic';
import { HoldToConfirm } from '../glass/SpecialButtons';

interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  subPage: SubPage;
  subPageTitle?: string;
  onBack: () => void;
  unreadCount: number;
  onOpenNotifications: () => void;
  hasNewCityPosts: boolean;
  onOpenPosts: () => void;
  onTriggerSos: () => void;
  onShortTapSos: () => void;
  enlargeSos?: boolean;
  hideFloatingSos?: boolean;
  isOffline: boolean;
  adminSosCount?: number;
  onOpenAdminSos?: () => void;
  bannerSlot?: React.ReactNode;
  children: React.ReactNode;
}

const TABS: Array<{ id: AppTab; label: string; icon: React.ComponentType<{ size?: number; weight?: 'duotone' | 'fill' | 'regular' }> }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'search', label: 'Search', icon: MagnifyingGlass },
  { id: 'bookings', label: 'Bookings', icon: CalendarCheck },
  { id: 'chat', label: 'Chat', icon: ChatCircleDots },
  { id: 'profile', label: 'Profile', icon: UserCircle },
];

export const SOS_OFFSET_STORAGE_KEY = 'vp_sos_y';

function readSafeAreaBottomPx(): number {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return 0;
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--vp-sab').trim();
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
  } catch {
    return 0;
  }
}

export const AppShell: React.FC<AppShellProps> = ({
  activeTab,
  onSelectTab,
  subPage,
  subPageTitle,
  onBack,
  unreadCount,
  onOpenNotifications,
  hasNewCityPosts,
  onOpenPosts,
  onTriggerSos,
  onShortTapSos,
  enlargeSos = false,
  hideFloatingSos = false,
  isOffline,
  adminSosCount = 0,
  onOpenAdminSos,
  bannerSlot,
  children,
}) => {
  const isAdminView = Boolean(subPage && subPage.startsWith('admin_'));
  const navRef = useRef<HTMLElement | null>(null);
  const profileTabRef = useRef<HTMLButtonElement | null>(null);

  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 412,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [safeAreaBottom, setSafeAreaBottom] = useState<number>(() => readSafeAreaBottomPx());
  const [keyboardInset, setKeyboardInset] = useState<number>(0);
  const [measuredMetrics, setMeasuredMetrics] = useState<{
    tabBarTopPx: number | null;
    profileCenterX: number | null;
    avoidBarTopPx: number | null;
  }>({ tabBarTopPx: null, profileCenterX: null, avoidBarTopPx: null });

  const [sosOffsetY, setSosOffsetY] = useState<number>(() => {
    try {
      // Remove any legacy Posts-specific key if present so one rule applies everywhere
      localStorage.removeItem('vp_sos_y_posts');
      const saved = localStorage.getItem(SOS_OFFSET_STORAGE_KEY);
      const n = saved ? Number(saved) : 0;
      return Number.isFinite(n) && n < 0 ? Math.round(n) : 0;
    } catch {
      return 0;
    }
  });

  const measureLayout = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewportSize((prev) => (prev.w === vw && prev.h === vh ? prev : { w: vw, h: vh }));
    setSafeAreaBottom(readSafeAreaBottomPx());

    const vv = window.visualViewport;
    const kb = vv ? Math.max(0, Math.round(vh - (vv.height + vv.offsetTop))) : 0;
    const activeKb = kb > 80 ? kb : 0;
    setKeyboardInset((prev) => (prev === activeKb ? prev : activeKb));

    let tabBarTopPx: number | null = null;
    let profileCenterX: number | null = null;
    if (navRef.current) {
      const navRect = navRef.current.getBoundingClientRect();
      if (navRect.height > 0) {
        tabBarTopPx = Math.round(navRect.top);
      }
    }
    if (profileTabRef.current) {
      const pRect = profileTabRef.current.getBoundingClientRect();
      if (pRect.width > 0) {
        profileCenterX = Math.round(pRect.left + pRect.width / 2);
      }
    }

    // Lift SOS automatically above any visible sticky bottom bar, modal CTA, or comment box
    let avoidBarTopPx: number | null = null;
    const avoidEls = document.querySelectorAll('[data-sos-avoid="bottom-bar"]');
    const sosRadiusHalf = enlargeSos ? 32 : 28;
    const targetCenterX =
      profileCenterX ??
      vw - ((vw - Math.min(Math.max(240, vw - 24), 448)) / 2 + 6 + (Math.min(Math.max(240, vw - 24), 448) - 12) / 10);
    const sosLeft = targetCenterX - sosRadiusHalf;
    const sosRight = targetCenterX + sosRadiusHalf;

    avoidEls.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      // Check bottom-half sticky/footer controls that overlap SOS horizontally or span wide footers
      const overlapsHoriz = r.right > sosLeft - 6 && r.left < sosRight + 6;
      const inLowerZone = r.top >= vh * 0.42 && r.bottom <= vh + 24 && r.height < 220;
      if (overlapsHoriz && inLowerZone) {
        avoidBarTopPx = avoidBarTopPx === null ? Math.round(r.top) : Math.min(avoidBarTopPx, Math.round(r.top));
      }
    });

    setMeasuredMetrics((prev) =>
      prev.tabBarTopPx === tabBarTopPx &&
      prev.profileCenterX === profileCenterX &&
      prev.avoidBarTopPx === avoidBarTopPx
        ? prev
        : { tabBarTopPx, profileCenterX, avoidBarTopPx }
    );
  }, [enlargeSos]);

  useEffect(() => {
    measureLayout();
    const onResize = () => measureLayout();
    const onScroll = () => measureLayout();
    const onResetSos = () => setSosOffsetY(0);

    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('vp:sos-position-reset', onResetSos);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', onResize);
    vv?.addEventListener('scroll', onResize);

    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            requestAnimationFrame(measureLayout);
          })
        : null;
    if (observer && document.body) {
      observer.observe(document.body, { childList: true, subtree: true, attributes: false });
    }

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('vp:sos-position-reset', onResetSos);
      vv?.removeEventListener('resize', onResize);
      vv?.removeEventListener('scroll', onResize);
      observer?.disconnect();
    };
  }, [measureLayout, subPage, activeTab]);

  useEffect(() => {
    try {
      if (sosOffsetY === 0) {
        localStorage.removeItem(SOS_OFFSET_STORAGE_KEY);
      } else {
        localStorage.setItem(SOS_OFFSET_STORAGE_KEY, String(sosOffsetY));
      }
    } catch {
      // ignore
    }
  }, [sosOffsetY]);

  const sosPlacement = computeFloatingSosPlacement({
    viewportWidth: viewportSize.w,
    viewportHeight: viewportSize.h,
    enlarged: enlargeSos,
    savedOffsetY: sosOffsetY,
    safeAreaBottom,
    keyboardInset,
    avoidBarTopPx: measuredMetrics.avoidBarTopPx,
    tabBarTopPx: measuredMetrics.tabBarTopPx,
    profileCenterX: measuredMetrics.profileCenterX,
  });

  const sosDragY = useMotionValue(sosPlacement.offsetY);

  useEffect(() => {
    sosDragY.set(sosPlacement.offsetY);
  }, [sosPlacement.offsetY, sosDragY]);

  return (
    <div className="relative z-10 min-h-screen flex flex-col">
      {/* Floating glass header */}
      <header className="sticky top-0 z-30 px-4 pt-3 pb-2">
        <div
          className={`max-w-6xl mx-auto h-14 px-3 rounded-full liquid-glass-strong ${
            isAdminView ? 'admin-rim' : 'liquid-rim'
          } flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {subPage ? (
              <button
                type="button"
                onClick={onBack}
                aria-label="Go back"
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/40 dark:bg-white/10 border border-white/50 dark:border-white/20 flex items-center justify-center text-slate-900 dark:text-white glass-focus cursor-pointer shrink-0 active:scale-95 transition-transform"
              >
                <ArrowLeft size={20} weight="bold" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSelectTab('home')}
                aria-label="Go to VeloPal home"
                className="flex items-center gap-2 glass-focus rounded-full min-[360px]:pr-2 cursor-pointer shrink-0"
              >
                <span className="w-9 h-9 rounded-[11px] bg-white p-0.5 shadow-sm overflow-hidden flex items-center justify-center shrink-0">
                  <img
                    src={LOGO_URL}
                    alt={`${BRAND_NAME} logo`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </span>
                <span className="hidden min-[360px]:inline text-base font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  {BRAND_NAME}
                </span>
              </button>
            )}
            {subPage && subPageTitle && (
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <h1 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  {subPageTitle}
                </h1>
                {isAdminView && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold tracking-wide bg-gradient-to-r from-indigo-500/25 to-cyan-400/25 text-indigo-900 dark:text-cyan-200 border border-cyan-300/45 shrink-0">
                    <ShieldCheck size={12} weight="duotone" />
                    Admin
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAdminView && onOpenAdminSos && (
              <button
                type="button"
                onClick={onOpenAdminSos}
                aria-label={`SOS status: ${adminSosCount > 0 ? `${adminSosCount} active` : 'All clear'}`}
                className={`h-11 min-h-[44px] px-2.5 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer glass-focus active:scale-95 transition-transform border whitespace-nowrap ${
                  adminSosCount > 0
                    ? 'bg-red-500/30 border-red-300/70 text-red-950 dark:text-red-100 shadow-[0_0_18px_rgba(239,68,68,0.55)]'
                    : 'bg-emerald-500/20 border-emerald-400/45 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                <Siren size={15} weight="duotone" />
                <span className="hidden min-[360px]:inline tabular-nums">
                  {adminSosCount > 0 ? `${adminSosCount} SOS` : 'Clear'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
              className="relative w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/40 dark:bg-white/10 border border-white/50 dark:border-white/20 flex items-center justify-center text-slate-900 dark:text-white glass-focus cursor-pointer active:scale-95 transition-transform shrink-0"
            >
              <Bell size={20} weight="duotone" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-md tabular-nums">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              data-testid="header-posts-button"
              onClick={onOpenPosts}
              aria-label={hasNewCityPosts ? 'Posts, new posts in your city' : 'Posts'}
              className={`relative w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border flex items-center justify-center glass-focus cursor-pointer active:scale-95 transition-transform shrink-0 ${
                subPage === 'posts'
                  ? 'bg-white/85 dark:bg-white/20 border-white/70 text-slate-950 dark:text-white shadow-sm'
                  : 'bg-white/40 dark:bg-white/10 border-white/50 dark:border-white/20 text-slate-900 dark:text-white'
              }`}
            >
              <Newspaper size={20} weight="duotone" />
              {hasNewCityPosts && (
                <span
                  data-testid="posts-new-dot"
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-cyan-400 ring-2 ring-white/90 dark:ring-slate-900 shadow-sm"
                />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Offline indicator */}
      {isOffline && (
        <div className="px-4 pt-1 max-w-6xl mx-auto w-full">
          <div className="rounded-2xl bg-amber-500/20 border border-amber-400/50 px-4 py-2 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-2">
            <WifiSlash size={16} weight="duotone" />
            Offline mode — changes will queue until connection returns.
          </div>
        </div>
      )}

      {/* Optional top banner (e.g. Admin SOS alert banner or missing env warnings) */}
      {bannerSlot && <div className="px-4 pt-2 max-w-6xl mx-auto w-full">{bannerSlot}</div>}

      {/* Main scrollable content with generous safe clearance above tab bar + floating SOS */}
      <main
        className="flex-1 w-full max-w-6xl mx-auto px-4 pt-4"
        style={{ paddingBottom: 'calc(156px + env(safe-area-inset-bottom, 0px))' }}
      >
        {children}
      </main>

      {/* Unified draggable SOS button — aligned above Profile tab (12px above tab bar, auto-lifts over sticky bars & keyboard) */}
      {!hideFloatingSos && (
        <motion.div
          data-testid="floating-sos-button"
          drag="y"
          dragConstraints={{ top: sosPlacement.minOffset, bottom: sosPlacement.maxOffset }}
          dragElastic={0.08}
          dragMomentum={false}
          onDragEnd={() => {
            const clamped = Math.max(
              sosPlacement.minOffset,
              Math.min(sosPlacement.maxOffset, Math.round(sosDragY.get()))
            );
            sosDragY.set(clamped);
            setSosOffsetY(clamped);
          }}
          style={{
            top: sosPlacement.anchorTop,
            right: sosPlacement.rightPx,
            y: sosDragY,
            transition: 'top 250ms cubic-bezier(0.22, 1, 0.36, 1), right 250ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="fixed z-[85]"
          aria-label="Draggable SOS button"
        >
          <HoldToConfirm
            variant="circle"
            enlarged={enlargeSos}
            label={
              enlargeSos
                ? 'SOS — Active booking or trip, hold 2 seconds to send emergency SOS'
                : 'Hold 2 seconds to send emergency SOS'
            }
            onConfirm={onTriggerSos}
            onShortTap={onShortTapSos}
          />
        </motion.div>
      )}

      {/* Floating clear-glass capsule tab bar */}
      {!subPage && (
        <nav
          ref={navRef}
          data-testid="bottom-tab-bar"
          aria-label="Primary navigation"
          style={{ bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}
          className="fixed left-1/2 -translate-x-1/2 z-30 w-[calc(100%-24px)] max-w-md"
        >
          <div className="liquid-glass-strong liquid-rim rounded-full p-1.5 grid grid-cols-5 items-center shadow-2xl">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={tab.id === 'profile' ? profileTabRef : undefined}
                  data-testid={`tab-${tab.id}`}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  aria-label={tab.label}
                  aria-current={active ? 'page' : undefined}
                  className={`relative h-12 rounded-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold glass-focus cursor-pointer transition-colors ${
                    active ? 'text-slate-950 dark:text-white' : 'text-slate-700 dark:text-white/65'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="vp-tab-lens"
                      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                      className="absolute inset-0 rounded-full bg-white/85 dark:bg-white/20 border border-white/60 dark:border-white/30 shadow-md -z-10"
                    />
                  )}
                  <Icon size={20} weight={active ? 'duotone' : 'regular'} />
                  <span className="leading-none">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
