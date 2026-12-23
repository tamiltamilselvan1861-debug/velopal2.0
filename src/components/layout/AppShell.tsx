import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  House,
  MagnifyingGlass,
  CalendarCheck,
  ChatCircleDots,
  UserCircle,
  Bell,
  ArrowLeft,
  WifiSlash,
  ShieldCheck,
  Siren,
} from '@phosphor-icons/react';
import { BRAND_NAME, LOGO_URL } from '../../constants/config';
import type { AppTab, SubPage } from '../../types';
import { HoldToConfirm } from '../glass/SpecialButtons';

interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  subPage: SubPage;
  subPageTitle?: string;
  onBack: () => void;
  unreadCount: number;
  onOpenNotifications: () => void;
  onTriggerSos: () => void;
  onShortTapSos: () => void;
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

export const AppShell: React.FC<AppShellProps> = ({
  activeTab,
  onSelectTab,
  subPage,
  subPageTitle,
  onBack,
  unreadCount,
  onOpenNotifications,
  onTriggerSos,
  onShortTapSos,
  isOffline,
  adminSosCount = 0,
  onOpenAdminSos,
  bannerSlot,
  children,
}) => {
  const isAdminView = Boolean(subPage && subPage.startsWith('admin_'));
  const [sosOffsetY, setSosOffsetY] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('vp_sos_y');
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('vp_sos_y', String(sosOffsetY));
    } catch {
      // ignore
    }
  }, [sosOffsetY]);

  return (
    <div className="relative z-10 min-h-screen flex flex-col">
      {/* Floating glass header */}
      <header className="sticky top-0 z-30 px-4 pt-3 pb-2">
        <div
          className={`max-w-6xl mx-auto h-14 px-3 rounded-full liquid-glass-strong ${
            isAdminView ? 'admin-rim' : 'liquid-rim'
          } flex items-center justify-between gap-2.5`}
        >
          <div className="flex items-center gap-2 min-w-0">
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
                className="flex items-center gap-2 glass-focus rounded-full pr-2 cursor-pointer shrink-0"
              >
                <span className="w-9 h-9 rounded-[11px] bg-white p-0.5 shadow-sm overflow-hidden flex items-center justify-center shrink-0">
                  <img
                    src={LOGO_URL}
                    alt={`${BRAND_NAME} logo`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </span>
                <span className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  {BRAND_NAME}
                </span>
              </button>
            )}
            {subPage && subPageTitle && (
              <div className="flex items-center gap-2 min-w-0">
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

          <div className="flex items-center gap-1.5 shrink-0">
            {isAdminView && onOpenAdminSos && (
              <button
                type="button"
                onClick={onOpenAdminSos}
                aria-label={`SOS status: ${adminSosCount > 0 ? `${adminSosCount} active` : 'All clear'}`}
                className={`h-11 min-h-[44px] px-3 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer glass-focus active:scale-95 transition-transform border whitespace-nowrap ${
                  adminSosCount > 0
                    ? 'bg-red-500/30 border-red-300/70 text-red-950 dark:text-red-100 shadow-[0_0_18px_rgba(239,68,68,0.55)]'
                    : 'bg-emerald-500/20 border-emerald-400/45 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                <Siren size={15} weight="duotone" />
                <span className="tabular-nums">{adminSosCount > 0 ? `${adminSosCount} SOS` : 'Clear'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
              className="relative w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/40 dark:bg-white/10 border border-white/50 dark:border-white/20 flex items-center justify-center text-slate-900 dark:text-white glass-focus cursor-pointer active:scale-95 transition-transform"
            >
              <Bell size={20} weight="duotone" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-md tabular-nums">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {!isAdminView && (
              <HoldToConfirm
                variant="circle"
                label="Hold 2 seconds to send SOS"
                onConfirm={onTriggerSos}
                onShortTap={onShortTapSos}
                className="scale-[0.82] -mr-1"
              />
            )}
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

      {/* Main scrollable content with 96px bottom clearance for tab bar */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 pt-4 pb-28">{children}</main>

      {/* Draggable floating edge SOS button */}
      <motion.div
        drag="y"
        dragConstraints={{ top: -240, bottom: 160 }}
        dragElastic={0.08}
        onDragEnd={(_e, info) => {
          setSosOffsetY((prev) => Math.max(-240, Math.min(160, prev + info.offset.y)));
        }}
        style={{ y: sosOffsetY }}
        className="fixed right-3 bottom-24 z-30"
        aria-label="Draggable SOS button"
      >
        <HoldToConfirm
          variant="circle"
          label="Hold 2 seconds to send emergency SOS"
          onConfirm={onTriggerSos}
          onShortTap={onShortTapSos}
        />
      </motion.div>

      {/* Floating clear-glass capsule tab bar */}
      {!subPage && (
        <nav
          aria-label="Primary navigation"
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-24px)] max-w-md"
        >
          <div className="liquid-glass-strong liquid-rim rounded-full p-1.5 grid grid-cols-5 items-center shadow-2xl">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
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
