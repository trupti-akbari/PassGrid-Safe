import React, { useState, useRef } from 'react';
import { toast } from 'react-toastify';
import {
  exportToCSV,
  exportToJSON,
  parseCSV,
  calculatePasswordStrength,
} from '../utils/crypto';

const SettingsTab = ({
  passwords = [],
  onImportPasswords = async () => {},
  inactivityTimeout = 300, // in seconds
  setInactivityTimeout = () => {},
  onRotateMasterKey = async () => {},
  onBack = () => {},
}) => {
  const [currentMasterKey, setCurrentMasterKey] = useState('');
  const [newMasterKey, setNewMasterKey] = useState('');
  const [confirmMasterKey, setConfirmMasterKey] = useState('');
  const [showKeys, setShowKeys] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [rotationError, setRotationError] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef(null);

  const newKeyStrength = calculatePasswordStrength(newMasterKey);

  // Available auto-lock options: 2 min, 5 min, 15 min, Never
  const lockOptions = [
    { label: '2 min', seconds: 120 },
    { label: '5 min', seconds: 300 },
    { label: '15 min', seconds: 900 },
    { label: 'Never', seconds: 0 },
  ];

  // Handle Export to CSV
  const handleExportCSV = () => {
    if (passwords.length === 0) {
      toast.warn('No credentials in vault to export.', { theme: 'light' });
      return;
    }
    const csvContent = exportToCSV(passwords);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `passgrid_export_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${passwords.length} items to CSV`, { theme: 'light' });
  };

  // Handle Export to JSON
  const handleExportJSON = () => {
    if (passwords.length === 0) {
      toast.warn('No credentials in vault to export.', { theme: 'light' });
      return;
    }
    const jsonContent = exportToJSON(passwords);
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `passgrid_backup_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${passwords.length} items to JSON`, { theme: 'light' });
  };

  // Handle File Upload Import
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    try {
      const text = await file.text();
      let importedItems = [];

      if (file.name.endsWith('.json')) {
        const parsed = JSON.parse(text);
        importedItems = Array.isArray(parsed) ? parsed : (parsed.items || []);
      } else {
        try {
          const parsed = JSON.parse(text);
          importedItems = Array.isArray(parsed) ? parsed : (parsed.items || []);
        } catch {
          importedItems = parseCSV(text);
        }
      }

      if (!importedItems || importedItems.length === 0) {
        toast.error('No valid credential entries found in file.', { theme: 'light' });
        return;
      }

      const count = await onImportPasswords(importedItems);
      toast.success(`Encrypted & imported ${count} credentials into vault`, { theme: 'light' });
    } catch (err) {
      console.error('Import error:', err);
      toast.error(`Import failed: ${err.message}`, { theme: 'light' });
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Secure Master Key Rotation
  const handleChangeMasterKey = async (e) => {
    e.preventDefault();
    setRotationError('');

    if (!currentMasterKey) {
      const msg = 'Please enter your current Master Key.';
      setRotationError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }
    if (newMasterKey.length < 8) {
      const msg = 'New Master Key must be at least 8 characters long.';
      setRotationError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }
    if (newKeyStrength.score < 50) {
      const msg = 'Please choose a stronger new Master Key.';
      setRotationError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }
    if (newMasterKey !== confirmMasterKey) {
      const msg = 'New Master Keys do not match.';
      setRotationError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }
    if (newMasterKey === currentMasterKey) {
      const msg = 'New Master Key must be different from your current Master Key.';
      setRotationError(msg);
      toast.error(msg, { theme: 'light' });
      return;
    }

    const confirmed = window.confirm(
      `Rotate Master Key?\n\nAll ${passwords.length} vault record(s) will be decrypted in memory and re-encrypted with AES-256-GCM using a fresh salt and IV per item. Do not close this tab until complete.`
    );
    if (!confirmed) return;

    setIsRotating(true);
    try {
      await onRotateMasterKey({
        currentMasterKey,
        newMasterKey,
      });
      setCurrentMasterKey('');
      setNewMasterKey('');
      setConfirmMasterKey('');
      setRotationError('');
      toast.success('Master Key rotated and all vault items re-encrypted atomically.', { theme: 'light' });
    } catch (err) {
      const msg = err.message || 'Master Key rotation failed.';
      setRotationError(msg);
      toast.error(msg, { theme: 'light' });
    } finally {
      setIsRotating(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4 sm:space-y-5">
      {/* Contextual Back Navigation */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-all shadow-sm cursor-pointer"
          title="Back"
          aria-label="Back"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
        </button>
      </div>

      {/* CARD A: Vault Privacy & Lock Timeout */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5 sm:space-y-6">
        <div className="border-b border-slate-200 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 tracking-tight">
              Vault Privacy & Auto-Lock
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure inactivity duration and rotate your Zero-Knowledge Master Key
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 rounded-lg self-start">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            AES-256-GCM + PBKDF2
          </span>
        </div>

        {/* Segmented Picker for Auto-Lock */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            Auto-Lock Timeout
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200">
            {lockOptions.map((opt) => {
              const isSelected = inactivityTimeout === opt.seconds;
              return (
                <button
                  key={opt.seconds}
                  type="button"
                  onClick={() => {
                    setInactivityTimeout(opt.seconds);
                    localStorage.setItem('passfort_inactivity_timeout', opt.seconds);
                    toast.success(`Auto-lock set to ${opt.label}`, {
                      position: 'top-right',
                      autoClose: 1500,
                      theme: 'light',
                    });
                  }}
                  className={`py-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-white text-emerald-700 font-semibold shadow-xs border border-emerald-200/80'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">
            Clears the derived CryptoKey from memory and locks the vault after idle duration.
          </p>
        </div>

        {/* Zero-Knowledge Master Key Rotation Form */}
        <div className="pt-4 border-t border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
            <label className="block text-xs font-medium text-slate-700">
              Change Master Key
            </label>
            <span className="text-[10px] font-mono text-slate-400">
              PBKDF2-SHA256 · 310,000 iterations
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mb-3">
            Your Master Key is never stored or displayed. Rotating re-encrypts every vault record with a fresh salt and IV.
          </p>

          <form onSubmit={handleChangeMasterKey} className="space-y-3">
            {rotationError && (
              <div className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                {rotationError}
              </div>
            )}
            <div>
              <input
                type={showKeys ? 'text' : 'password'}
                value={currentMasterKey}
                onChange={(e) => setCurrentMasterKey(e.target.value)}
                placeholder="Current Master Key (required to verify)"
                required
                disabled={isRotating}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 transition-all font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <input
                  type={showKeys ? 'text' : 'password'}
                  value={newMasterKey}
                  onChange={(e) => setNewMasterKey(e.target.value)}
                  placeholder="New Master Key (min. 8 chars)"
                  required
                  disabled={isRotating}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 transition-all font-mono"
                />
              </div>

              <div>
                <input
                  type={showKeys ? 'text' : 'password'}
                  value={confirmMasterKey}
                  onChange={(e) => setConfirmMasterKey(e.target.value)}
                  placeholder="Confirm New Master Key"
                  required
                  disabled={isRotating}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 transition-all font-mono"
                />
              </div>
            </div>

            {newMasterKey.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">New Key Strength:</span>
                  <span className={`font-mono font-medium ${newKeyStrength.color}`}>
                    {newKeyStrength.label}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${newKeyStrength.barColor}`}
                    style={{ width: `${newKeyStrength.score}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowKeys(!showKeys)}
                className="text-xs text-slate-500 hover:text-slate-900 transition-colors cursor-pointer self-start sm:self-auto"
              >
                {showKeys ? 'Hide characters' : 'Show characters'}
              </button>

              <button
                type="submit"
                disabled={isRotating}
                className="w-full sm:w-auto px-3.5 py-2 sm:py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isRotating ? (
                  <>
                    <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Re-encrypting Vault...</span>
                  </>
                ) : (
                  <span>Change Master Key</span>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* CARD B: Data Backup & Migration */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5 sm:space-y-6">
        <div className="border-b border-slate-200 pb-3">
          <h2 className="text-sm font-semibold text-slate-900 tracking-tight">
            Data Backup & Migration
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Export a snapshot of your decrypted vault or import & encrypt from an existing backup file
          </p>
        </div>

        {/* Side-by-Side Export Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            onClick={handleExportJSON}
            className="p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200 hover:border-slate-300 text-left transition-colors cursor-pointer group shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 group-hover:text-emerald-700 transition-colors">
                Export as JSON
              </span>
              <span className="text-xs text-slate-400 group-hover:text-emerald-600">↓</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Lossless backup with full metadata for fast restoration.
            </p>
          </button>

          <button
            onClick={handleExportCSV}
            className="p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200 hover:border-slate-300 text-left transition-colors cursor-pointer group shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 group-hover:text-emerald-700 transition-colors">
                Export as CSV
              </span>
              <span className="text-xs text-slate-400 group-hover:text-emerald-600">↓</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Spreadsheet format for Excel, Sheets, or password managers.
            </p>
          </button>
        </div>

        {/* File Dropzone for Backup Restore */}
        <div className="pt-1 sm:pt-2">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept=".json,.csv,text/csv,application/json"
            className="hidden"
            id="settings-import-input"
          />
          <label
            htmlFor="settings-import-input"
            className="block p-4 sm:p-5 rounded-xl bg-slate-50 border border-dashed border-slate-300 hover:border-slate-400 hover:bg-slate-100/60 text-center cursor-pointer transition-colors group"
          >
            <div className="flex flex-col items-center justify-center">
              <svg
                className="w-6 h-6 text-slate-400 group-hover:text-emerald-600 transition-colors mb-2"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.75}
                  d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                />
              </svg>
              <span className="text-xs font-medium text-slate-800">
                {isImporting ? 'Encrypting & importing backup...' : 'Drop backup file here, or browse'}
              </span>
              <span className="text-[11px] text-slate-500 mt-0.5">
                Supports JSON and CSV snapshots (encrypted with AES-256-GCM before upload)
              </span>
            </div>
          </label>
        </div>
      </div>
    </div>
  );
};

export default SettingsTab;