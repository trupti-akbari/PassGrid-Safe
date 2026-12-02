import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-toastify';
import { generatePassword, evaluatePasswordEntropy } from '../utils/crypto';
import { apiUrl } from '../utils/api';

const GeneratorTab = ({ onUseInVault = () => {}, onBack = () => {} }) => {
  // Strict length limits: 8 to 16
  const [length, setLength] = useState(14);
  const [uppercase, setUppercase] = useState(true);
  const [lowercase, setLowercase] = useState(true);
  const [numbers, setNumbers] = useState(true);
  const [symbols, setSymbols] = useState(true);

  // Source: 'local' (window.crypto.getRandomValues) | 'backend' (Node crypto.randomInt)
  const [entropySource, setEntropySource] = useState('local');

  const [generatedPassword, setGeneratedPassword] = useState('');
  const [strength, setStrength] = useState('Very Strong');
  const [crackTimeEstimate, setCrackTimeEstimate] = useState('Trillions of years');
  const [entropyBits, setEntropyBits] = useState(91);
  const [isLoading, setIsLoading] = useState(false);
  const [hasCopied, setHasCopied] = useState(false);

  const generateNextPassword = useCallback(async () => {
    const clampedLen = Math.max(8, Math.min(16, length));

    if (entropySource === 'local') {
      const pwd = generatePassword({
        length: clampedLen,
        uppercase,
        lowercase,
        numbers,
        symbols,
      });
      const stats = evaluatePasswordEntropy(pwd);
      setGeneratedPassword(pwd);
      setStrength(stats.strength);
      setCrackTimeEstimate(stats.crackTimeEstimate);
      setEntropyBits(stats.entropy);
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch(apiUrl('/api/generate-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          length: clampedLen,
          includeUpper: uppercase,
          includeLower: lowercase,
          includeNumbers: numbers,
          includeSymbols: symbols,
        }),
      });

      if (!res.ok) {
        throw new Error('Failed to generate password from backend');
      }

      const data = await res.json();
      if (data.success) {
        setGeneratedPassword(data.password);
        setStrength(data.strength || 'Strong');
        setCrackTimeEstimate(data.crackTimeEstimate || '3 centuries');
        setEntropyBits(data.entropy || evaluatePasswordEntropy(data.password).entropy);
      }
    } catch {
      // Fallback cleanly to local Web Crypto CSPRNG
      const pwd = generatePassword({
        length: clampedLen,
        uppercase,
        lowercase,
        numbers,
        symbols,
      });
      const stats = evaluatePasswordEntropy(pwd);
      setGeneratedPassword(pwd);
      setStrength(stats.strength);
      setCrackTimeEstimate(stats.crackTimeEstimate);
      setEntropyBits(stats.entropy);
      toast.info('Using local browser CSPRNG (backend offline).', { theme: 'light', autoClose: 1800 });
    } finally {
      setIsLoading(false);
    }
  }, [length, uppercase, lowercase, numbers, symbols, entropySource]);

  useEffect(() => {
    generateNextPassword();
  }, [generateNextPassword]);

  // Prevent disabling all 4 character sets simultaneously
  const handleToggleCharset = (setter, currentValue) => {
    const activeCount = [uppercase, lowercase, numbers, symbols].filter(Boolean).length;
    if (currentValue && activeCount <= 1) {
      toast.warn('At least one character set must remain enabled.', { theme: 'light', autoClose: 1500 });
      return;
    }
    setter(!currentValue);
  };

  // Micro-interaction copy with checkmark swap
  const handleCopy = () => {
    if (!generatedPassword) return;
    navigator.clipboard.writeText(generatedPassword);
    setHasCopied(true);
    toast.success('Password copied to clipboard', {
      position: 'top-right',
      autoClose: 2000,
      theme: 'light',
    });
    setTimeout(() => {
      setHasCopied(false);
    }, 1500);
  };

  const getStrengthColor = () => {
    if (strength === 'Very Strong') return 'text-emerald-600';
    if (strength === 'Strong') return 'text-teal-600';
    if (strength === 'Moderate') return 'text-amber-600';
    return 'text-rose-600';
  };

  const getStrengthBarWidth = () => {
    if (strength === 'Very Strong') return '100%';
    if (strength === 'Strong') return '75%';
    if (strength === 'Moderate') return '50%';
    return '25%';
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4 sm:space-y-5">
      {/* Contextual Back Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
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

        {/* Entropy Source Switcher */}
        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px]">
          <button
            type="button"
            onClick={() => setEntropySource('local')}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              entropySource === 'local' ? 'bg-white text-emerald-700 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Local CSPRNG
          </button>
          <button
            type="button"
            onClick={() => setEntropySource('backend')}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              entropySource === 'backend' ? 'bg-white text-emerald-700 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Backend CSPRNG
          </button>
        </div>
      </div>

      {/* Main Generator Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm">
        <div className="border-b border-slate-200 pb-3.5 sm:pb-4 mb-4 sm:mb-5 flex items-start sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 tracking-tight">
              Password Generator
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {entropySource === 'local'
                ? 'Powered by browser Web Crypto CSPRNG (crypto.getRandomValues)'
                : 'Powered by Node.js cryptographic entropy (crypto.randomInt)'}
            </p>
          </div>
          <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded shrink-0">
            {entropyBits} bits
          </span>
        </div>

        {/* Generated Password Box */}
        <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-base sm:text-lg font-semibold text-slate-900 select-all tracking-wider break-all">
              {isLoading ? (
                <span className="text-slate-400 animate-pulse">Generating secure key...</span>
              ) : (
                generatedPassword
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-1.5 shrink-0">
            {/* Re-generate icon button */}
            <button
              onClick={generateNextPassword}
              disabled={isLoading}
              className="p-2 rounded-lg bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-900 border border-slate-200 transition-colors cursor-pointer shadow-xs disabled:opacity-60"
              title="Generate New"
            >
              <svg
                className={`w-4 h-4 ${isLoading ? 'animate-spin text-emerald-600' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
            </button>

            {/* Copy Button with micro-interaction checkmark swap */}
            <button
              onClick={handleCopy}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-all cursor-pointer shadow-xs ${
                hasCopied
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 font-semibold'
                  : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700 hover:text-slate-900'
              }`}
              title="Copy to clipboard"
            >
              {hasCopied ? (
                <>
                  <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                  </svg>
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                    />
                  </svg>
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Strength & Estimated Crack Time */}
        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">Strength:</span>
              <span className={`font-semibold ${getStrengthColor()}`}>{strength}</span>
            </div>
            <div className="text-slate-500 text-[11px] font-mono">
              Time to crack: <span className="text-slate-800 font-medium">{crackTimeEstimate}</span>
            </div>
          </div>
          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 rounded-full ${
                strength === 'Very Strong'
                  ? 'bg-emerald-500'
                  : strength === 'Strong'
                  ? 'bg-teal-500'
                  : 'bg-amber-500'
              }`}
              style={{ width: getStrengthBarWidth() }}
            />
          </div>
        </div>

        {/* Length Slider: Strictly 8 to 16 */}
        <div className="mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-slate-200 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <label className="font-medium text-slate-700">
              Length: <span className="font-mono text-emerald-600 font-bold text-sm">{length}</span>
            </label>
            <span className="text-[11px] text-slate-400 font-mono">Clamped 8 – 16</span>
          </div>
          <input
            type="range"
            min="8"
            max="16"
            step="1"
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
            className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-emerald-600"
          />
          <div className="flex justify-between text-[10px] text-slate-400 font-mono px-0.5">
            <span>8</span>
            <span>10</span>
            <span>12</span>
            <span>14</span>
            <span>16</span>
          </div>
        </div>

        {/* Character Set Checkboxes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-5">
          <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100/70 hover:border-slate-300 cursor-pointer text-xs transition-colors">
            <input
              type="checkbox"
              checked={uppercase}
              onChange={() => handleToggleCharset(setUppercase, uppercase)}
              className="w-3.5 h-3.5 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500"
            />
            <span className="text-slate-700 font-medium">Uppercase (A-Z)</span>
          </label>

          <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100/70 hover:border-slate-300 cursor-pointer text-xs transition-colors">
            <input
              type="checkbox"
              checked={lowercase}
              onChange={() => handleToggleCharset(setLowercase, lowercase)}
              className="w-3.5 h-3.5 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500"
            />
            <span className="text-slate-700 font-medium">Lowercase (a-z)</span>
          </label>

          <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100/70 hover:border-slate-300 cursor-pointer text-xs transition-colors">
            <input
              type="checkbox"
              checked={numbers}
              onChange={() => handleToggleCharset(setNumbers, numbers)}
              className="w-3.5 h-3.5 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500"
            />
            <span className="text-slate-700 font-medium">Numbers (0-9)</span>
          </label>

          <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100/70 hover:border-slate-300 cursor-pointer text-xs transition-colors">
            <input
              type="checkbox"
              checked={symbols}
              onChange={() => handleToggleCharset(setSymbols, symbols)}
              className="w-3.5 h-3.5 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500"
            />
            <span className="text-slate-700 font-medium">Symbols (!@#$)</span>
          </label>
        </div>

        {/* Use in Vault Action */}
        <div className="mt-5 sm:mt-6 pt-4 border-t border-slate-200 flex justify-end">
          <button
            onClick={() => onUseInVault(generatedPassword)}
            disabled={!generatedPassword || isLoading}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-60"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            <span>Use in Vault</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default GeneratorTab;