/**
 * Real Zero-Knowledge Client-Side Cryptography, Audit, Generator & Vault Utilities
 * Uses the standard Web Crypto API (window.crypto.subtle)
 * - Key Derivation: PBKDF2 with SHA-256, 16-byte random salt, 310,000 iterations -> AES-GCM 256-bit CryptoKey
 * - Encryption: AES-256-GCM with a unique 12-byte random IV per encryption operation
 * - Storage Format: { ciphertext, iv, salt, version: 'aes-256-gcm-v1' } (Base64 encoded)
 */

export const PBKDF2_ITERATIONS = 310000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const CRYPTO_VERSION = 'aes-256-gcm-v1';
export const VERIFIER_CANARY = 'PASSGRID_ZERO_KNOWLEDGE_VERIFIER_V1';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function getCrypto() {
  const cryptoObj = globalThis?.crypto;
  if (!cryptoObj || !cryptoObj.subtle || !cryptoObj.getRandomValues) {
    throw new Error('Web Crypto API (crypto.subtle) is not available in this environment.');
  }
  return cryptoObj;
}

/**
 * Encodes an ArrayBuffer or Uint8Array into a Base64 string.
 */
export function arrayBufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Decodes a Base64 string into a Uint8Array.
 */
export function base64ToUint8Array(base64) {
  if (typeof base64 !== 'string' || !base64) {
    throw new Error('Invalid Base64 input.');
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Generates a cryptographically random 16-byte salt.
 */
export function generateSalt() {
  const cryptoObj = getCrypto();
  return cryptoObj.getRandomValues(new Uint8Array(SALT_BYTES));
}

/**
 * Generates a cryptographically random 12-byte IV for AES-GCM.
 */
export function generateIV() {
  const cryptoObj = getCrypto();
  return cryptoObj.getRandomValues(new Uint8Array(IV_BYTES));
}

/**
 * Imports the user's Master Key string into a non-extractable PBKDF2 CryptoKey.
 */
export async function importMasterKey(masterKey) {
  if (typeof masterKey !== 'string' || masterKey.length === 0) {
    throw new Error('Master Key is required.');
  }
  const cryptoObj = getCrypto();
  return cryptoObj.subtle.importKey(
    'raw',
    textEncoder.encode(masterKey),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
}

/**
 * Derives a non-extractable 256-bit AES-GCM CryptoKey using PBKDF2-SHA256 (310,000 iterations).
 * @param {string | CryptoKey} masterKeyOrPbkdf2Key - Master Key string or imported PBKDF2 CryptoKey
 * @param {Uint8Array | string} salt - 16-byte salt (Uint8Array or Base64 string)
 */
export async function deriveAESKey(masterKeyOrPbkdf2Key, salt) {
  const cryptoObj = getCrypto();
  const baseKey =
    typeof masterKeyOrPbkdf2Key === 'string'
      ? await importMasterKey(masterKeyOrPbkdf2Key)
      : masterKeyOrPbkdf2Key;

  if (!baseKey) {
    throw new Error('Active Master Key material is missing.');
  }

  const saltBytes = typeof salt === 'string' ? base64ToUint8Array(salt) : salt;
  if (!(saltBytes instanceof Uint8Array) || saltBytes.byteLength !== SALT_BYTES) {
    throw new Error(`Invalid salt length: expected ${SALT_BYTES} bytes.`);
  }

  return cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a vault item payload (e.g. { password, notes }) using AES-256-GCM.
 * Generates a unique 12-byte random IV for every operation and a 16-byte random salt
 * (unless pre-derived key + salt is supplied).
 *
 * @param {object | string} payload
 * @param {string | CryptoKey} masterKeyOrPbkdf2Key
 * @param {{ salt?: string | Uint8Array, aesKey?: CryptoKey }} [options]
 * @returns {Promise<{ ciphertext: string, iv: string, salt: string, version: string }>}
 */
export async function encryptPayload(payload, masterKeyOrPbkdf2Key, options = {}) {
  const cryptoObj = getCrypto();
  const ivBytes = generateIV();

  let saltBytes;
  let aesKey = options.aesKey || null;

  if (options.salt) {
    saltBytes = typeof options.salt === 'string' ? base64ToUint8Array(options.salt) : options.salt;
  } else {
    saltBytes = generateSalt();
  }

  if (!aesKey) {
    aesKey = await deriveAESKey(masterKeyOrPbkdf2Key, saltBytes);
  }

  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const encodedPlaintext = textEncoder.encode(serialized);

  const encryptedBuffer = await cryptoObj.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
    },
    aesKey,
    encodedPlaintext
  );

  return {
    ciphertext: arrayBufferToBase64(encryptedBuffer),
    iv: arrayBufferToBase64(ivBytes),
    salt: arrayBufferToBase64(saltBytes),
    version: CRYPTO_VERSION,
  };
}

/**
 * Decrypts a `{ ciphertext, iv, salt, version }` payload using the stored salt and
 * active Master Key material (or cached derived AES-GCM CryptoKey).
 *
 * @param {{ ciphertext: string, iv: string, salt: string, version: string }} encryptedData
 * @param {string | CryptoKey} masterKeyOrPbkdf2Key
 * @param {Map<string, CryptoKey>} [keyCache]
 * @returns {Promise<any>}
 */
export async function decryptPayload(encryptedData, masterKeyOrPbkdf2Key, keyCache = null) {
  if (!isEncryptedRecord(encryptedData)) {
    throw new Error('Record is not in a supported encrypted format.');
  }

  const cryptoObj = getCrypto();
  const ivBytes = base64ToUint8Array(encryptedData.iv);
  const ciphertextBytes = base64ToUint8Array(encryptedData.ciphertext);

  if (ivBytes.byteLength !== IV_BYTES) {
    throw new Error(`Invalid IV length: expected ${IV_BYTES} bytes.`);
  }

  let aesKey = keyCache?.get(encryptedData.salt) || null;
  if (!aesKey) {
    aesKey = await deriveAESKey(masterKeyOrPbkdf2Key, encryptedData.salt);
    if (keyCache) {
      keyCache.set(encryptedData.salt, aesKey);
    }
  }

  const decryptedBuffer = await cryptoObj.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
    },
    aesKey,
    ciphertextBytes
  );

  const decodedText = textDecoder.decode(decryptedBuffer);
  try {
    return JSON.parse(decodedText);
  } catch {
    return decodedText;
  }
}

