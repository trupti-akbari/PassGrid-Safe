import React, { createContext, useState, useEffect, useCallback } from 'react';
import { toast } from 'react-toastify';
import { apiUrl } from '../utils/api';

export const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  // Proactively purge any older persistent localStorage auth keys or legacy plaintext Master PINs
  try {
    localStorage.removeItem('passgrid_token');
    localStorage.removeItem('passgrid_user');
    localStorage.removeItem('passgrid_accounts');
    localStorage.removeItem('passgrid_active_account_id');
    localStorage.removeItem('passfort_master_pin');
    sessionStorage.removeItem('passfort_master_pin');
  } catch {
    // ignore
  }

  // 1. Initialize Accounts from sessionStorage (destroyed automatically when browser/tab closes)
  const [accounts, setAccounts] = useState(() => {
    try {
      const raw = sessionStorage.getItem('passgrid_accounts');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore parse error
    }
    return [];
  });

  // 2. Initialize Active Account ID from sessionStorage
  const [activeAccountId, setActiveAccountId] = useState(() => {
    try {
      const savedId = sessionStorage.getItem('passgrid_active_account_id');
      const raw = sessionStorage.getItem('passgrid_accounts');
      const list = raw ? JSON.parse(raw) : [];
      if (savedId && list.some((a) => a.id === savedId)) {
        return savedId;
      }
      return list[0]?.id || null;
    } catch {
      return null;
    }
  });

  // If no session token in sessionStorage, we are not loading anything: start instantly on login screen
  const [isLoading, setIsLoading] = useState(() => {
    try {
      const raw = sessionStorage.getItem('passgrid_accounts');
      const list = raw ? JSON.parse(raw) : [];
      return list.length > 0;
    } catch {
      return false;
    }
  });

  // Active account derived from accounts and activeAccountId
  const activeAccount = accounts.find((a) => a.id === activeAccountId) || accounts[0] || null;
  const token = activeAccount ? activeAccount.token : null;
  const user = activeAccount
    ? {
        id: activeAccount.id,
        email: activeAccount.email,
        hasMasterKey: Boolean(activeAccount.hasMasterKey && activeAccount.masterKeyVerifier),
        masterKeyVerifier: activeAccount.masterKeyVerifier || null,
      }
    : null;
  const isAuthenticated = Boolean(token && user);

  // Helper to persist accounts array to sessionStorage (NEVER stores any Master Key or CryptoKey)
  const persistAccounts = useCallback((newAccounts, newActiveId) => {
    setAccounts(newAccounts);
    sessionStorage.setItem('passgrid_accounts', JSON.stringify(newAccounts));

    if (newActiveId) {
      setActiveAccountId(newActiveId);
      sessionStorage.setItem('passgrid_active_account_id', newActiveId);

      const target = newAccounts.find((a) => a.id === newActiveId);
      if (target) {
        sessionStorage.setItem('passgrid_token', target.token);
        sessionStorage.setItem(
          'passgrid_user',
          JSON.stringify({
            id: target.id,
            email: target.email,
            hasMasterKey: Boolean(target.hasMasterKey),
          })
        );
      }
    } else if (newAccounts.length === 0) {
      setActiveAccountId(null);
      sessionStorage.removeItem('passgrid_active_account_id');
      sessionStorage.removeItem('passgrid_token');
      sessionStorage.removeItem('passgrid_user');
      sessionStorage.removeItem('passgrid_accounts');
    }
  }, []);

  // Verify stored session token on initial load and sync latest masterKeyVerifier metadata
  useEffect(() => {
    const verifyInitialSession = async () => {
      if (!token) {
        setIsLoading(false);
        return;
      }

      try {
        const res = await fetch(apiUrl('/api/auth/me'), {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!res.ok) {
          console.warn('Active session token invalid or expired. Resetting session.');
          const remaining = accounts.filter((a) => a.id !== activeAccountId);
          persistAccounts(remaining, remaining[0]?.id || null);
        } else {
          const data = await res.json();
          if (data?.user) {
            setAccounts((prev) => {
              const next = prev.map((acc) =>
                acc.id === data.user.id
                  ? {
                      ...acc,
                      hasMasterKey: Boolean(data.user.hasMasterKey),
                      masterKeyVerifier: data.user.masterKeyVerifier || null,
                    }
                  : acc
              );
              sessionStorage.setItem('passgrid_accounts', JSON.stringify(next));
              return next;
            });
          }
        }
      } catch (err) {
        console.warn('Network notice verifying auth session:', err.message);
      } finally {
        setIsLoading(false);
      }
    };

    verifyInitialSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, activeAccountId]);

  // Update active user's Master Key verifier metadata in session state
  const updateUserMasterKeyVerifier = useCallback(
    (masterKeyVerifier) => {
      if (!activeAccountId) return;
      const updated = accounts.map((acc) =>
        acc.id === activeAccountId
          ? {
              ...acc,
              hasMasterKey: Boolean(masterKeyVerifier),
              masterKeyVerifier: masterKeyVerifier || null,
            }
          : acc
      );
      persistAccounts(updated, activeAccountId);
    },
    [accounts, activeAccountId, persistAccounts]
  );

  // -------------------------------------------------------------
  // Switch Account
  // -------------------------------------------------------------
  const switchAccount = useCallback(
    (accountId) => {
      const target = accounts.find((a) => a.id === accountId);
      if (!target) {
        toast.error('Selected account session not found.', { theme: 'light' });
        return;
      }

      if (target.id === activeAccountId) return;

      setActiveAccountId(target.id);
      sessionStorage.setItem('passgrid_active_account_id', target.id);
      sessionStorage.setItem('passgrid_token', target.token);
      sessionStorage.setItem(
        'passgrid_user',
        JSON.stringify({ id: target.id, email: target.email, hasMasterKey: Boolean(target.hasMasterKey) })
      );

      toast.info(`Switched to ${target.email}. Enter Master Key to unlock.`, { theme: 'light', autoClose: 2000 });
    },
    [accounts, activeAccountId]
  );

  // -------------------------------------------------------------
  // Add Account (Login to secondary account without logging out)
  // -------------------------------------------------------------
  const addAccount = useCallback(
    async (email, password) => {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Authentication failed. Please verify credentials.');
      }

      const newAccount = {
        id: data.user.id,
        email: data.user.email,
        hasMasterKey: Boolean(data.user.hasMasterKey),
        masterKeyVerifier: data.user.masterKeyVerifier || null,
        token: data.token,
      };

      const existingIndex = accounts.findIndex(
        (a) => a.id === newAccount.id || a.email.toLowerCase() === newAccount.email.toLowerCase()
      );

      let updatedAccounts;
      if (existingIndex >= 0) {
        updatedAccounts = [...accounts];
        updatedAccounts[existingIndex] = newAccount;
      } else {
        updatedAccounts = [...accounts, newAccount];
      }

      persistAccounts(updatedAccounts, newAccount.id);
      toast.success(`Authenticated ${newAccount.email}`, { theme: 'light' });
      return data.user;
    },
    [accounts, persistAccounts]
  );

  // -------------------------------------------------------------
  // Create and Add Account (Signup new secondary account)
  // -------------------------------------------------------------
  const createAndAddAccount = useCallback(
    async (email, password) => {
      const res = await fetch(apiUrl('/api/auth/signup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to create account.');
      }

      const newAccount = {
        id: data.user.id,
        email: data.user.email,
        hasMasterKey: Boolean(data.user.hasMasterKey),
        masterKeyVerifier: data.user.masterKeyVerifier || null,
        token: data.token,
      };

      const updatedAccounts = [...accounts, newAccount];
      persistAccounts(updatedAccounts, newAccount.id);
      toast.success(`Account created: ${newAccount.email}`, { theme: 'light' });
      return data.user;
    },
    [accounts, persistAccounts]
  );

  // -------------------------------------------------------------
  // Remove Single Account Session
  // -------------------------------------------------------------
  const removeAccount = useCallback(
    (accountId) => {
      const target = accounts.find((a) => a.id === accountId);
      const remaining = accounts.filter((a) => a.id !== accountId);

      if (activeAccountId === accountId) {
        if (remaining.length > 0) {
          persistAccounts(remaining, remaining[0].id);
          toast.info(`Closed session for ${target?.email || 'account'}. Switched to ${remaining[0].email}`, {
            theme: 'light',
          });
        } else {
          persistAccounts([], null);
          sessionStorage.clear();
          toast.info('Signed out. Vault encryption keys cleared.', { theme: 'light' });
        }
      } else {
        persistAccounts(remaining, activeAccountId);
        toast.info(`Removed ${target?.email || 'account'} from session list.`, { theme: 'light' });
      }
    },
    [accounts, activeAccountId, persistAccounts]
  );

  // -------------------------------------------------------------
  // Sign Out of All Accounts / Complete Safe Lock
  // -------------------------------------------------------------
  const logoutAll = useCallback(() => {
    persistAccounts([], null);
    sessionStorage.clear();
    toast.info('Signed out. Encryption keys cleared from memory.', { theme: 'light' });
  }, [persistAccounts]);

  const logout = useCallback(() => {
    if (activeAccountId && accounts.length > 1) {
      removeAccount(activeAccountId);
    } else {
      logoutAll();
    }
  }, [activeAccountId, accounts.length, removeAccount, logoutAll]);

  const login = useCallback(
    async (email, password) => {
      return await addAccount(email, password);
    },
    [addAccount]
  );

  const signup = useCallback(
    async (email, password) => {
      return await createAndAddAccount(email, password);
    },
    [createAndAddAccount]
  );

  // -------------------------------------------------------------
  // Authenticated Fetch Helper
  // -------------------------------------------------------------
  const authFetch = useCallback(
    async (url, options = {}) => {
      const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch(url, { ...options, headers });

      if (res.status === 401) {
        if (activeAccountId) {
          removeAccount(activeAccountId);
        }
        throw new Error('Your session has expired. Please sign in again.');
      }

      return res;
    },
    [token, activeAccountId, removeAccount]
  );

  const value = {
    user,
    token,
    isAuthenticated,
    isLoading,
    accounts,
    activeAccountId,
    switchAccount,
    addAccount,
    createAndAddAccount,
    removeAccount,
    updateUserMasterKeyVerifier,
    login,
    signup,
    logout,
    logoutAll,
    authFetch,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export default AuthProvider;
