import React from 'react';
import { LogOut, Menu, Monitor, Moon, Sun, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ThemeMode, useTheme } from '../context/ThemeContext';
import { BrandLogo } from './BrandLogo';
import { NAV_ITEMS, NavPage } from './Sidebar';

interface TopBarProps {
  currentPage: NavPage;
  onOpenMobileMenu: () => void;
  onRequestAuthModal: () => void;
}

export function TopBar({ currentPage, onOpenMobileMenu, onRequestAuthModal }: TopBarProps) {
  const { user, profile, isGuestDemo, logout } = useAuth();
  const { themeMode, setThemeMode } = useTheme();
  const pageTitle = NAV_ITEMS.find((i) => i.id === currentPage)?.label || 'Dashboard';

  const displayIdentity = user
    ? profile?.displayName || user.displayName || user.email || 'Authenticated User'
    : isGuestDemo
    ? 'Guest Demo Mode'
    : 'Not Signed In';

  return (
    <header className="h-16 shrink-0 border-b border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] px-4 lg:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open menu"
          className="lg:hidden p-2 rounded-lg text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="lg:hidden">
          <BrandLogo size="sm" showText={false} />
        </div>

        <h1 className="text-base sm:text-lg font-semibold text-[#0F172A] dark:text-[#F8FAFC] truncate">
          {pageTitle}
        </h1>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {/* Theme Selector */}
        <div
          className="flex items-center p-1 rounded-lg bg-[#F1F5F9] dark:bg-[#202631] border border-[#E2E8F0] dark:border-[#333B49]"
          role="group"
          aria-label="Theme selection"
        >
          {(
            [
              { id: 'light', icon: Sun, label: 'Light' },
              { id: 'dark', icon: Moon, label: 'Dark' },
              { id: 'system', icon: Monitor, label: 'System' },
            ] as Array<{ id: ThemeMode; icon: React.ComponentType<{ className?: string }>; label: string }>
          ).map((opt) => {
            const Icon = opt.icon;
            const active = themeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setThemeMode(opt.id)}
                title={`${opt.label} theme`}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#FFFFFF] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC] shadow-xs'
                    : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-[#F8FAFC]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* User Profile & Sign Out */}
        <div className="hidden md:flex items-center gap-2 text-xs text-[#475569] dark:text-[#CBD5E1] pl-2 border-l border-[#E2E8F0] dark:border-[#333B49]">
          <UserCheck className="w-4 h-4 text-[#059669] dark:text-[#34D399] shrink-0" />
          <span className="max-w-[160px] truncate font-medium text-[#0F172A] dark:text-[#F8FAFC]">
            {displayIdentity}
          </span>
        </div>

        {user ? (
          <button
            type="button"
            onClick={() => logout()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F1F5F9] dark:hover:bg-[#202631] whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onRequestAuthModal}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A] hover:opacity-90 whitespace-nowrap shrink-0"
          >
            Sign in
          </button>
        )}
      </div>
    </header>
  );
}