/**
 * Creates an encrypted canary verifier token for the user's profile so
 * entered Master Keys can be verified locally without ever storing the Master Key.
 */
export async function createMasterKeyVerifier(masterKey) {
  const pbkdf2Key = await importMasterKey(masterKey);
  const saltBytes = generateSalt();
  const aesKey = await deriveAESKey(pbkdf2Key, saltBytes);
  const verifier = await encryptPayload(
    { canary: VERIFIER_CANARY, createdAt: new Date().toISOString() },
    pbkdf2Key,
    { salt: saltBytes, aesKey }
  );

  return {
    verifier,
    pbkdf2Key,
    aesKey,
    salt: verifier.salt,
  };
}

/**
 * Verifies an entered Master Key against the user's stored encrypted verifier token.
 * Returns non-extractable CryptoKey handles if valid; returns { valid: false } if invalid.
 */
export async function verifyMasterKey(masterKey, verifierObj) {
  if (!masterKey || !isEncryptedRecord(verifierObj)) {
    return { valid: false, pbkdf2Key: null, aesKey: null, salt: null };
  }

  try {
    const pbkdf2Key = await importMasterKey(masterKey);
    const aesKey = await deriveAESKey(pbkdf2Key, verifierObj.salt);
    const cache = new Map([[verifierObj.salt, aesKey]]);
    const decoded = await decryptPayload(verifierObj, pbkdf2Key, cache);

    if (decoded && decoded.canary === VERIFIER_CANARY) {
      return {
        valid: true,
        pbkdf2Key,
        aesKey,
        salt: verifierObj.salt,
      };
    }
    return { valid: false, pbkdf2Key: null, aesKey: null, salt: null };
  } catch {
    return { valid: false, pbkdf2Key: null, aesKey: null, salt: null };
  }
}

/**
 * Checks whether a vault record or verifier object has valid AES-256-GCM metadata.
 */
export function isEncryptedRecord(record) {
  return Boolean(
    record &&
      record.version === CRYPTO_VERSION &&
      typeof record.ciphertext === 'string' &&
      record.ciphertext.length > 0 &&
      typeof record.iv === 'string' &&
      record.iv.length > 0 &&
      typeof record.salt === 'string' &&
      record.salt.length > 0
  );
}

/**
 * Extracts a clean domain from a URL or site string for favicon retrieval.
 * Examples:
 *   "https://github.com/login" -> "github.com"
 *   "http://www.google.com" -> "google.com"
 *   "sub.example.co.uk" -> "sub.example.co.uk"
 *   "netflix" -> "netflix.com"
 */
