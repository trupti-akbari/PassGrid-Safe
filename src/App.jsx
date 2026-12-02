import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ToastContainer, toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { v4 as uuidv4 } from 'uuid';

import { useAuth } from './context/useAuth';
import AuthPage from './components/AuthPage';
import Sidebar from './components/Sidebar';
import Navbar from './components/Navbar';
import VaultTab from './components/VaultTab';
import SecurityAuditTab from './components/SecurityAuditTab';
import GeneratorTab from './components/GeneratorTab';
import SettingsTab from './components/SettingsTab';
import LockScreen from './components/LockScreen';

import {
  checkBackendRules,
  performSecurityAudit,
  encryptPayload,
  decryptPayload,
  createMasterKeyVerifier,
  verifyMasterKey,
  isEncryptedRecord,
} from './utils/crypto';
import { apiUrl } from './utils/api';

function App() {
  const {
    user,
    token,
    isAuthenticated,
    isLoading: isAuthLoading,
    logout,
    authFetch,
    updateUserMasterKeyVerifier,
  } = useAuth();

  // 1. Top-Level Architectural State
  const [activeTab, setActiveTab] = useState('vault'); // 'vault' | 'audit' | 'generator' | 'settings'
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Decrypted password data state (ONLY held in React memory while unlocked)
  const [passwords, setPasswords] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  // Modal & Edit State for Vault
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);

  // Mobile sidebar drawer state
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Inactivity Auto-Lock Timeout (seconds; 0 = Never)
  const [inactivityTimeout, setInactivityTimeout] = useState(() => {
    const saved = localStorage.getItem('passfort_inactivity_timeout');
    return saved !== null ? Number(saved) : 300; // default 5 minutes (300s)
  });

  // Non-extractable CryptoKey handles stored ONLY in React memory (never localStorage/sessionStorage)
  const cryptoKeysRef = useRef({
    pbkdf2Key: null,
    aesKey: null,
    verifierSalt: null,
    keyCache: new Map(),
  });

  const clearCryptoKeys = useCallback(() => {
    cryptoKeysRef.current.pbkdf2Key = null;
    cryptoKeysRef.current.aesKey = null;
    cryptoKeysRef.current.verifierSalt = null;
    if (cryptoKeysRef.current.keyCache) {
      cryptoKeysRef.current.keyCache.clear();
    }
  }, []);

  // Wipe keys immediately on tab close / page hide
  useEffect(() => {
    const handleUnload = () => {
      clearCryptoKeys();
      setPasswords([]);
      setIsUnlocked(false);
    };
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
      clearCryptoKeys();
    };
  }, [clearCryptoKeys]);

  // 2. Fetch & Decrypt Passwords from Backend API (only while unlocked with active CryptoKey)
  const loadPasswords = useCallback(async () => {
    if (!token || !cryptoKeysRef.current.pbkdf2Key) return;
    try {
      setIsLoading(true);
      const res = await authFetch(apiUrl('/api/passwords'));
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      const rawList = await res.json();
      if (!Array.isArray(rawList)) {
        setPasswords([]);
        return;
      }

      const pbkdf2Key = cryptoKeysRef.current.pbkdf2Key;
      const keyCache = cryptoKeysRef.current.keyCache;

      const decryptedList = await Promise.all(
        rawList.map(async (raw) => {
          if (isEncryptedRecord(raw)) {
            try {
              const payload = await decryptPayload(raw, pbkdf2Key, keyCache);
              return {
                id: raw.id,
                site: raw.site || '',
                username: raw.username || '',
                password: typeof payload === 'string' ? payload : payload?.password || '',
                notes: typeof payload === 'object' && payload !== null ? payload.notes || '' : '',
                ciphertext: raw.ciphertext,
                iv: raw.iv,
                salt: raw.salt,
                version: raw.version,
                updatedAt: raw.updatedAt,
                isEncrypted: true,
                isLegacyUnencrypted: false,
                decryptionError: false,
              };
            } catch (err) {
              console.error(`Failed to decrypt record ${raw.id}:`, err);
              return {
                id: raw.id,
                site: raw.site || '',
                username: raw.username || '',
                password: '',
                notes: '',
                ciphertext: raw.ciphertext,
                iv: raw.iv,
                salt: raw.salt,
                version: raw.version,
                updatedAt: raw.updatedAt,
                isEncrypted: true,
                isLegacyUnencrypted: false,
                decryptionError: true,
              };
            }
          }

          // Legacy unencrypted record preserved safely for migration
          return {
            id: raw.id,
            site: raw.site || '',
            username: raw.username || '',
            password: raw.password || '',
            notes: raw.notes || '',
            updatedAt: raw.updatedAt,
            isEncrypted: false,
            isLegacyUnencrypted: true,
            decryptionError: false,
          };
        })
      );

      setPasswords(decryptedList);
    } catch (err) {
      console.warn('Backend fetch notice:', err.message);
    } finally {
      setIsLoading(false);
    }
  }, [token, authFetch]);

  // Whenever user signs out or switches account, immediately wipe in-memory keys and lock
  useEffect(() => {
    clearCryptoKeys();
    setPasswords([]);
    setEditingItem(null);
    setIsModalOpen(false);
    setIsUnlocked(false);
  }, [user?.id, isAuthenticated, clearCryptoKeys]);

  // Load and decrypt passwords once unlocked
  useEffect(() => {
    if (isAuthenticated && isUnlocked && cryptoKeysRef.current.pbkdf2Key) {
      loadPasswords();
    }
  }, [isAuthenticated, isUnlocked, loadPasswords]);

  // Master Key Initial Setup (first time for user without masterKeyVerifier)
  const handleSetupMasterKey = useCallback(
    async (newMasterKey) => {
      const { verifier, pbkdf2Key, aesKey, salt } = await createMasterKeyVerifier(newMasterKey);

      const res = await authFetch(apiUrl('/api/auth/master-key-verifier'), {
        method: 'PUT',
        body: JSON.stringify({ masterKeyVerifier: verifier }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save Master Key verifier.');
      }

      updateUserMasterKeyVerifier(data.user.masterKeyVerifier);
      cryptoKeysRef.current = {
        pbkdf2Key,
        aesKey,
        verifierSalt: salt,
        keyCache: new Map([[salt, aesKey]]),
      };
      setIsUnlocked(true);
    },
    [authFetch, updateUserMasterKeyVerifier]
  );

  // Master Key Unlock Verification
  const handleUnlockVault = useCallback(
    async (enteredMasterKey) => {
      if (!user?.masterKeyVerifier) {
        return false;
      }
      const verification = await verifyMasterKey(enteredMasterKey, user.masterKeyVerifier);
      if (!verification.valid) {
        return false;
      }

      cryptoKeysRef.current = {
        pbkdf2Key: verification.pbkdf2Key,
        aesKey: verification.aesKey,
        verifierSalt: verification.salt,
        keyCache: new Map([[verification.salt, verification.aesKey]]),
      };
      setIsUnlocked(true);
      return true;
    },
    [user?.masterKeyVerifier]
  );

  // 3. Encrypt & Save / Update Password via Backend API
  const handleSavePassword = async (formData) => {
    const ruleError = checkBackendRules(formData.password);
    if (ruleError) {
      toast.error(ruleError, { theme: 'light' });
      return false;
    }

    const pbkdf2Key = cryptoKeysRef.current.pbkdf2Key;
    if (!pbkdf2Key) {
      toast.error('Vault is locked. Please unlock with your Master Key.', { theme: 'light' });
      setIsUnlocked(false);
      return false;
    }

    try {
      const itemId = formData.id || uuidv4();
      const site = formData.site.trim();
      const username = formData.username.trim();
      const notes = (formData.notes || '').trim();

      const encryptedEnvelope = await encryptPayload(
        { password: formData.password, notes },
        pbkdf2Key
      );

      const requestPayload = {
        id: itemId,
        site,
        username,
        ...encryptedEnvelope,
      };

      const res = await authFetch(apiUrl('/api/passwords'), {
        method: 'POST',
        body: JSON.stringify(requestPayload),
      });

      const data = await res.json();
      if (!res.ok || (data.success !== undefined && !data.success)) {
        throw new Error(data.message || 'Failed to save encrypted credential');
      }

      const decryptedView = {
        id: itemId,
        site,
        username,
        password: formData.password,
        notes,
        ...encryptedEnvelope,
        updatedAt: data.result?.updatedAt || new Date().toISOString(),
        isEncrypted: true,
        isLegacyUnencrypted: false,
        decryptionError: false,
      };

      setPasswords((prev) => {
        const filtered = prev.filter((item) => item.id !== itemId);
        return [decryptedView, ...filtered];
      });

      toast.success(
        formData.id ? 'Encrypted credential updated' : 'Credential encrypted & saved to safe',
        {
          position: 'top-right',
          autoClose: 2500,
          theme: 'light',
        }
      );
      return true;
    } catch (error) {
      console.error('Save password error:', error);
      toast.error(error.message || 'Failed to save credential to backend.', {
        theme: 'light',
      });
      return false;
    }
  };

  // Migrate a single legacy unencrypted record to AES-256-GCM + PBKDF2
  const handleMigrateItem = async (item) => {
    const pbkdf2Key = cryptoKeysRef.current.pbkdf2Key;
    if (!pbkdf2Key) {
      toast.error('Vault is locked. Unlock before migrating.', { theme: 'light' });
      return false;
    }

    try {
      const encryptedEnvelope = await encryptPayload(
        { password: item.password || '', notes: item.notes || '' },
        pbkdf2Key
      );

      const res = await authFetch(apiUrl(`/api/passwords/${item.id}`), {
        method: 'PUT',
        body: JSON.stringify({
          site: item.site,
          username: item.username,
          ...encryptedEnvelope,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Migration failed');
      }

      setPasswords((prev) =>
        prev.map((p) =>
          p.id === item.id
            ? {
                ...p,
                ...encryptedEnvelope,
                updatedAt: data.result?.updatedAt || new Date().toISOString(),
                isEncrypted: true,
                isLegacyUnencrypted: false,
                decryptionError: false,
              }
            : p
        )
      );

      toast.success(`Migrated "${item.site}" to AES-256-GCM`, { theme: 'light', autoClose: 2000 });
      return true;
    } catch (err) {
      console.error('Migration error:', err);
      toast.error(err.message || 'Failed to migrate record.', { theme: 'light' });
      return false;
    }
  };

  // Migrate all legacy unencrypted records at once
  const handleMigrateAllLegacy = async () => {
    const legacyItems = passwords.filter((p) => !p.isEncrypted);
    if (legacyItems.length === 0) return;

    let migratedCount = 0;
    for (const item of legacyItems) {
      const ok = await handleMigrateItem(item);
      if (ok) migratedCount++;
    }
    if (migratedCount > 0) {
      toast.success(`Migrated ${migratedCount} legacy record(s) to AES-256-GCM`, { theme: 'light' });
    }
  };

  // 4. Delete Password via Backend API
  const handleDeletePassword = async (id) => {
    const shouldDelete = window.confirm('Permanently delete this credential from your safe?');
    if (!shouldDelete) return;

    try {
      setPasswords((prev) => prev.filter((item) => item.id !== id));

      const res = await authFetch(apiUrl(`/api/passwords/${id}`), {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok || (data.success !== undefined && !data.success)) {
        throw new Error(data.message || 'Delete operation failed');
      }

      toast.success('Credential deleted', {
        position: 'top-right',
        autoClose: 2000,
        theme: 'light',
      });
    } catch (err) {
      console.error('Delete error:', err);
      toast.error('Failed to delete credential.', { theme: 'light' });
      loadPasswords();
    }
  };

  // 5. Batch Import & Encrypt Passwords
  const handleImportPasswords = async (importedItems) => {
    const pbkdf2Key = cryptoKeysRef.current.pbkdf2Key;
    if (!pbkdf2Key) {
      throw new Error('Vault is locked. Unlock before importing.');
    }

    let successCount = 0;
    const addedList = [];

    for (const item of importedItems) {
      if (!item.site || !item.username || !item.password) continue;
      if (checkBackendRules(item.password)) continue;

      const id = item.id || uuidv4();
      const site = item.site.trim();
      const username = item.username.trim();
      const notes = (item.notes || '').trim();

      try {
        const encryptedEnvelope = await encryptPayload(
          { password: item.password, notes },
          pbkdf2Key
        );

        const res = await authFetch(apiUrl('/api/passwords'), {
          method: 'POST',
          body: JSON.stringify({
            id,
            site,
            username,
            ...encryptedEnvelope,
          }),
        });
        if (res.ok) {
          successCount++;
          addedList.push({
            id,
            site,
            username,
            password: item.password,
            notes,
            ...encryptedEnvelope,
            updatedAt: new Date().toISOString(),
            isEncrypted: true,
            isLegacyUnencrypted: false,
            decryptionError: false,
          });
        }
      } catch (err) {
        console.error('Batch import single item error:', err);
      }
    }

    if (addedList.length > 0) {
      setPasswords((prev) => [...addedList, ...prev]);
    }
    return successCount;
  };

  // Secure Master Key Rotation (verify current -> decrypt all -> re-encrypt all -> atomic save)
  const handleRotateMasterKey = async ({ currentMasterKey, newMasterKey }) => {
    if (!user?.masterKeyVerifier) {
      throw new Error('Master Key verifier not found for current user.');
    }

    // 1. Verify current Master Key
    const currentCheck = await verifyMasterKey(currentMasterKey, user.masterKeyVerifier);
    if (!currentCheck.valid) {
      throw new Error('Current Master Key is incorrect.');
    }

    // 2. Fetch fresh raw records from backend to ensure complete vault coverage
    const fetchRes = await authFetch(apiUrl('/api/passwords'));
    if (!fetchRes.ok) {
      throw new Error('Failed to fetch vault records before rotation.');
    }
    const rawRecords = await fetchRes.json();
    if (!Array.isArray(rawRecords)) {
      throw new Error('Invalid vault response from backend.');
    }

    // 3. Decrypt all existing items in memory under current key
    const oldCache = new Map([[currentCheck.salt, currentCheck.aesKey]]);
    const plaintextRecords = [];
    for (const raw of rawRecords) {
      if (isEncryptedRecord(raw)) {
        let decrypted;
        try {
          decrypted = await decryptPayload(raw, currentCheck.pbkdf2Key, oldCache);
        } catch {
          throw new Error(
            `Aborted: Failed to decrypt "${raw.site}" under the current Master Key. No records were modified.`
          );
        }
        plaintextRecords.push({
          id: raw.id,
          site: raw.site || '',
          username: raw.username || '',
          password: typeof decrypted === 'string' ? decrypted : decrypted?.password || '',
          notes: typeof decrypted === 'object' && decrypted !== null ? decrypted.notes || '' : '',
        });
      } else {
        plaintextRecords.push({
          id: raw.id,
          site: raw.site || '',
          username: raw.username || '',
          password: raw.password || '',
          notes: raw.notes || '',
        });
      }
    }

    // 4. Generate new verifier + PBKDF2 key for new Master Key
    const newVerifierData = await createMasterKeyVerifier(newMasterKey);

    // 5. Re-encrypt every item with a fresh 16-byte random salt and 12-byte random IV
    const rotatedForBackend = [];
    const decryptedStateForUI = [];
    const nowIso = new Date().toISOString();

    for (const item of plaintextRecords) {
      const encryptedEnvelope = await encryptPayload(
        { password: item.password, notes: item.notes },
        newVerifierData.pbkdf2Key
      );
      rotatedForBackend.push({
        id: item.id,
        site: item.site,
        username: item.username,
        ...encryptedEnvelope,
      });
      decryptedStateForUI.push({
        id: item.id,
        site: item.site,
        username: item.username,
        password: item.password,
        notes: item.notes,
        ...encryptedEnvelope,
        updatedAt: nowIso,
        isEncrypted: true,
        isLegacyUnencrypted: false,
        decryptionError: false,
      });
    }

    // 6. Atomically persist new verifier and re-encrypted records to backend
    const rotateRes = await authFetch(apiUrl('/api/vault/rotate-master-key'), {
      method: 'PUT',
      body: JSON.stringify({
        masterKeyVerifier: newVerifierData.verifier,
        items: rotatedForBackend,
      }),
    });
    const rotateData = await rotateRes.json();
    if (!rotateRes.ok || !rotateData.success) {
      throw new Error(rotateData.message || 'Atomic Master Key rotation failed on server.');
    }

    // 7. Update in-memory keys & UI state
    oldCache.clear();
    cryptoKeysRef.current = {
      pbkdf2Key: newVerifierData.pbkdf2Key,
      aesKey: newVerifierData.aesKey,
      verifierSalt: newVerifierData.salt,
      keyCache: new Map([[newVerifierData.salt, newVerifierData.aesKey]]),
    };
    updateUserMasterKeyVerifier(rotateData.user.masterKeyVerifier);
    setPasswords(decryptedStateForUI);
  };

  // 6a. Lock Vault (Wipe CryptoKey & decrypted passwords from memory, keep session & show Lock Screen)
  const handleLockVault = useCallback(() => {
    clearCryptoKeys();
    setPasswords([]);
    setEditingItem(null);
    setIsModalOpen(false);
    setIsUnlocked(false);
    toast.info('Vault locked. Derived encryption key cleared from memory.', {
      position: 'top-right',
      autoClose: 2000,
      theme: 'light',
    });
  }, [clearCryptoKeys]);

  // 6b. Full Logout (Wipe CryptoKey + passwords + JWT session)
  const handleLogout = useCallback(() => {
    clearCryptoKeys();
    setPasswords([]);
    setEditingItem(null);
    setIsModalOpen(false);
    setIsUnlocked(false);
    logout();
  }, [clearCryptoKeys, logout]);

  // Inactivity Auto-Lock Timer (locks vault and wipes CryptoKey from memory)
  const inactivityTimerRef = useRef(null);

  const resetInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    if (inactivityTimeout > 0 && isAuthenticated && isUnlocked) {
      inactivityTimerRef.current = setTimeout(() => {
        clearCryptoKeys();
        setPasswords([]);
        setEditingItem(null);
        setIsModalOpen(false);
        setIsUnlocked(false);
        toast.info('Vault auto-locked due to inactivity. Encryption key cleared.', {
          position: 'top-right',
          autoClose: 2500,
          theme: 'light',
        });
      }, inactivityTimeout * 1000);
    }
  }, [inactivityTimeout, isAuthenticated, isUnlocked, clearCryptoKeys]);

  useEffect(() => {
    if (inactivityTimeout <= 0 || !isAuthenticated || !isUnlocked) return;

    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'];
    const handleUserActivity = () => resetInactivityTimer();

    events.forEach((evt) => window.addEventListener(evt, handleUserActivity));
    resetInactivityTimer();

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleUserActivity));
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
    };
  }, [inactivityTimeout, isAuthenticated, isUnlocked, resetInactivityTimer]);

  // Keyboard shortcut Command/Ctrl + L to immediately lock safe
  useEffect(() => {
    const handleLockShortcut = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        if (isAuthenticated && isUnlocked) {
          handleLockVault();
        }
      }
    };
    window.addEventListener('keydown', handleLockShortcut);
    return () => window.removeEventListener('keydown', handleLockShortcut);
  }, [isAuthenticated, isUnlocked, handleLockVault]);

  // 7. Contextual Back Navigation Handler (Global & Keyboard Esc)
  const handleBack = useCallback(() => {
    if (isModalOpen) {
      setIsModalOpen(false);
      setEditingItem(null);
    } else if (activeTab !== 'vault') {
      setActiveTab('vault');
    }
  }, [isModalOpen, activeTab]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isModalOpen) {
          setIsModalOpen(false);
          setEditingItem(null);
        } else if (activeTab !== 'vault') {
          setActiveTab('vault');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, activeTab]);

  // 8. Navigation helper from Security Audit / Generator to Vault Form
  const handleFixPassword = (item) => {
    setActiveTab('vault');
    setEditingItem(item);
    setIsModalOpen(true);
  };

  const handleUseInVault = (generatedPwd) => {
    setActiveTab('vault');
    setEditingItem({
      id: '',
      site: '',
      username: '',
      password: generatedPwd,
      notes: '',
    });
    setIsModalOpen(true);
  };

  // If initial auth session is still being validated
  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-grid-pattern flex flex-col items-center justify-center p-4">
        <div className="w-8 h-8 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin mb-3" />
        <span className="text-xs text-slate-500 font-mono">Verifying PassGrid session...</span>
      </div>
    );
  }

  // If user is not logged in, show Auth Screen
  if (!isAuthenticated) {
    return (
      <>
        <ToastContainer
          position="top-right"
          autoClose={2500}
          hideProgressBar={false}
          newestOnTop
          closeOnClick
          rtl={false}
          pauseOnFocusLoss
          draggable
          pauseOnHover
          theme="light"
        />
        <AuthPage />
      </>
    );
  }

  // Determine whether Master Key setup or unlock is needed
  const needsSetup = !user?.hasMasterKey;
  const showLockOverlay = !isUnlocked;

  // Audit calculations for sidebar badge & tab
  const auditData = performSecurityAudit(passwords);

  return (
    <div className="min-h-screen bg-grid-pattern text-slate-900 flex flex-col antialiased overflow-x-hidden selection:bg-emerald-500/20 selection:text-emerald-900">
      {/* Toast Notification Container */}
      <ToastContainer
        position="top-right"
        autoClose={2500}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme="light"
      />

      {/* Master Key Setup / Unlock Overlay */}
      <LockScreen
        isVisible={showLockOverlay}
        mode={needsSetup ? 'setup' : 'unlock'}
        userEmail={user?.email || ''}
        onUnlock={handleUnlockVault}
        onSetupMasterKey={handleSetupMasterKey}
        onSignOut={handleLogout}
      />

      {/* Main SaaS Dashboard Layout */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Sidebar Navigation */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          onLock={handleLockVault}
          auditData={auditData}
          isOpenMobile={isMobileSidebarOpen}
          setIsOpenMobile={setIsMobileSidebarOpen}
          user={user}
          onLogout={handleLogout}
        />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Navbar with Back button */}
          <Navbar
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            onOpenAddModal={() => {
              setEditingItem(null);
              setIsModalOpen(true);
            }}
            onLock={handleLockVault}
            onToggleMobileSidebar={() => setIsMobileSidebarOpen((p) => !p)}
            activeTab={activeTab}
            onBack={handleBack}
            user={user}
            onLogout={handleLogout}
          />

          {/* Dynamic Tab Content without page reload */}
          <main className="flex-1 px-3.5 py-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
            {activeTab === 'vault' && (
              <VaultTab
                passwords={passwords}
                searchQuery={searchQuery}
                isLoading={isLoading}
                onSavePassword={handleSavePassword}
                onDeletePassword={handleDeletePassword}
                onMigrateItem={handleMigrateItem}
                onMigrateAll={handleMigrateAllLegacy}
                isModalOpen={isModalOpen}
                setIsModalOpen={setIsModalOpen}
                editingItem={editingItem}
                setEditingItem={setEditingItem}
              />
            )}

            {activeTab === 'audit' && (
              <SecurityAuditTab
                passwords={passwords}
                onFixPassword={handleFixPassword}
                onBack={handleBack}
              />
            )}

            {activeTab === 'generator' && (
              <GeneratorTab
                onUseInVault={handleUseInVault}
                onBack={handleBack}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsTab
                passwords={passwords}
                onImportPasswords={handleImportPasswords}
                inactivityTimeout={inactivityTimeout}
                setInactivityTimeout={setInactivityTimeout}
                onRotateMasterKey={handleRotateMasterKey}
                onBack={handleBack}
              />
            )}
          </main>

          {/* Clean SaaS Footer */}
          <footer className="w-full py-3.5 px-4 sm:px-6 border-t border-slate-200 bg-white text-slate-500 text-xs">
            <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1.5 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 sm:gap-2">
                <span className="font-semibold text-slate-800">PassGrid</span>
                <span className="text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 rounded leading-none">
                  Safe
                </span>
                <span>·</span>
                <span className="text-slate-500 text-[11px] sm:text-xs">AES-256-GCM + PBKDF2 (310k) · Zero-Knowledge</span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                {isUnlocked ? 'Web Crypto Active • Key in Memory' : 'Vault Locked • Key Cleared'}
              </div>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

export default App;