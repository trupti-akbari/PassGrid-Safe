import React, { useState, useEffect } from 'react';
import { toast } from 'react-toastify';
import {
  extractCleanDomain,
  getFaviconUrl,
  calculatePasswordStrength,
  checkBackendRules,
  generatePassword,
} from '../utils/crypto';

// Clean Favicon badge with fallback
const FaviconBadge = ({ site, size = 'w-9 h-9', iconSize = 'w-4 h-4' }) => {
  const [loadError, setLoadError] = useState(false);
  const cleanDomain = extractCleanDomain(site);
  const faviconUrl = getFaviconUrl(site);
  const firstLetter = (cleanDomain?.[0] || site?.[0] || 'V').toUpperCase();

  return (
    <div
      className={`${size} rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0 shadow-xs`}
    >
      {faviconUrl && !loadError ? (
        <img
          src={faviconUrl}
          alt={cleanDomain || 'site'}
          onError={() => setLoadError(true)}
          className={`${iconSize} object-contain`}
          loading="lazy"
        />
      ) : (
        <span className="font-semibold text-xs text-slate-500 font-mono">
          {firstLetter}
        </span>
      )}
    </div>
  );
};

const VaultTab = ({
  passwords = [],
  searchQuery = '',
  isLoading = false,
  onSavePassword,
  onDeletePassword,
  onMigrateItem = async () => {},
  onMigrateAll = async () => {},
  isModalOpen = false,
  setIsModalOpen = () => {},
  editingItem = null,
  setEditingItem = () => {},
}) => {
  // View mode: 'cards' or 'table'
  const [viewMode, setViewMode] = useState('cards');
  const [migratingIds, setMigratingIds] = useState({});
  const [isMigratingAll, setIsMigratingAll] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  // Form State
  const [formData, setFormData] = useState({
    id: '',
    site: '',
    username: '',
    password: '',
    reenterPassword: '',
    notes: '',
  });

  // Visibility toggle state for credentials list
  const [revealedPasswords, setRevealedPasswords] = useState({});
  // Form password visibility
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [showFormConfirmPassword, setShowFormConfirmPassword] = useState(false);

  // Micro-interaction: Checkmark swap on copy
  const [copiedKeys, setCopiedKeys] = useState({});

  // Sync form data when editingItem changes or when modal opens
  useEffect(() => {
    if (editingItem) {
      setFormData({
        id: editingItem.id || '',
        site: editingItem.site || '',
        username: editingItem.username || '',
        password: editingItem.password || '',
        reenterPassword: editingItem.password || '',
        notes: editingItem.notes || '',
      });
      setIsModalOpen(true);
    }
  }, [editingItem, setIsModalOpen]);

  const resetForm = () => {
    setFormData({
      id: '',
      site: '',
      username: '',
      password: '',
      reenterPassword: '',
      notes: '',
    });
    setModalError('');
    setEditingItem(null);
  };

  const handleOpenAddModal = () => {
    resetForm();
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    resetForm();
  };

  const handleFormChange = (e) => {
    const { name, value } = e.target;
    if (modalError) setModalError('');
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  // Micro-interaction copy with checkmark swap (1.5s)
  const handleCopy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKeys((prev) => ({ ...prev, [key]: true }));
    toast.success('Copied to clipboard', {
      position: 'top-right',
      autoClose: 1500,
      theme: 'light',
    });
    setTimeout(() => {
      setCopiedKeys((prev) => ({ ...prev, [key]: false }));
    }, 1500);
  };

  const togglePasswordVisibility = (id) => {
    setRevealedPasswords((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  // Quick auto-generate a valid strong password locally via Web Crypto CSPRNG
  const handleQuickGenerate = () => {
    const generated = generatePassword({
      length: 14,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
    });
    if (modalError) setModalError('');
    setFormData((prev) => ({
      ...prev,
      password: generated,
      reenterPassword: generated,
    }));
    toast.info('Generated secure key locally (CSPRNG)', { autoClose: 1500, theme: 'light' });
  };

  // Form submission with validation & async loading state
  const handleSubmitForm = async (e) => {
    e.preventDefault();
    setModalError('');

    if (!formData.site || formData.site.trim().length < 3) {
      const msg = 'Website URL or domain must be at least 3 characters.';
      setModalError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }
    if (!formData.username || formData.username.trim().length < 3) {
      const msg = 'Username or email must be at least 3 characters.';
      setModalError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }
    if (!formData.password || formData.password.trim().length < 3) {
      const msg = 'Password must be at least 3 characters.';
      setModalError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }

    const ruleError = checkBackendRules(formData.password);
    if (ruleError) {
      setModalError(ruleError);
      toast.error(ruleError, { theme: 'light' });
      return;
    }

    if (!formData.reenterPassword) {
      const msg = 'Please confirm your password.';
      setModalError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }

    if (formData.password !== formData.reenterPassword) {
      const msg = 'Passwords do not match.';
      setModalError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }

    setIsSaving(true);
    try {
      const success = await onSavePassword(formData);
      if (success) {
        handleCloseModal();
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Filter passwords based on search query
  const query = (searchQuery || '').trim().toLowerCase();
  const filteredPasswords = passwords.filter((item) => {
    if (!query) return true;
    const s = (item.site || '').toLowerCase();
    const u = (item.username || '').toLowerCase();
    return s.includes(query) || u.includes(query);
  });

  const legacyCount = passwords.filter((item) => !item.isEncrypted).length;

  const handleMigrateSingle = async (item) => {
    setMigratingIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      await onMigrateItem(item);
    } finally {
      setMigratingIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const handleMigrateAllClick = async () => {
    setIsMigratingAll(true);
    try {
      await onMigrateAll();
    } finally {
      setIsMigratingAll(false);
    }
  };

  const formStrength = calculatePasswordStrength(formData.password);
  const cleanDomainPreview = extractCleanDomain(formData.site);

  return (
    <div className="space-y-4">
      {/* Vault Subheader / Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">
            {filteredPasswords.length} {filteredPasswords.length === 1 ? 'item' : 'items'}
          </span>
          {searchQuery && (
            <span className="text-xs text-slate-500 truncate max-w-[140px] sm:max-w-none">
              · matching &ldquo;{searchQuery}&rdquo;
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            End-to-End Encrypted
          </span>
          {legacyCount > 0 && (
            <button
              type="button"
              onClick={handleMigrateAllClick}
              disabled={isMigratingAll}
              className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-md transition-colors cursor-pointer disabled:opacity-60"
              title="Encrypt all legacy plaintext records with AES-256-GCM + PBKDF2"
            >
              <span>{isMigratingAll ? 'Migrating...' : `Unencrypted (${legacyCount}) — Migrate All`}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* View mode toggle (Cards / Table) */}
          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              onClick={() => setViewMode('cards')}
              className={`p-1.5 sm:p-1 rounded text-xs transition-colors cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-white text-slate-900 shadow-xs font-medium'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Card View"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
                />
              </svg>
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`p-1.5 sm:p-1 rounded text-xs transition-colors cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs font-medium'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Table View"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Loading State */}
      {isLoading && passwords.length === 0 ? (
        <div className="py-20 text-center flex flex-col items-center justify-center">
          <div className="w-6 h-6 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin mb-2" />
          <p className="text-xs text-slate-500">Loading vault...</p>
        </div>
      ) : filteredPasswords.length === 0 ? (
        /* Empty State */
        <div className="py-12 sm:py-16 text-center border border-slate-200 rounded-2xl bg-white p-6 sm:p-8 shadow-xs">
          <div className="w-10 h-10 mx-auto rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 mb-3">
            <svg className="w-5 h-5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.75}
                d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
              />
            </svg>
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            {searchQuery ? 'No credentials match your search' : 'No credentials saved yet'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
            {searchQuery
              ? 'Try searching with a different site name or username.'
              : 'Add your first login to start managing your encrypted vault.'}
          </p>
          <button
            onClick={handleOpenAddModal}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            <span>Add Item</span>
          </button>
        </div>
      ) : viewMode === 'cards' ? (
        /* GRID CARDS VIEW */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredPasswords.map((item) => {
            const isRevealed = Boolean(revealedPasswords[item.id]);
            const siteUrl = item.site?.startsWith('http') ? item.site : `https://${item.site}`;
            const cleanDomain = extractCleanDomain(item.site);
            const userCopied = Boolean(copiedKeys[`user-${item.id}`]);
            const passCopied = Boolean(copiedKeys[`pwd-${item.id}`]);

            return (
              <div
                key={item.id}
                className="bg-white hover:bg-slate-50/60 border border-slate-200 hover:border-slate-300 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-3 sm:gap-3.5 transition-all shadow-xs group"
              >
                {/* Header: Favicon + Domain Name + Actions */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FaviconBadge site={item.site} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <a
                          href={siteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-xs sm:text-sm text-slate-900 hover:text-emerald-600 transition-colors truncate block"
                          title={item.site}
                        >
                          {cleanDomain || item.site}
                        </a>
                        <span className="text-[10px] text-slate-400 shrink-0">↗</span>
                      </div>
                      <span className="text-[11px] text-slate-500 truncate block">
                        {item.site}
                      </span>
                    </div>
                  </div>

                  {/* Edit and Delete Actions */}
                  <div className="flex items-center gap-1 opacity-100 sm:opacity-80 group-hover:opacity-100 transition-opacity shrink-0">
                    <button
                      onClick={() => setEditingItem(item)}
                      className="p-1.5 sm:p-1 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                      title="Edit"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1.75}
                          d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                        />
                      </svg>
                    </button>
                    <button
                      onClick={() => onDeletePassword(item.id)}
                      className="p-1.5 sm:p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      title="Delete"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1.75}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                        />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Details Container */}
                <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/80 space-y-2">
                  {/* Username Row */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[10px] uppercase font-mono text-slate-500 tracking-wider shrink-0">
                      User
                    </span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-slate-800 font-mono truncate max-w-[130px] sm:max-w-[150px]" title={item.username}>
                        {item.username}
                      </span>
                      <button
                        onClick={() => handleCopy(item.username, `user-${item.id}`)}
                        className="p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer shrink-0"
                        title="Copy Username"
                      >
                        {userCopied ? (
                          <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                          </svg>
                        ) : (
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                            />
                          </svg>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Password Row */}
                  <div className="flex items-center justify-between gap-2 text-xs pt-1.5 border-t border-slate-200/70">
                    <span className="text-[10px] uppercase font-mono text-slate-500 tracking-wider shrink-0">
                      Key
                    </span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-slate-800 font-mono tracking-wider truncate max-w-[115px] sm:max-w-[135px]">
                        {isRevealed ? item.password : '••••••••••••'}
                      </span>
                      <button
                        onClick={() => togglePasswordVisibility(item.id)}
                        className="p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer shrink-0"
                        title={isRevealed ? 'Hide Password' : 'Show Password'}
                      >
                        {isRevealed ? (
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.542 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
                            />
                          </svg>
                        ) : (
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                            />
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                            />
                          </svg>
                        )}
                      </button>
                      <button
                        onClick={() => handleCopy(item.password, `pwd-${item.id}`)}
                        className="p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer shrink-0"
                        title="Copy Password"
                      >
                        {passCopied ? (
                          <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                          </svg>
                        ) : (
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                            />
                          </svg>
                        )}
                      </button>
                    </div>
                  </div>

                  {item.notes && (
                    <div className="pt-1.5 border-t border-slate-200/70 text-[11px] text-slate-600 line-clamp-2">
                      {item.notes}
                    </div>
                  )}
                </div>

                {/* Encryption Status Badge */}
                <div className="flex items-center justify-between pt-0.5">
                  {item.decryptionError ? (
                    <span className="text-[10px] font-mono font-medium text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                      Decryption Failed
                    </span>
                  ) : item.isEncrypted ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded">
                      <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                      </svg>
                      End-to-End Encrypted
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleMigrateSingle(item)}
                      disabled={Boolean(migratingIds[item.id])}
                      className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded transition-colors cursor-pointer disabled:opacity-60"
                      title="Click to encrypt this legacy record with AES-256-GCM + PBKDF2"
                    >
                      <span>{migratingIds[item.id] ? 'Migrating...' : 'Unencrypted — Click to Migrate'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* TABLE VIEW */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs text-slate-700">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-mono tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">Item</th>
                  <th className="py-3 px-4 font-semibold">Username</th>
                  <th className="py-3 px-4 font-semibold">Password</th>
                  <th className="py-3 px-4 font-semibold">Encryption</th>
                  <th className="py-3 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPasswords.map((item) => {
                  const isRevealed = Boolean(revealedPasswords[item.id]);
                  const siteUrl = item.site?.startsWith('http') ? item.site : `https://${item.site}`;
                  const cleanDomain = extractCleanDomain(item.site);
                  const userCopied = Boolean(copiedKeys[`user-${item.id}`]);
                  const passCopied = Boolean(copiedKeys[`pwd-${item.id}`]);

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <FaviconBadge site={item.site} size="w-7 h-7" iconSize="w-3.5 h-3.5" />
                          <div>
                            <a
                              href={siteUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium text-slate-900 hover:text-emerald-600 transition-colors"
                            >
                              {cleanDomain || item.site}
                            </a>
                            <span className="text-[11px] text-slate-500 block truncate max-w-xs">
                              {item.site}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-800">{item.username}</span>
                          <button
                            onClick={() => handleCopy(item.username, `user-${item.id}`)}
                            className="p-0.5 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                            title="Copy Username"
                          >
                            {userCopied ? (
                              <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                              </svg>
                            ) : (
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                                />
                              </svg>
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-800">{isRevealed ? item.password : '••••••••••••'}</span>
                          <button
                            onClick={() => togglePasswordVisibility(item.id)}
                            className="p-0.5 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                            title={isRevealed ? 'Hide' : 'Show'}
                          >
                            {isRevealed ? '🙈' : '👁️'}
                          </button>
                          <button
                            onClick={() => handleCopy(item.password, `pwd-${item.id}`)}
                            className="p-0.5 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                            title="Copy Password"
                          >
                            {passCopied ? (
                              <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                              </svg>
                            ) : (
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                                />
                              </svg>
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {item.decryptionError ? (
                          <span className="text-[10px] font-mono font-medium text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                            Decryption Failed
                          </span>
                        ) : item.isEncrypted ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded whitespace-nowrap">
                            AES-256-GCM + PBKDF2
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleMigrateSingle(item)}
                            disabled={Boolean(migratingIds[item.id])}
                            className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                          >
                            {migratingIds[item.id] ? 'Migrating...' : 'Unencrypted — Click to Migrate'}
                          </button>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => setEditingItem(item)}
                            className="px-2.5 py-1 rounded-md text-[11px] font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => onDeletePassword(item.id)}
                            className="px-2.5 py-1 rounded-md text-[11px] font-medium text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD / EDIT CREDENTIAL MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-2xl relative">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3.5 sm:pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-all shadow-sm cursor-pointer"
                  title="Back"
                  aria-label="Back"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 12H5M12 19l-7-7 7-7" />
                  </svg>
                </button>

                <h3 className="text-sm font-semibold text-slate-900">
                  {formData.id ? 'Edit Item' : 'New Item'}
                </h3>
              </div>

              <button
                onClick={handleCloseModal}
                className="p-1.5 text-slate-400 hover:text-slate-700 transition-colors rounded text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSubmitForm} className="mt-4 space-y-3.5 sm:space-y-4">
              {modalError && (
                <div className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5 flex items-start gap-2">
                  <span>{modalError}</span>
                </div>
              )}

              {/* Site URL input */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Website URL / Domain
                </label>
                <div className="relative">
                  <input
                    type="text"
                    name="site"
                    value={formData.site}
                    onChange={handleFormChange}
                    placeholder="example.com or https://site.com"
                    required
                    className="w-full pl-3 pr-10 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 font-mono transition-all"
                  />
                  {formData.site && (
                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                      <FaviconBadge site={formData.site} size="w-5 h-5" iconSize="w-3 h-3" />
                    </div>
                  )}
                </div>
                {cleanDomainPreview && (
                  <span className="text-[11px] text-slate-500 mt-1 block">
                    Domain: {cleanDomainPreview}
                  </span>
                )}
              </div>

              {/* Username / Email */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Username or Email
                </label>
                <input
                  type="text"
                  name="username"
                  value={formData.username}
                  onChange={handleFormChange}
                  placeholder="name@company.com"
                  required
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 transition-all"
                />
              </div>

              {/* Password & Confirm */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={handleQuickGenerate}
                      className="text-[11px] text-emerald-600 hover:text-emerald-700 font-medium cursor-pointer"
                    >
                      Generate
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showFormPassword ? 'text' : 'password'}
                      name="password"
                      value={formData.password}
                      onChange={handleFormChange}
                      placeholder="Password"
                      required
                      className="w-full pl-3 pr-8 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 font-mono transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFormPassword((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                    >
                      {showFormPassword ? '🙈' : '👁️'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <input
                      type={showFormConfirmPassword ? 'text' : 'password'}
                      name="reenterPassword"
                      value={formData.reenterPassword}
                      onChange={handleFormChange}
                      placeholder="Confirm"
                      required
                      className="w-full pl-3 pr-8 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 font-mono transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFormConfirmPassword((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                    >
                      {showFormConfirmPassword ? '🙈' : '👁️'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Strength bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Strength:</span>
                  <span className={`font-mono font-medium ${formStrength.color}`}>
                    {formStrength.label}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${formStrength.barColor}`}
                    style={{ width: `${formStrength.score}%` }}
                  />
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Secure Notes <span className="text-slate-400 font-normal">(optional, encrypted)</span>
                </label>
                <textarea
                  name="notes"
                  rows={2}
                  value={formData.notes}
                  onChange={handleFormChange}
                  placeholder="Recovery codes, account notes..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 transition-all resize-none"
                />
              </div>

              {/* Form Actions */}
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={isSaving}
                  className="px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 sm:bg-transparent transition-colors cursor-pointer disabled:opacity-50 text-center"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-70 disabled:cursor-not-allowed"
                >
                  {isSaving ? (
                    <>
                      <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Encrypting & Saving...</span>
                    </>
                  ) : (
                    <span>{formData.id ? 'Save Changes' : 'Save Item'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default VaultTab;