export function extractCleanDomain(siteInput) {
  if (!siteInput || typeof siteInput !== 'string') return '';
  let str = siteInput.trim().toLowerCase();

  // Remove protocol
  str = str.replace(/^https?:\/\//i, '');
  // Remove credentials or www
  str = str.replace(/^www\./i, '');
  // Remove paths, query strings, and fragments
  str = str.split('/')[0].split('?')[0].split('#')[0];
  // Remove port if present
  str = str.split(':')[0];

  // If no dot exists (e.g. user just typed "github" or "netflix"), append .com for favicon fetching
  if (str && !str.includes('.')) {
    return `${str}.com`;
  }
  return str;
}

/**
 * Returns Google Favicon URL with 64px resolution
 */
export function getFaviconUrl(siteInput) {
  const cleanDomain = extractCleanDomain(siteInput);
  if (!cleanDomain) return null;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(cleanDomain)}&sz=64`;
}

/**
 * Validates backend password rules (required by backend/server.js):
 * 1. No spaces
 * 2. At least one uppercase letter
 * 3. At least one lowercase letter
 * 4. At least one digit
 * 5. At least one special character
 */
export function checkBackendRules(pwd) {
  if (!pwd || typeof pwd !== 'string') {
    return 'Password is required.';
  }
  if (/\s/.test(pwd)) {
    return 'Password must not contain spaces.';
  }
  if (!/[A-Z]/.test(pwd)) {
    return 'Password must contain at least one uppercase letter (A-Z).';
  }
  if (!/[a-z]/.test(pwd)) {
    return 'Password must contain at least one lowercase letter (a-z).';
  }
  if (!/[0-9]/.test(pwd)) {
    return 'Password must contain at least one digit (0-9).';
  }
  if (!/[^A-Za-z0-9\s]/.test(pwd)) {
    return 'Password must contain at least one special character (!@#$%^&*).';
  }
  return null;
}

/**
 * Password Strength Evaluator (0 - 100%)
 */
export function calculatePasswordStrength(pwd) {
  if (!pwd) {
    return {
      score: 0,
      label: 'None',
      color: 'text-slate-500',
      barColor: 'bg-slate-700',
      rules: {
        hasUpper: false,
        hasLower: false,
        hasNumber: false,
        hasSpecial: false,
        noSpaces: false,
        minLen: false,
      },
    };
  }

  let score = 0;
  const hasUpper = /[A-Z]/.test(pwd);
  const hasLower = /[a-z]/.test(pwd);
  const hasNumber = /[0-9]/.test(pwd);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(pwd);
  const noSpaces = !/\s/.test(pwd);
  const minLen = pwd.length >= 8;

  // Length scoring
  if (pwd.length >= 8) score += 20;
  if (pwd.length >= 12) score += 15;
  if (pwd.length >= 16) score += 15;

  // Character variety scoring
  if (hasUpper) score += 12;
  if (hasLower) score += 12;
  if (hasNumber) score += 13;
  if (hasSpecial) score += 13;

  // Deductions
  if (!noSpaces) score = Math.max(0, score - 20);
  if (pwd.length < 6) score = Math.min(score, 15);

  score = Math.min(100, Math.max(0, score));

  let label = 'Very Weak';
  let color = 'text-rose-600';
  let barColor = 'bg-rose-500';

  if (score >= 85) {
    label = 'Unbreakable';
    color = 'text-emerald-600';
    barColor = 'bg-emerald-500';
  } else if (score >= 70) {
    label = 'Strong';
    color = 'text-teal-600';
    barColor = 'bg-teal-500';
  } else if (score >= 50) {
    label = 'Moderate';
    color = 'text-amber-600';
    barColor = 'bg-amber-500';
  } else if (score >= 30) {
    label = 'Weak';
    color = 'text-orange-600';
    barColor = 'bg-orange-500';
  }

  return {
    score,
    label,
    color,
    barColor,
    rules: {
      hasUpper,
      hasLower,
      hasNumber,
      hasSpecial,
      noSpaces,
      minLen,
    },
  };
}

/**
 * Cryptographically uniform random integer in [0, maxExclusive) using Web Crypto API.
 */
function secureRandomInt(maxExclusive) {
  if (maxExclusive <= 0) return 0;
  const cryptoObj = globalThis?.crypto;
  if (!cryptoObj?.getRandomValues) {
    throw new Error('Cryptographically secure random generator is unavailable.');
  }
  const range = 0x100000000;
  const limit = range - (range % maxExclusive);
  const buf = new Uint32Array(1);
  let val;
  do {
    cryptoObj.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % maxExclusive;
}

/**
 * Local Zero-Knowledge Security Audit Engine:
 * Analyzes decrypted vault items 100% locally in browser memory and computes
 * health score, entropy, weak/reused/duplicate/unencrypted metrics, and recommendations.
 */
export function performSecurityAudit(passwordList = []) {
  if (!passwordList || passwordList.length === 0) {
    return {
      healthScore: 100,
      totalCount: 0,
      weakCount: 0,
      reusedCount: 0,
      duplicateAccountCount: 0,
      unencryptedCount: 0,
      strongCount: 0,
      grade: 'A+',
      gradeColor: 'text-emerald-600',
      flaggedItems: [],
      reusedGroups: {},
    };
  }

  const totalCount = passwordList.length;
  const reusedGroups = {};
  const accountGroups = {};

  // Group by password (reuse) and by domain+username (duplicate accounts)
  passwordList.forEach((item) => {
    const pwd = item.password || '';
    if (!reusedGroups[pwd]) {
      reusedGroups[pwd] = [];
    }
    reusedGroups[pwd].push(item);

    const domainKey = extractCleanDomain(item.site || '') || (item.site || '').trim().toLowerCase();
    const userKey = (item.username || '').trim().toLowerCase();
    const accountSig = `${domainKey}::${userKey}`;
    if (!accountGroups[accountSig]) {
      accountGroups[accountSig] = [];
    }
    accountGroups[accountSig].push(item);
  });

  let weakCount = 0;
  let unencryptedCount = 0;
  let duplicateAccountCount = 0;
  let strongCount = 0;
  const flaggedMap = new Map();

  passwordList.forEach((item) => {
    const pwd = item.password || '';
    const strength = calculatePasswordStrength(pwd);
    const entropyStats = evaluatePasswordEntropy(pwd);
    const issues = [];
    const recommendations = [];

    const isWeak =
      pwd.length < 8 ||
      !/[A-Z]/.test(pwd) ||
      !/[a-z]/.test(pwd) ||
      !/[0-9]/.test(pwd) ||
      !/[^A-Za-z0-9\s]/.test(pwd) ||
      strength.score < 60;

    if (pwd.length < 8) {
      issues.push('Length under 8 characters');
      recommendations.push('Increase length to at least 12 characters');
    }
    if (!/[^A-Za-z0-9\s]/.test(pwd)) {
      issues.push('Missing special character (!@#$)');
      recommendations.push('Include at least one symbol (!@#$%^&*)');
    }
    if (strength.score < 60) {
      issues.push(`Low entropy (${entropyStats.entropy} bits)`);
      recommendations.push('Replace with a CSPRNG-generated 14–16 character password');
    }

    const group = reusedGroups[pwd] || [];
    if (group.length > 1) {
      issues.push(`Reused across ${group.length} accounts`);
      recommendations.push('Generate a unique password so a single breach stays isolated');
    }

    const domainKey = extractCleanDomain(item.site || '') || (item.site || '').trim().toLowerCase();
    const userKey = (item.username || '').trim().toLowerCase();
    const dupGroup = accountGroups[`${domainKey}::${userKey}`] || [];
    if (dupGroup.length > 1) {
      duplicateAccountCount++;
      issues.push(`Duplicate account entry (${dupGroup.length}x)`);
      recommendations.push('Verify or consolidate duplicate credentials for this site & username');
    }

    if (item.isEncrypted === false) {
      unencryptedCount++;
      issues.push('Unencrypted legacy record');
      recommendations.push('Click Migrate in Vault to encrypt with AES-256-GCM + PBKDF2');
    }

    if (isWeak) {
      weakCount++;
    }

    if (issues.length > 0) {
      flaggedMap.set(item.id, {
        ...item,
        issues,
        recommendations: Array.from(new Set(recommendations)),
        entropy: entropyStats.entropy,
        strength,
        severity: pwd.length < 8 || issues.length >= 2 || item.isEncrypted === false ? 'critical' : 'warning',
      });
    } else {
      strongCount++;
    }
  });

  // Count items with reused passwords
  let reusedCount = 0;
  Object.values(reusedGroups).forEach((group) => {
    if (group.length > 1) {
      reusedCount += group.length;
    }
  });

  // Calculate Health Score: 100 max, penalized by weak, reused, and unencrypted ratios
  const weakPenalty = (weakCount / totalCount) * 45;
  const reusePenalty = (reusedCount / totalCount) * 35;
  const unencryptedPenalty = (unencryptedCount / totalCount) * 20;
  const healthScore = Math.max(5, Math.round(100 - weakPenalty - reusePenalty - unencryptedPenalty));

  let grade = 'A+';
  let gradeColor = 'text-emerald-600';
  if (healthScore < 50) {
    grade = 'Critical (F)';
    gradeColor = 'text-rose-600';
  } else if (healthScore < 70) {
    grade = 'At Risk (C)';
    gradeColor = 'text-orange-600';
  } else if (healthScore < 85) {
    grade = 'Moderate (B)';
    gradeColor = 'text-amber-600';
  } else if (healthScore < 95) {
    grade = 'Good (A)';
    gradeColor = 'text-teal-600';
  }

  return {
    healthScore,
    totalCount,
    weakCount,
    reusedCount,
    duplicateAccountCount,
    unencryptedCount,
    strongCount,
    grade,
    gradeColor,
    flaggedItems: Array.from(flaggedMap.values()),
    reusedGroups,
  };
}

/**
 * Estimates cryptographic entropy (bits) and offline brute-force crack time locally.
 */
export function evaluatePasswordEntropy(pwd = '') {
  if (!pwd) {
    return { entropy: 0, strength: 'Weak', crackTimeEstimate: 'Instant (< 1 second)' };
  }
  let poolSize = 0;
  if (/[A-Z]/.test(pwd)) poolSize += 26;
  if (/[a-z]/.test(pwd)) poolSize += 26;
  if (/[0-9]/.test(pwd)) poolSize += 10;
  if (/[^A-Za-z0-9\s]/.test(pwd)) poolSize += 26;
  if (poolSize === 0) poolSize = 26;

  const entropy = Math.round(pwd.length * Math.log2(poolSize));
  const combinations = Math.pow(poolSize, pwd.length);
  const secondsToCrack = combinations / (2 * 1e11);

  let crackTimeEstimate = 'Trillions of years';
  if (secondsToCrack < 1) crackTimeEstimate = 'Instant (< 1 second)';
  else if (secondsToCrack < 60) crackTimeEstimate = `${Math.round(secondsToCrack)} seconds`;
  else if (secondsToCrack < 3600) crackTimeEstimate = `${Math.round(secondsToCrack / 60)} minutes`;
  else if (secondsToCrack < 86400) crackTimeEstimate = `${Math.round(secondsToCrack / 3600)} hours`;
  else if (secondsToCrack < 2592000) crackTimeEstimate = `${Math.round(secondsToCrack / 86400)} days`;
  else if (secondsToCrack < 31536000) crackTimeEstimate = `${Math.round(secondsToCrack / 2592000)} months`;
  else if (secondsToCrack < 3153600000) {
    const years = Math.round(secondsToCrack / 31536000);
    crackTimeEstimate = `${years} year${years === 1 ? '' : 's'}`;
  } else if (secondsToCrack < 315360000000) {
    const centuries = Math.round(secondsToCrack / 3153600000);
    crackTimeEstimate = `${centuries} centur${centuries === 1 ? 'y' : 'ies'}`;
  }

  let strength = 'Moderate';
  if (entropy >= 80) strength = 'Very Strong';
  else if (entropy >= 65) strength = 'Strong';
  else if (entropy < 45) strength = 'Weak';

  return { entropy, strength, crackTimeEstimate };
}

/**
 * Wordlist for Passphrase Generator
 */
const MEMORABLE_WORDS = [
  'quantum', 'falcon', 'nebula', 'horizon', 'shield', 'vortex', 'crystal',
  'summit', 'matrix', 'cipher', 'aurora', 'phoenix', 'harbor', 'stellar',
  'titan', 'zenith', 'cosmic', 'orbit', 'plasma', 'glacier', 'valiant',
  'solaris', 'echo', 'prism', 'pulsar', 'beacon', 'stride', 'vector',
  'zenon', 'thunder', 'obsidian', 'granite', 'cascade', 'monarch', 'atlas',
  'shadow', 'ember', 'tempest', 'breeze', 'dynamo', 'infinity', 'voyager',
  'astral', 'velocity', 'apex', 'lunar', 'radiant', 'nexus', 'spectral',
  'cobalt', 'mirage', 'citadel', 'vanguard', 'sierra', 'quarry', 'zephyr'
];

/**
 * Advanced Password Generator
 */
export function generatePassword({
  length = 16,
  uppercase = true,
  lowercase = true,
  numbers = true,
  symbols = true,
  excludeAmbiguous = false,
  mode = 'random', // 'random' | 'passphrase'
  wordCount = 4,
  separator = '-',
  capitalizeWords = true,
  includeNumber = true,
}) {
  if (mode === 'passphrase') {
    const selected = [];
    for (let i = 0; i < wordCount; i++) {
      let word = MEMORABLE_WORDS[secureRandomInt(MEMORABLE_WORDS.length)];
      if (capitalizeWords) {
        word = word.charAt(0).toUpperCase() + word.slice(1);
      }
      selected.push(word);
    }
    let phrase = selected.join(separator);
    if (includeNumber) {
      phrase += `${separator}${secureRandomInt(900) + 100}!`;
    }
    return phrase;
  }

  // Character sets
  let upperChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let lowerChars = 'abcdefghijklmnopqrstuvwxyz';
  let numberChars = '0123456789';
  let symbolChars = '!@#$%^&*()_+-=[]{}|;:,.<>?';

  if (excludeAmbiguous) {
    upperChars = upperChars.replace(/[OI]/g, '');
    lowerChars = lowerChars.replace(/[ol]/g, '');
    numberChars = numberChars.replace(/[01]/g, '');
  }

  let charPool = '';
  const guaranteed = [];

  if (uppercase) {
    charPool += upperChars;
    guaranteed.push(upperChars[secureRandomInt(upperChars.length)]);
  }
  if (lowercase) {
    charPool += lowerChars;
    guaranteed.push(lowerChars[secureRandomInt(lowerChars.length)]);
  }
  if (numbers) {
    charPool += numberChars;
    guaranteed.push(numberChars[secureRandomInt(numberChars.length)]);
  }
  if (symbols) {
    charPool += symbolChars;
    guaranteed.push(symbolChars[secureRandomInt(symbolChars.length)]);
  }

  // Fallback if nothing selected
  if (!charPool) {
    charPool = lowerChars + numberChars;
    guaranteed.push('a', '1');
  }

  const result = [...guaranteed];
  const targetLen = Math.max(guaranteed.length, length);

  for (let i = guaranteed.length; i < targetLen; i++) {
    result.push(charPool[secureRandomInt(charPool.length)]);
  }

  // Fisher-Yates shuffle
  for (let i = result.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result.join('');
}

/**
 * Export vault items to CSV string
 */
export function exportToCSV(items = []) {
  const header = ['Site', 'Username', 'Password', 'ID'];
  const rows = items.map((item) => [
    `"${(item.site || '').replace(/"/g, '""')}"`,
    `"${(item.username || '').replace(/"/g, '""')}"`,
    `"${(item.password || '').replace(/"/g, '""')}"`,
    `"${(item.id || '').replace(/"/g, '""')}"`,
  ]);
  return [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Export vault items to formatted JSON string
 */
export function exportToJSON(items = []) {
  const payload = {
    vault: 'PassFort Zero-Knowledge Export',
    version: '2.4',
    exportedAt: new Date().toISOString(),
    totalEntries: items.length,
    items: items.map((item) => ({
      id: item.id,
      site: item.site,
      username: item.username,
      password: item.password,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parse CSV text into array of credential objects
 */
export function parseCSV(text) {
  const lines = text.trim().split('\n').filter((l) => l.trim().length > 0);
  if (lines.length <= 1) return [];

  const items = [];
  // Skip header if first row has site/username keywords
  const startIndex = lines[0].toLowerCase().includes('site') || lines[0].toLowerCase().includes('username') ? 1 : 0;

  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i];
    // Simple regex for CSV parsing with quotes
    const matches = line.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g);
    if (matches && matches.length >= 3) {
      const clean = (val) => val.replace(/^"|"$/g, '').replace(/""/g, '"').trim();
      items.push({
        site: clean(matches[0] || ''),
        username: clean(matches[1] || ''),
        password: clean(matches[2] || ''),
      });
    } else {
      // Fallback split by comma
      const parts = line.split(',');
      if (parts.length >= 3) {
        items.push({
          site: parts[0].trim().replace(/^"|"$/g, ''),
          username: parts[1].trim().replace(/^"|"$/g, ''),
          password: parts[2].trim().replace(/^"|"$/g, ''),
        });
      }
    }
  }
  return items;
}
