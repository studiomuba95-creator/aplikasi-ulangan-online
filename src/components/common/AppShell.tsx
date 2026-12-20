import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  ChevronDown,
  ChevronRight,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { UserAccount } from '../../types/cbt';
import { getRoleLabel } from '../../utils/cbt';
import { BrandLogo } from './BrandLogo';

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badgeCount?: number;
}

export interface ShellNotification {
  id: string;
  title: string;
  detail: string;
  tone: 'info' | 'warning' | 'danger' | 'success';
  targetNavId?: string;
}

interface AppShellProps {
  user: UserAccount;
  classNameLabel?: string | null;
  navItems: NavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  pageTitle: string;
  pageSubtitle?: string;
  greetingTitle?: string;
  notifications?: ShellNotification[];
  profileNavId?: string;
  headerAction?: ReactNode;
  onLogout: () => void;
  children: ReactNode;
}

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AppShell({
  user,
  classNameLabel,
  navItems,
  activeNavId,
  onSelectNav,
  pageTitle,
  pageSubtitle,
  greetingTitle,
  notifications = [],
  profileNavId,
  headerAction,
  onLogout,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement | null>(null);
  const accountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (accountRef.current && !accountRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const now = new Date();
  const dateLabel = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(now);
  const weekdayLabel = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
  }).format(now);

  const activeNav = navItems.find((item) => item.id === activeNavId);
  const initials = getUserInitials(user.fullName);

  const renderSidebar = (isMobileDrawer: boolean) => {
    const isCompact = !isMobileDrawer && collapsed;
    return (
      <div className="flex h-full flex-col justify-between bg-[#102A56] text-white">
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Brand Header */}
          <div
            className={`flex h-16 items-center border-b border-white/10 ${
              isCompact ? 'justify-center px-2' : 'justify-between px-4'
            }`}
          >
            <BrandLogo variant="dark" compact={isCompact} />

            {isMobileDrawer ? (
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Tutup menu"
              >
                <X className="h-5 w-5" />
              </button>
            ) : (
              !isCompact && (
                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                  title="Perkecil sidebar"
                  aria-label="Perkecil sidebar"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              )
            )}
          </div>

          {isCompact && (
            <div className="flex justify-center border-b border-white/10 py-2">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                title="Perluas sidebar"
                aria-label="Perluas sidebar"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Nav Links */}
          <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Navigasi utama">
            {navItems.map((item) => {
              const active = item.id === activeNavId;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={isCompact ? item.label : undefined}
                  onClick={() => {
                    onSelectNav(item.id);
                    setMobileOpen(false);
                  }}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 whitespace-nowrap ${
                    isCompact ? 'justify-center px-2' : 'justify-between'
                  } ${
                    active
                      ? 'bg-[#2563EB] text-white shadow-sm shadow-[#2563EB]/30'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className={`shrink-0 ${active ? 'text-white' : 'text-[#38BDF8]'}`}>
                      {item.icon}
                    </span>
                    {!isCompact && <span className="truncate">{item.label}</span>}
                  </span>
                  {!isCompact && typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-[#DC2626] text-white'
                      }`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom User Summary & Logout */}
        <div className="border-t border-white/10 p-3">
          {!isCompact && (
            <div className="mb-3 rounded-xl bg-white/5 px-3 py-2.5">
              <p className="truncate text-xs font-semibold text-white">{user.fullName}</p>
              <p className="truncate text-[11px] text-slate-300">
                <span>{getRoleLabel(user.role)}</span>
                {classNameLabel && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span>{classNameLabel}</span>
                  </>
                )}
              </p>
              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400 tabular-nums">
                {user.identityNumber}
              </p>
            </div>
          )}
          <button
            type="button"
            title={isCompact ? 'Keluar' : undefined}
            onClick={onLogout}
            className={`flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/15 hover:text-white whitespace-nowrap ${
              isCompact ? 'px-2' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!isCompact && <span>Keluar</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F4F7FC] text-[#172B4D] lg:flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block transition-[width] duration-200 print:hidden ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-64'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden print:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-[#102A56]/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] shadow-2xl">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div
        className={`flex min-h-screen min-w-0 flex-1 flex-col transition-[padding] duration-200 print:pl-0 ${
          collapsed ? 'lg:pl-[76px]' : 'lg:pl-64'
        }`}
      >
        {/* Top Header */}
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur-xs sm:px-6 lg:px-8 print:hidden">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            {/* Left: Mobile Menu + Breadcrumb & Greeting/Title */}
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#172B4D] hover:bg-slate-50 lg:hidden"
                aria-label="Buka menu navigasi"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="min-w-0">
                <nav
                  className="flex items-center gap-1 text-[11px] font-medium text-[#64748B]"
                  aria-label="Breadcrumb"
                >
                  <span className="truncate">CendekiaCBT</span>
                  <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
                  <span className="truncate">{getRoleLabel(user.role)}</span>
                  {activeNav && (
                    <>
                      <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
                      <span className="truncate font-semibold text-[#2563EB]">{activeNav.label}</span>
                    </>
                  )}
                </nav>
                <h1 className="truncate text-base font-bold tracking-tight text-[#102A56] sm:text-lg">
                  {greetingTitle && activeNavId === navItems[0]?.id ? greetingTitle : pageTitle}
                </h1>
                {pageSubtitle && (
                  <p className="hidden truncate text-xs text-[#64748B] md:block">{pageSubtitle}</p>
                )}
              </div>
            </div>

            {/* Right: Optional Action + Date + Notifications + Account Menu */}
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {headerAction && <div className="hidden sm:block">{headerAction}</div>}

              {/* Date Display */}
              <div className="hidden items-center gap-2 rounded-xl border border-slate-200/80 bg-[#F4F7FC] px-3 py-1.5 text-xs md:flex">
                <Calendar className="h-4 w-4 shrink-0 text-[#2563EB]" />
                <div className="leading-tight tabular-nums">
                  <p className="font-semibold text-[#172B4D]">{dateLabel}</p>
                  <p className="text-[11px] text-[#64748B]">{weekdayLabel}</p>
                </div>
              </div>

              {/* Notifications Dropdown */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((prev) => !prev);
                    setAccountMenuOpen(false);
                  }}
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#172B4D] transition-colors hover:bg-slate-50"
                  aria-label="Lihat notifikasi"
                >
                  <Bell className="h-4 w-4" />
                  {notifications.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                      {notifications.length > 9 ? '9+' : notifications.length}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="cbt-animate-in absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-[#102A56]/10">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <span className="text-xs font-bold text-[#102A56]">Notifikasi Sistem</span>
                      <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                        {notifications.length} item
                      </span>
                    </div>
                    <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-[#64748B]">
                          Semua berjalan normal. Tidak ada pemberitahuan mendesak.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (n.targetNavId) onSelectNav(n.targetNavId);
                              setNotifOpen(false);
                            }}
                            className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-[#F4F7FC]"
                          >
                            <span
                              className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                                n.tone === 'danger'
                                  ? 'bg-[#DC2626]'
                                  : n.tone === 'warning'
                                    ? 'bg-[#F59E0B]'
                                    : n.tone === 'success'
                                      ? 'bg-[#16A34A]'
                                      : 'bg-[#2563EB]'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-[#172B4D]">{n.title}</p>
                              <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748B]">
                                {n.detail}
                              </p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Account Menu */}
              <div className="relative" ref={accountRef}>
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen((prev) => !prev);
                    setNotifOpen(false);
                  }}
                  className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white py-1 pr-2.5 pl-1.5 transition-colors hover:bg-slate-50"
                  aria-label="Menu akun pengguna"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#102A56] font-mono text-xs font-bold text-white">
                    {initials}
                  </div>
                  <div className="hidden text-left sm:block">
                    <p className="max-w-32 truncate text-xs font-semibold text-[#172B4D]">
                      {user.fullName}
                    </p>
                    <p className="text-[10px] text-[#64748B]">{getRoleLabel(user.role)}</p>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                </button>

                {accountMenuOpen && (
                  <div className="cbt-animate-in absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-[#102A56]/10">
                    <div className="border-b border-slate-100 px-4 py-3">
                      <p className="truncate text-sm font-bold text-[#172B4D]">{user.fullName}</p>
                      {user.email ? (
                        <p className="truncate text-xs text-[#64748B]">{user.email}</p>
                      ) : null}
                      <p className="mt-1 font-mono text-[11px] text-[#64748B] tabular-nums">
                        {getRoleLabel(user.role)}
                        {classNameLabel ? ` · ${classNameLabel}` : ''} · {user.identityNumber}
                      </p>
                    </div>
                    <div className="p-1.5">
                      {profileNavId && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectNav(profileNavId);
                            setAccountMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#172B4D] transition-colors hover:bg-[#F4F7FC]"
                        >
                          <UserIcon className="h-4 w-4 text-[#2563EB]" />
                          <span>Profil &amp; Pengaturan Akun</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onLogout();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#DC2626] transition-colors hover:bg-red-50"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>Keluar dari Sistem</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-7xl cbt-animate-in">{children}</div>
        </main>
      </div>
    </div>
  );
}
