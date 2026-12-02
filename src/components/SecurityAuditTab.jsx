import React, { useState } from 'react';
import { performSecurityAudit, extractCleanDomain, getFaviconUrl } from '../utils/crypto';

const SecurityAuditTab = ({
  passwords = [],
  onFixPassword = () => {},
  onBack = () => {},
}) => {
  const audit = performSecurityAudit(passwords);
  const [filterType, setFilterType] = useState('all'); // 'all' | 'weak' | 'reused' | 'duplicates'

  const filteredItems = audit.flaggedItems.filter((item) => {
    if (filterType === 'weak') {
      return item.issues.some(
        (issue) =>
          issue.includes('characters') ||
          issue.includes('special') ||
          issue.includes('entropy')
      );
    }
    if (filterType === 'reused') {
      return item.issues.some((issue) => issue.includes('Reused'));
    }
    if (filterType === 'duplicates') {
      return item.issues.some(
        (issue) => issue.includes('Duplicate') || issue.includes('Unencrypted')
      );
    }
    return true;
  });

  return (
    <div className="max-w-4xl mx-auto space-y-4 sm:space-y-6">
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

        <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-mono font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 rounded-lg">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
          <span>100% Local Browser Audit · Zero Network Leakage</span>
        </span>
      </div>

      {/* Health Score Overview Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6">
          <div className="space-y-1">
            <span className="text-[11px] sm:text-xs font-medium text-slate-400 uppercase tracking-wider">
              Zero-Knowledge Vault Health
            </span>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
              Security Score &bull; <span className={audit.gradeColor}>{audit.grade}</span>
            </h2>
            <p className="text-xs text-slate-500 max-w-md">
              Evaluates password entropy, reuse, duplicate accounts, and encryption status locally in browser memory.
            </p>
          </div>

          <div className="flex items-center gap-3.5 sm:gap-4 bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-200 shrink-0">
            <div className="relative w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center shrink-0">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
                <path
                  className="text-slate-200"
                  strokeWidth="3.5"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className={`${
                    audit.healthScore >= 80
                      ? 'text-emerald-600'
                      : audit.healthScore >= 50
                      ? 'text-amber-500'
                      : 'text-rose-500'
                  } transition-all duration-700 ease-out`}
                  strokeDasharray={`${audit.healthScore}, 100`}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
              </svg>
              <span className="absolute text-base sm:text-lg font-bold font-mono text-slate-900">
                {audit.healthScore}%
              </span>
            </div>

            <div className="space-y-0.5">
              <span className="text-[11px] text-slate-400 block font-medium">Status</span>
              <span
                className={`text-sm font-semibold ${
                  audit.healthScore >= 80
                    ? 'text-emerald-600'
                    : audit.healthScore >= 50
                    ? 'text-amber-600'
                    : 'text-rose-600'
                }`}
              >
                {audit.healthScore >= 80
                  ? 'Protected'
                  : audit.healthScore >= 50
                  ? 'Vulnerabilities Found'
                  : 'Critical Risk'}
              </span>
              <span className="text-[11px] text-slate-500 block">
                {audit.flaggedItems.length === 0
                  ? '0 accounts at risk'
                  : `${audit.flaggedItems.length} accounts need review`}
              </span>
            </div>
          </div>
        </div>

        {/* 5-Metric Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3 mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-slate-200">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] text-slate-500 block">Total Items</span>
            <span className="text-lg font-bold font-mono text-slate-900 mt-0.5 block">
              {audit.totalCount}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] text-slate-500 block">Weak</span>
            <span className="text-lg font-bold font-mono text-amber-600 mt-0.5 block">
              {audit.weakCount}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] text-slate-500 block">Reused</span>
            <span className="text-lg font-bold font-mono text-rose-600 mt-0.5 block">
              {audit.reusedCount}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] text-slate-500 block">Unencrypted</span>
            <span className="text-lg font-bold font-mono text-orange-600 mt-0.5 block">
              {audit.unencryptedCount}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 col-span-2 sm:col-span-1">
            <span className="text-[11px] text-slate-500 block">Safe & Unique</span>
            <span className="text-lg font-bold font-mono text-emerald-600 mt-0.5 block">
              {audit.strongCount}
            </span>
          </div>
        </div>
      </div>

      {/* Flagged Accounts List with Actionable Recommendations */}
      {audit.flaggedItems.length > 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Accounts Requiring Attention ({audit.flaggedItems.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Detected locally via entropy, reuse, duplicate, and encryption checks
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 self-start sm:self-auto">
              <button
                onClick={() => setFilterType('all')}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-all cursor-pointer ${
                  filterType === 'all' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                All
              </button>
              <button
                onClick={() => setFilterType('reused')}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-all cursor-pointer ${
                  filterType === 'reused' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Reused
              </button>
              <button
                onClick={() => setFilterType('weak')}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-all cursor-pointer ${
                  filterType === 'weak' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Weak
              </button>
              <button
                onClick={() => setFilterType('duplicates')}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-all cursor-pointer ${
                  filterType === 'duplicates' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Duplicates / Legacy
              </button>
            </div>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {filteredItems.map((item) => {
              const cleanDomain = extractCleanDomain(item.site);
              const faviconUrl = getFaviconUrl(item.site);

              return (
                <div
                  key={item.id}
                  className="py-3.5 flex flex-col gap-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0 shadow-xs">
                        {faviconUrl ? (
                          <img
                            src={faviconUrl}
                            alt={cleanDomain || 'site'}
                            className="w-4 h-4 object-contain"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : (
                          <span className="font-semibold text-xs text-slate-500">
                            {(cleanDomain?.[0] || 'V').toUpperCase()}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <span className="font-medium text-xs text-slate-900 block truncate">
                          {cleanDomain || item.site}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono block truncate">
                          {item.username}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-end">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.issues.map((issue, idx) => (
                          <span
                            key={idx}
                            className={`text-[11px] px-2 py-0.5 rounded border font-medium ${
                              item.severity === 'critical'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {issue}
                          </span>
                        ))}
                      </div>

                      <button
                        onClick={() => onFixPassword(item)}
                        className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 hover:text-slate-900 shadow-xs transition-colors cursor-pointer shrink-0 text-center"
                      >
                        Fix Credential
                      </button>
                    </div>
                  </div>

                  {item.recommendations && item.recommendations.length > 0 && (
                    <div className="sm:pl-11 text-[11px] text-slate-600 bg-slate-50 border border-slate-200/70 rounded-lg px-3 py-2">
                      <span className="font-semibold text-slate-700">Recommendation: </span>
                      <span>{item.recommendations.join(' • ')}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center shadow-sm">
          <div className="w-10 h-10 mx-auto rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 mb-3">
            ✓
          </div>
          <h3 className="text-sm font-semibold text-slate-900">All Credentials Pass Local Audit</h3>
          <p className="text-xs text-slate-500 mt-1">
            No weak, reused, duplicate, or unencrypted entries detected in your vault.
          </p>
        </div>
      )}
    </div>
  );
};

export default SecurityAuditTab;