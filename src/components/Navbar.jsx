import React, { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../utils/api';

const Navbar = ({
  searchQuery = '',
  setSearchQuery = () => {},
  onOpenAddModal = () => {},
  onToggleMobileSidebar = () => {},
  activeTab = 'vault',
  onBack = () => {},
  user = null,
  onLogout = () => {},
}) => {
  const searchInputRef = useRef(null);

  // Stealth Owner Analytics state
  const [tapCount, setTapCount] = useState(0);
  const [showOwnerModal, setShowOwnerModal] = useState(false);
  const [ownerStats, setOwnerStats] = useState(null);
  const [ownerLoading, setOwnerLoading] = useState(false);
  const tapTimerRef = useRef(null);

  const tabTitles = {
    vault: { title: 'Vault', desc: 'Securely manage your encrypted credentials' },
    audit: { title: 'Security Audit', desc: 'Identify vulnerable and duplicated credentials' },
    generator: { title: 'Generator', desc: 'Cryptographically secure password generation' },
    settings: { title: 'Settings', desc: 'Vault security preferences and data migration' },
  };

  const currentTabInfo = tabTitles[activeTab] || tabTitles.vault;

  const fetchOwnerInsights = async () => {
    try {
      setOwnerLoading(true);
      const token = localStorage.getItem('passgrid_token') || sessionStorage.getItem('passgrid_token');
      const res = await fetch(`${API_BASE_URL}/api/owner/insights`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) {
        return;
      }
      const data = await res.json();
      if (data.success) {
        setOwnerStats(data);
        setShowOwnerModal(true);
      }
    } catch {
      // Silently ignore on error to preserve stealth
    } finally {
      setOwnerLoading(false);
    }
  };

  // Secret 5-tap on user avatar
  const handleSecretAvatarTap = () => {
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    const next = tapCount + 1;
    if (next >= 5) {
      setTapCount(0);
      fetchOwnerInsights();
    } else {
      setTapCount(next);
      tapTimerRef.current = setTimeout(() => setTapCount(0), 2000);
    }
  };

  // Global Ctrl+K (Search) & Ctrl+Shift+O (Stealth Owner Drawer)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (activeTab === 'vault' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        fetchOwnerInsights();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab]);

  const formatDateTime = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 w-full bg-white/80 backdrop-blur-md border-b border-slate-200 px-3.5 sm:px-6 py-2.5 sm:py-3 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
          {/* Top Row on Mobile / Left on Desktop */}
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                onClick={onToggleMobileSidebar}
                className="lg:hidden p-2 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors shrink-0"
                aria-label="Open navigation"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>

              {activeTab !== 'vault' && (
                <button
                  onClick={onBack}
                  className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-all shadow-sm cursor-pointer shrink-0"
                  title="Back"
                  aria-label="Back"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 12H5M12 19l-7-7 7-7" />
                  </svg>
                </button>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-sm sm:text-base font-semibold text-slate-900 tracking-tight truncate">
                    {currentTabInfo.title}
                  </h1>
                </div>
                <p className="text-[11px] text-slate-500 hidden sm:block">
                  {currentTabInfo.desc}
                </p>
              </div>
            </div>

            {/* Mobile-only User Avatar (5-Tap Stealth Trigger) & Logout */}
            {user && (
              <div className="flex sm:hidden items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleSecretAvatarTap}
                  className="w-8 h-8 rounded-full bg-emerald-100 border border-emerald-200 text-emerald-700 font-bold flex items-center justify-center text-xs select-none"
                  title={`Signed in as ${user.email}`}
                >
                  {(user.email?.[0] || 'U').toUpperCase()}
                </button>
                <button
                  onClick={onLogout}
                  className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                  title="Log Out"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.8}
                      d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                    />
                  </svg>
                </button>
              </div>
            )}
          </div>

          {/* Right: Search Input + New Item Button + Desktop User Profile/Logout */}
          <div
            className={`items-center gap-2 sm:gap-2.5 justify-end ${
              activeTab === 'vault' ? 'flex' : 'hidden sm:flex'
            }`}
          >
            {activeTab === 'vault' && (
              <>
                <div className="relative flex-1 sm:w-60 lg:w-72">
                  <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                      />
                    </svg>
                  </div>
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search vault..."
                    className="w-full pl-8 pr-8 sm:pr-12 py-2 sm:py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 transition-all"
                  />
                  <div className="absolute inset-y-0 right-0 pr-2 flex items-center pointer-events-none">
                    <kbd className="hidden sm:inline-block text-[10px] text-slate-400 font-mono px-1 py-0.5 rounded bg-white border border-slate-200 shadow-2xs">
                      ⌘K
                    </kbd>
                  </div>
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute inset-y-0 right-2 sm:right-8 pr-1 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer text-xs"
                      title="Clear"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <button
                  onClick={onOpenAddModal}
                  className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors shrink-0 cursor-pointer shadow-xs"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 4v16m8-8H4" />
                  </svg>
                  <span>New Item</span>
                </button>
              </>
            )}

            {/* Desktop User Email Avatar Pill (5-Tap Stealth Trigger) & Logout */}
            {user && (
              <div
                className={`hidden sm:flex items-center gap-2 ${
                  activeTab === 'vault' ? 'pl-2 border-l border-slate-200' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={handleSecretAvatarTap}
                  className="w-7 h-7 rounded-full bg-emerald-100 border border-emerald-200 text-emerald-700 font-bold flex items-center justify-center text-xs select-none cursor-default"
                  title={`Signed in as ${user.email}`}
                >
                  {(user.email?.[0] || 'U').toUpperCase()}
                </button>
                <button
                  onClick={onLogout}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                  title="Log Out"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.8}
                      d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                    />
                  </svg>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Stealth Owner Insights Modal */}
      {showOwnerModal && ownerStats && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-900 text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                  <h2 className="text-xs sm:text-sm font-bold tracking-wide uppercase truncate">
                    Owner Telemetry Console
                  </h2>
                </div>
                <p className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5 truncate">
                  Zero-Knowledge Metadata View • Mode: {ownerStats.mode}
                </p>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  onClick={fetchOwnerInsights}
                  disabled={ownerLoading}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition-colors cursor-pointer"
                >
                  {ownerLoading ? 'Refreshing...' : 'Refresh'}
                </button>
                <button
                  onClick={() => setShowOwnerModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Summary KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 p-4 sm:p-5 bg-slate-50 border-b border-slate-200">
              <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 flex sm:block items-center justify-between">
                <p className="text-[11px] font-medium text-slate-500">Total Users</p>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 sm:mt-1">
                  {ownerStats.summary.totalUsers}
                </p>
              </div>
              <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 flex sm:block items-center justify-between">
                <p className="text-[11px] font-medium text-slate-500">Stored Passwords</p>
                <p className="text-xl sm:text-2xl font-bold text-emerald-600 sm:mt-1">
                  {ownerStats.summary.totalPasswords}
                </p>
              </div>
              <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 flex sm:block items-center justify-between">
                <p className="text-[11px] font-medium text-slate-500">Active (Last 24h)</p>
                <p className="text-xl sm:text-2xl font-bold text-indigo-600 sm:mt-1">
                  {ownerStats.summary.activeLast24h}
                </p>
              </div>
            </div>

            {/* Users Table (Horizontally scrollable on mobile) */}
            <div className="p-4 sm:p-5 overflow-auto">
              <table className="w-full min-w-[480px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                    <th className="pb-2.5">User Email</th>
                    <th className="pb-2.5 text-center">Vault Items</th>
                    <th className="pb-2.5">Joined</th>
                    <th className="pb-2.5">Last Login</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {ownerStats.users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 font-medium text-slate-800 pr-3">{u.email}</td>
                      <td className="py-2.5 text-center">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {u.vaultCount}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-500 text-[11px] whitespace-nowrap pr-3">{formatDateTime(u.createdAt)}</td>
                      <td className="py-2.5 text-slate-600 text-[11px] whitespace-nowrap">{formatDateTime(u.lastLoginAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Navbar;