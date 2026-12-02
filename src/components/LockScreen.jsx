import React, { useState } from 'react';
import { toast } from 'react-toastify';
import { calculatePasswordStrength } from '../utils/crypto';

const LockScreen = ({
  isVisible,
  mode = 'unlock', // 'setup' | 'unlock'
  userEmail = '',
  onUnlock,
  onSetupMasterKey,
  onSignOut,
}) => {
  const [masterKeyInput, setMasterKeyInput] = useState('');
  const [confirmKeyInput, setConfirmKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorShake, setErrorShake] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  if (!isVisible) return null;

  const isSetup = mode === 'setup';
  const strength = isSetup ? calculatePasswordStrength(masterKeyInput) : null;

  const triggerShake = (msg) => {
    setErrorShake(true);
    setErrorMessage(msg);
    setTimeout(() => setErrorShake(false), 400);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isProcessing) return;

    if (isSetup) {
      if (!masterKeyInput || masterKeyInput.length < 8) {
        triggerShake('Master Key must be at least 8 characters long.');
        return;
      }
      if (strength && strength.score < 50) {
        triggerShake('Please choose a stronger Master Key (mix uppercase, lowercase, numbers, or symbols).');
        return;
      }
      if (masterKeyInput !== confirmKeyInput) {
        triggerShake('Master Keys do not match.');
        return;
      }

      setIsProcessing(true);
      setErrorMessage('');
      try {
        await onSetupMasterKey(masterKeyInput);
        setMasterKeyInput('');
        setConfirmKeyInput('');
        toast.success('Zero-Knowledge Master Key configured', {
          position: 'top-right',
          autoClose: 2000,
          theme: 'light',
        });
      } catch (err) {
        triggerShake(err.message || 'Failed to initialize Master Key.');
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    // Unlock mode
    if (!masterKeyInput) {
      triggerShake('Please enter your Master Key.');
      return;
    }

    setIsProcessing(true);
    setErrorMessage('');
    try {
      const ok = await onUnlock(masterKeyInput);
      if (ok) {
        setMasterKeyInput('');
        setConfirmKeyInput('');
        toast.success('Vault decrypted & unlocked', {
          position: 'top-right',
          autoClose: 1500,
          theme: 'light',
        });
      } else {
        triggerShake('Incorrect Master Key. Unable to verify decryption canary.');
      }
    } catch (err) {
      triggerShake(err.message || 'Unlock failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-4 bg-slate-900/40 backdrop-blur-md">
      <div
        className={`w-full max-w-md max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-2xl relative text-center ${
          errorShake ? 'animate-shake' : ''
        }`}
      >
        {/* Subtle Lock Icon */}
        <div className="mx-auto w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mb-3 sm:mb-3.5 text-emerald-600 shadow-xs">
          <svg className="w-5 h-5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.8}
              d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
            />
          </svg>
        </div>

        <h2 className="text-base font-semibold text-slate-900 tracking-tight">
          {isSetup ? 'Set Up Zero-Knowledge Master Key' : 'PassGrid is Locked'}
        </h2>
        <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
          {isSetup
            ? 'Create a strong Master Key to encrypt and protect your vault locally.'
            : 'Enter your Master Key to derive your AES-256-GCM key and decrypt your vault.'}
        </p>

        {userEmail && (
          <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-mono text-slate-700 max-w-full">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            <span className="truncate">{userEmail}</span>
          </div>
        )}

        {isSetup && (
          <div className="mt-4 text-left bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5">
            <svg className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <p className="text-[11px] text-amber-900 leading-relaxed">
              PassGrid Safe uses Zero-Knowledge encryption. If you forget your Master Key, your encrypted vault cannot be recovered.
            </p>
          </div>
        )}

        {/* Setup / Unlock Form */}
        <form onSubmit={handleSubmit} className="mt-4 sm:mt-5 space-y-3 text-left">
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              value={masterKeyInput}
              onChange={(e) => {
                setMasterKeyInput(e.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder={isSetup ? 'Create Master Key (min. 8 characters)' : 'Enter Master Key'}
              autoFocus
              disabled={isProcessing}
              className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-50 border border-slate-200 text-sm text-center text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 font-mono tracking-wider transition-all"
            />
            <button
              type="button"
              onClick={() => setShowKey((p) => !p)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
              title={showKey ? 'Hide Master Key' : 'Show Master Key'}
            >
              {showKey ? '🙈' : '👁️'}
            </button>
          </div>

          {isSetup && (
            <>
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={confirmKeyInput}
                  onChange={(e) => {
                    setConfirmKeyInput(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="Confirm Master Key"
                  disabled={isProcessing}
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-50 border border-slate-200 text-sm text-center text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 font-mono tracking-wider transition-all"
                />
              </div>

              {masterKeyInput.length > 0 && strength && (
                <div className="space-y-1 pt-0.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Key Strength:</span>
                    <span className={`font-mono font-medium ${strength.color}`}>
                      {strength.label}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${strength.barColor}`}
                      style={{ width: `${strength.score}%` }}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {errorMessage && (
            <div className="text-[11px] font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-lg py-1.5 px-2.5 text-center">
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isProcessing}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {isProcessing ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>{isSetup ? 'Deriving AES-256-GCM Key...' : 'Deriving Key & Decrypting...'}</span>
              </>
            ) : (
              <span>{isSetup ? 'Initialize Encrypted Vault' : 'Unlock Vault'}</span>
            )}
          </button>
        </form>

        <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
          <span>AES-256-GCM · PBKDF2 (310k)</span>
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="text-slate-500 hover:text-rose-600 font-sans font-medium transition-colors cursor-pointer"
            >
              Sign out
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default LockScreen;