const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const nodemailer = require('nodemailer');
const { MongoClient, ObjectId } = require('mongodb');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

dotenv.config();

// -------------------------------------------------------------
// Startup Environment Validation (No Hardcoded Secrets)
// -------------------------------------------------------------
const isProduction = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT) || 3000;
const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '24h';

let JWT_SECRET = process.env.JWT_SECRET ? process.env.JWT_SECRET.trim() : '';
if (!JWT_SECRET || JWT_SECRET.length < 16) {
  if (isProduction) {
    console.error('[ENV ERROR] JWT_SECRET is missing or shorter than 16 characters in production. Refusing to start.');
    process.exit(1);
  }
  console.warn(
    '[ENV WARNING] JWT_SECRET is not configured in backend/.env. Generated an ephemeral runtime secret for development only.'
  );
  JWT_SECRET = crypto.randomBytes(64).toString('hex');
}

const mongoUri = process.env.MONGO_URI ? process.env.MONGO_URI.trim() : '';
if (!mongoUri) {
  console.warn('[ENV WARNING] MONGO_URI is not set. Falling back to mongodb://localhost:27017 (or JSON offline mode).');
}
const effectiveMongoUri = mongoUri || 'mongodb://localhost:27017';

const rawFrontendUrls = process.env.FRONTEND_URL ? process.env.FRONTEND_URL.trim() : '';
if (!rawFrontendUrls) {
  console.warn(
    '[ENV WARNING] FRONTEND_URL is not set. Restricting CORS to development origin http://localhost:5173.'
  );
}

const allowedOrigins = new Set(
  (rawFrontendUrls ? rawFrontendUrls.split(',') : ['http://localhost:5173', 'http://127.0.0.1:5173'])
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);
const primaryFrontendUrl = Array.from(allowedOrigins)[0] || 'http://localhost:5173';
const adminEmail = process.env.ADMIN_EMAIL ? process.env.ADMIN_EMAIL.trim().toLowerCase() : '';

const app = express();
app.set('trust proxy', 1);

// Security HTTP headers
app.use(helmet());

// Strict CORS configuration
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.trim().replace(/\/+$/, '');
      if (allowedOrigins.has(normalizedOrigin)) {
        return callback(null, true);
      }
      if (!isProduction && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(normalizedOrigin)) {
        return callback(null, true);
      }
      return callback(new Error('CORS policy: Origin not allowed.'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '1mb' }));

// Rate limiters on authentication & password reset endpoints
const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts from this IP. Please try again in 15 minutes.',
  },
});

// -------------------------------------------------------------
// MongoDB (PassCb) & Conflict-Safe JSON Fallback
// -------------------------------------------------------------
const client = new MongoClient(effectiveMongoUri, { serverSelectionTimeoutMS: 2000 });
const dbName = 'PassCb';

const backupFile = path.join(__dirname, 'passwords.json');
const usersFile = path.join(__dirname, 'users.json');
let isOfflineMode = false;
let isSyncInProgress = false;

// Track offline mutations so deletes/updates reconcile accurately on MongoDB reconnect
const pendingOfflineOps = {
  upsertedPasswordIds: new Set(),
  deletedPasswords: new Map(), // id -> { userId, deletedAtMs }
  upsertedUserEmails: new Set(),
};

function parseTimeMs(val) {
  if (!val) return 0;
  const ms = new Date(val).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function readBackup() {
  try {
    if (fs.existsSync(backupFile)) {
      const text = fs.readFileSync(backupFile, 'utf-8');
      const parsed = JSON.parse(text || '[]');
      return Array.isArray(parsed) ? deduplicatePasswordsById(parsed) : [];
    }
  } catch (err) {
    console.error('Error reading passwords backup file:', err.message);
  }
  return [];
}

function writeBackup(items) {
  try {
    const deduped = deduplicatePasswordsById(Array.isArray(items) ? items : []);
    const tmpFile = `${backupFile}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(deduped, null, 2), 'utf-8');
    fs.renameSync(tmpFile, backupFile);
  } catch (err) {
    console.error('Error writing passwords backup file:', err.message);
  }
}

function readUsersBackup() {
  try {
    if (fs.existsSync(usersFile)) {
      const text = fs.readFileSync(usersFile, 'utf-8');
      const parsed = JSON.parse(text || '[]');
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (err) {
    console.error('Error reading users backup file:', err.message);
  }
  return [];
}

function writeUsersBackup(users) {
  try {
    const tmpFile = `${usersFile}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(Array.isArray(users) ? users : [], null, 2), 'utf-8');
    fs.renameSync(tmpFile, usersFile);
  } catch (err) {
    console.error('Error writing users backup file:', err.message);
  }
}

function isValidEncryptedEnvelope(obj) {
  return Boolean(
    obj &&
      obj.version === 'aes-256-gcm-v1' &&
      typeof obj.ciphertext === 'string' &&
      obj.ciphertext.length > 0 &&
      typeof obj.iv === 'string' &&
      obj.iv.length > 0 &&
      typeof obj.salt === 'string' &&
      obj.salt.length > 0
  );
}

function pickPreferredRecord(a, b) {
  const tsA = parseTimeMs(a.updatedAt);
  const tsB = parseTimeMs(b.updatedAt);
  if (tsA !== tsB) {
    return tsA > tsB ? a : b;
  }
  const encA = isValidEncryptedEnvelope(a);
  const encB = isValidEncryptedEnvelope(b);
  if (encA !== encB) {
    return encA ? a : b;
  }
  return b;
}

function deduplicatePasswordsById(items) {
  const map = new Map();
  for (const item of items) {
    if (!item || !item.id) continue;
    if (!map.has(item.id)) {
      map.set(item.id, item);
    } else {
      map.set(item.id, pickPreferredRecord(map.get(item.id), item));
    }
  }
  return Array.from(map.values());
}

function getCanonicalUserId(user) {
  if (!user) return '';
  return (user.id || user._id?.toString() || '').toString();
}

function stripMongoId(doc) {
  if (!doc) return doc;
  const copy = { ...doc };
  delete copy._id;
  return copy;
}

function formatAuthUser(user, fallbackId = null) {
  const id = getCanonicalUserId(user) || (fallbackId || '').toString();
  const verifier = isValidEncryptedEnvelope(user?.masterKeyVerifier)
    ? {
        ciphertext: user.masterKeyVerifier.ciphertext,
        iv: user.masterKeyVerifier.iv,
        salt: user.masterKeyVerifier.salt,
        version: user.masterKeyVerifier.version,
      }
    : null;

  return {
    id,
    email: user?.email || '',
    hasMasterKey: Boolean(verifier),
    masterKeyVerifier: verifier,
  };
}

// Sanitize & validate inputs
function sanitizeEmail(email) {
  if (typeof email !== 'string') return null;
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  return trimmed;
}

function checkPasswordRules(pwd) {
  if (!pwd || typeof pwd !== 'string') {
    return 'Password is required.';
  }
  if (pwd.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (pwd.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  if (/\s/.test(pwd)) {
    return 'Password must not contain spaces.';
  }
  if (!/[A-Z]/.test(pwd)) {
    return 'Password must contain at least one uppercase letter.';
  }
  if (!/[a-z]/.test(pwd)) {
    return 'Password must contain at least one lowercase letter.';
  }
  if (!/[0-9]/.test(pwd)) {
    return 'Password must contain at least one digit.';
  }
  if (!/[^A-Za-z0-9\s]/.test(pwd)) {
    return 'Password must contain at least one special character.';
  }
  return null;
}

function userOwnershipFilter(userId) {
  return {
    $or: [
      { userId },
      ...(ObjectId.isValid(userId) ? [{ userId: new ObjectId(userId) }] : []),
    ],
  };
}

function userLookupFilter(userId) {
  return {
    $or: [
      { id: userId },
      ...(ObjectId.isValid(userId) ? [{ _id: new ObjectId(userId) }] : []),
    ],
  };
}

// Helper to migrate legacy 'user-ankita-main' records to the first registered user
function claimLegacyPasswords(newUserId) {
  const list = readBackup();
  let updated = false;
  for (const item of list) {
    if (item.userId === 'user-ankita-main') {
      item.userId = newUserId;
      updated = true;
    }
  }
  if (updated) {
    writeBackup(list);
  }
}

// -------------------------------------------------------------
// Bidirectional Timestamp-Safe Sync (MongoDB <-> JSON Backup)
// -------------------------------------------------------------
async function syncMongoAndJsonBackup() {
  if (isSyncInProgress || isOfflineMode) return;
  isSyncInProgress = true;
  try {
    const db = client.db(dbName);
    const usersCollection = db.collection('users');
    const passwordsCollection = db.collection('passwords');

    // 1. Reconcile Users (match by email; newer updatedAt wins)
    const jsonUsers = readUsersBackup();
    const mongoUsers = await usersCollection.find({}).toArray();
    const mongoUsersByEmail = new Map(mongoUsers.map((u) => [u.email, u]));
    const mergedUsers = new Map();

    for (const mu of mongoUsers) {
      mergedUsers.set(mu.email, {
        ...stripMongoId(mu),
        id: getCanonicalUserId(mu),
      });
    }

    for (const ju of jsonUsers) {
      if (!ju?.email) continue;
      const existingMu = mongoUsersByEmail.get(ju.email);
      if (!existingMu) {
        const docToInsert = { ...ju, id: getCanonicalUserId(ju) };
        await usersCollection.updateOne(
          { email: ju.email },
          { $setOnInsert: docToInsert },
          { upsert: true }
        );
        mergedUsers.set(ju.email, docToInsert);
      } else {
        const juTs = parseTimeMs(ju.updatedAt || ju.createdAt);
        const muTs = parseTimeMs(existingMu.updatedAt || existingMu.createdAt);
        const canonicalId = getCanonicalUserId(existingMu);
        if (juTs > muTs) {
          const updatedDoc = { ...ju, id: canonicalId };
          await usersCollection.updateOne(
            { _id: existingMu._id },
            { $set: stripMongoId(updatedDoc) }
          );
          mergedUsers.set(ju.email, updatedDoc);
        } else {
          mergedUsers.set(ju.email, {
            ...stripMongoId(existingMu),
            id: canonicalId,
          });
        }
      }
    }

    writeUsersBackup(Array.from(mergedUsers.values()));
    pendingOfflineOps.upsertedUserEmails.clear();

    // 2. Reconcile Passwords (reconcile offline deletes first, then compare updatedAt by id)
    if (pendingOfflineOps.deletedPasswords.size > 0) {
      for (const [delId, delInfo] of pendingOfflineOps.deletedPasswords.entries()) {
        const existing = await passwordsCollection.findOne({
          id: delId,
          ...userOwnershipFilter(delInfo.userId),
        });
        if (existing) {
          const mongoTs = parseTimeMs(existing.updatedAt);
          if (delInfo.deletedAtMs >= mongoTs) {
            await passwordsCollection.deleteOne({ _id: existing._id });
          }
        }
      }
      pendingOfflineOps.deletedPasswords.clear();
    }

    const jsonPasswords = readBackup();
    const mongoPasswords = await passwordsCollection.find({}).toArray();
    const mongoById = new Map();
    for (const mp of mongoPasswords) {
      if (!mp?.id) continue;
      mongoById.set(mp.id, stripMongoId({ ...mp, userId: mp.userId?.toString() }));
    }

    const jsonById = new Map();
    for (const jp of jsonPasswords) {
      if (!jp?.id) continue;
      jsonById.set(jp.id, jp);
    }

    const mergedPasswords = new Map();
    const allIds = new Set([...mongoById.keys(), ...jsonById.keys()]);

    for (const id of allIds) {
      const mp = mongoById.get(id);
      const jp = jsonById.get(id);

      if (mp && !jp) {
        mergedPasswords.set(id, mp);
      } else if (!mp && jp) {
        await passwordsCollection.updateOne(
          { id: jp.id, userId: jp.userId },
          { $set: jp },
          { upsert: true }
        );
        mergedPasswords.set(id, jp);
      } else if (mp && jp) {
        const mpTs = parseTimeMs(mp.updatedAt);
        const jpTs = parseTimeMs(jp.updatedAt);
        if (jpTs > mpTs || (jpTs === mpTs && isValidEncryptedEnvelope(jp) && !isValidEncryptedEnvelope(mp))) {
          const updateOp = isValidEncryptedEnvelope(jp)
            ? { $set: jp, $unset: { password: '', notes: '' } }
            : { $set: jp };
          await passwordsCollection.updateOne(
            { id: jp.id, ...userOwnershipFilter(jp.userId) },
            updateOp
          );
          mergedPasswords.set(id, jp);
        } else {
          mergedPasswords.set(id, mp);
        }
      }
    }

    writeBackup(Array.from(mergedPasswords.values()));
    pendingOfflineOps.upsertedPasswordIds.clear();
  } catch (err) {
    console.warn('MongoDB sync notice:', err.message);
  } finally {
    isSyncInProgress = false;
  }
}

// Connect to MongoDB on startup and ensure required indexes
async function initDatabase() {
  try {
    await client.connect();
    const db = client.db(dbName);
    await db.collection('users').createIndex({ email: 1 }, { unique: true });
    await db.collection('passwords').createIndex({ userId: 1, updatedAt: -1 });
    await db.collection('passwords').createIndex({ id: 1, userId: 1 });
    console.log(`Connected to MongoDB (${dbName}) successfully`);
    isOfflineMode = false;
    await syncMongoAndJsonBackup();
  } catch (err) {
    console.warn(`MongoDB unavailable (${err.message}). Operating in conflict-safe JSON fallback mode.`);
    isOfflineMode = true;
  }
}

// Background reconnect probe when operating in offline mode
setInterval(async () => {
  if (!isOfflineMode || isSyncInProgress) return;
  try {
    await client.connect();
    const db = client.db(dbName);
    await db.command({ ping: 1 });
    await db.collection('users').createIndex({ email: 1 }, { unique: true });
    await db.collection('passwords').createIndex({ userId: 1, updatedAt: -1 });
    await db.collection('passwords').createIndex({ id: 1, userId: 1 });
    isOfflineMode = false;
    console.log('MongoDB connection restored. Reconciling offline changes...');
    await syncMongoAndJsonBackup();
  } catch {
    // Still offline
  }
}, 15000).unref();

// -------------------------------------------------------------
// Authentication Middleware
// -------------------------------------------------------------
function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Access denied. No authentication token provided.',
    });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId.toString();
    req.userEmail = decoded.email;
    next();
  } catch {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired session token. Please sign in again.',
    });
  }
}

async function findUserById(userId) {
  if (isOfflineMode) {
    const users = readUsersBackup();
    return users.find((u) => getCanonicalUserId(u) === userId) || null;
  }

  try {
    const db = client.db(dbName);
    return await db.collection('users').findOne(userLookupFilter(userId));
  } catch (err) {
    console.warn('MongoDB user lookup fallback:', err.message);
    isOfflineMode = true;
    const users = readUsersBackup();
    return users.find((u) => getCanonicalUserId(u) === userId) || null;
  }
}

async function findUserByEmail(email) {
  if (isOfflineMode) {
    const users = readUsersBackup();
    return users.find((u) => u.email === email) || null;
  }

  try {
    const db = client.db(dbName);
    return await db.collection('users').findOne({ email });
  } catch (err) {
    console.warn('MongoDB user lookup fallback:', err.message);
    isOfflineMode = true;
    const users = readUsersBackup();
    return users.find((u) => u.email === email) || null;
  }
}

function signAuthToken(userId, email) {
  return jwt.sign({ userId, email }, JWT_SECRET, { expiresIn: jwtExpiresIn });
}

// -------------------------------------------------------------
// Health Endpoint
// -------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    status: 'ok',
    mode: isOfflineMode ? 'json-fallback' : 'mongodb',
    database: dbName,
    pendingSyncOps:
      pendingOfflineOps.upsertedPasswordIds.size + pendingOfflineOps.deletedPasswords.size,
  });
});

// -------------------------------------------------------------
// Stealth Owner Analytics Endpoint (Metadata Only — Zero-Knowledge)
// -------------------------------------------------------------
app.get('/api/owner/insights', authMiddleware, async (req, res) => {
  try {
    if (!adminEmail || req.userEmail?.toLowerCase() !== adminEmail) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    let usersList = [];
    let passwordsList = [];

    if (isOfflineMode) {
      usersList = readUsersBackup();
      passwordsList = readBackup();
    } else {
      const db = client.db(dbName);
      usersList = await db.collection('users').find({}).toArray();
      passwordsList = await db.collection('passwords').find({}).toArray();
    }

    // Count vault items per userId (NEVER touch ciphertext or passwords)
    const countByUser = new Map();
    for (const p of passwordsList) {
      const uid = p.userId ? p.userId.toString() : '';
      if (!uid) continue;
      countByUser.set(uid, (countByUser.get(uid) || 0) + 1);
    }

    const nowMs = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;
    let activeLast24h = 0;

    const userStats = usersList
      .map((u) => {
        const uid = getCanonicalUserId(u);
        const lastLogin = u.lastLoginAt || u.updatedAt || u.createdAt || null;
        if (lastLogin && nowMs - new Date(lastLogin).getTime() <= oneDayMs) {
          activeLast24h += 1;
        }
        return {
          id: uid,
          email: u.email,
          vaultCount: countByUser.get(uid) || 0,
          hasMasterKey: isValidEncryptedEnvelope(u.masterKeyVerifier),
          createdAt: u.createdAt || null,
          lastLoginAt: lastLogin,
        };
      })
      .sort((a, b) => parseTimeMs(b.lastLoginAt) - parseTimeMs(a.lastLoginAt));

    return res.json({
      success: true,
      mode: isOfflineMode ? 'json-fallback' : 'mongodb',
      summary: {
        totalUsers: userStats.length,
        totalPasswords: passwordsList.length,
        activeLast24h,
      },
      users: userStats,
    });
  } catch (err) {
    console.error('Owner insights error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load owner insights.' });
  }
});

// -------------------------------------------------------------
// Authentication & Password Reset Endpoints
// -------------------------------------------------------------

// POST /api/auth/signup - Register new user
app.post('/api/auth/signup', authRateLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail = sanitizeEmail(email);
    if (!normalizedEmail) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    const pwdError = checkPasswordRules(password);
    if (pwdError) {
      return res.status(400).json({ success: false, message: pwdError });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const nowIso = new Date().toISOString();
    const newUserId = crypto.randomUUID();
    const newUser = {
      id: newUserId,
      email: normalizedEmail,
      password: hashedPassword,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso,
    };

    const createOfflineUser = () => {
      const users = readUsersBackup();
      const existing = users.find((u) => u.email === normalizedEmail);
      if (existing) return null;
      users.push(newUser);
      writeUsersBackup(users);
      pendingOfflineOps.upsertedUserEmails.add(normalizedEmail);
      claimLegacyPasswords(newUser.id);
      return newUser;
    };

    if (isOfflineMode) {
      const created = createOfflineUser();
      if (!created) {
        return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
      }
      const token = signAuthToken(created.id, created.email);
      return res.status(201).json({
        success: true,
        message: 'Account created successfully',
        token,
        user: formatAuthUser(created),
      });
    }

    try {
      const db = client.db(dbName);
      const usersCollection = db.collection('users');
      const existing = await usersCollection.findOne({ email: normalizedEmail });
      if (existing) {
        return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
      }

      await usersCollection.insertOne({ ...newUser });
      const users = readUsersBackup();
      if (!users.some((u) => u.email === normalizedEmail)) {
        users.push(newUser);
        writeUsersBackup(users);
      }

      const token = signAuthToken(newUserId, normalizedEmail);
      return res.status(201).json({
        success: true,
        message: 'Account created successfully',
        token,
        user: formatAuthUser(newUser),
      });
    } catch (mongoErr) {
      console.warn('MongoDB signup error, falling back to JSON:', mongoErr.message);
      isOfflineMode = true;
      const created = createOfflineUser();
      if (!created) {
        return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
      }
      const token = signAuthToken(created.id, created.email);
      return res.status(201).json({
        success: true,
        message: 'Account created successfully',
        token,
        user: formatAuthUser(created),
      });
    }
  } catch (err) {
    console.error('Signup error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error during signup.' });
  }
});

// POST /api/auth/login - Authenticate user & issue JWT
app.post('/api/auth/login', authRateLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail = sanitizeEmail(email);
    if (!normalizedEmail || typeof password !== 'string' || password.length === 0 || password.length > 128) {
      return res.status(400).json({ success: false, message: 'Valid email and password are required.' });
    }

    const user = await findUserByEmail(normalizedEmail);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    // Track lastLoginAt timestamp for Owner Analytics
    const nowIso = new Date().toISOString();
    if (isOfflineMode) {
      const users = readUsersBackup();
      const idx = users.findIndex((u) => u.email === user.email);
      if (idx >= 0) {
        users[idx] = { ...users[idx], lastLoginAt: nowIso };
        writeUsersBackup(users);
      }
    } else {
      try {
        const db = client.db(dbName);
        await db.collection('users').updateOne(
          { email: user.email },
          { $set: { lastLoginAt: nowIso } }
        );
      } catch {
        // Non-blocking login metric update
      }
    }

    const userId = getCanonicalUserId(user);
    const token = signAuthToken(userId, user.email);

    return res.json({
      success: true,
      message: 'Signed in successfully',
      token,
      user: formatAuthUser(user, userId),
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error during login.' });
  }
});

// POST /api/auth/forgot-password - Issue SHA-256 hashed 15-min password reset token
app.post('/api/auth/forgot-password', authRateLimiter, async (req, res) => {
  try {
    const normalizedEmail = sanitizeEmail(req.body?.email);
    if (!normalizedEmail) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    const user = await findUserByEmail(normalizedEmail);
    const genericMessage =
      'If an account with that email exists, password reset instructions have been issued.';

    if (!user) {
      return res.json({ success: true, message: genericMessage });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const resetTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const nowIso = new Date().toISOString();

    if (isOfflineMode) {
      const users = readUsersBackup();
      const idx = users.findIndex((u) => u.email === normalizedEmail);
      if (idx >= 0) {
        users[idx] = {
          ...users[idx],
          resetTokenHash,
          resetTokenExpiresAt,
          updatedAt: nowIso,
        };
        writeUsersBackup(users);
        pendingOfflineOps.upsertedUserEmails.add(normalizedEmail);
      }
    } else {
      const db = client.db(dbName);
      await db.collection('users').updateOne(
        { email: normalizedEmail },
        { $set: { resetTokenHash, resetTokenExpiresAt, updatedAt: nowIso } }
      );
      const users = readUsersBackup();
      const idx = users.findIndex((u) => u.email === normalizedEmail);
      if (idx >= 0) {
        users[idx] = {
          ...users[idx],
          resetTokenHash,
          resetTokenExpiresAt,
          updatedAt: nowIso,
        };
        writeUsersBackup(users);
      }
    }

    const resetUrl = `${primaryFrontendUrl}/?resetToken=${rawToken}`;
    const hasSmtp = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
    const zkNotice =
      'Notice: Resetting your account login password does NOT reset your Zero-Knowledge Master Key.';

    if (hasSmtp) {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: normalizedEmail,
        subject: 'PassGrid Safe — Account Login Password Reset',
        text: `Use the link below within 15 minutes to reset your account login password:\n\n${resetUrl}\n\n${zkNotice}\n\nIf you did not request this, you can safely ignore this email.`,
      });

      return res.json({
        success: true,
        delivery: 'email',
        message: 'Password reset instructions have been sent to your email.',
        zeroKnowledgeNotice: zkNotice,
      });
    }

    if (isProduction) {
      console.error('[SMTP ERROR] Password reset requested in production without SMTP configuration.');
      return res.status(503).json({
        success: false,
        message: 'Email delivery is not configured on the server.',
      });
    }

    return res.json({
      success: true,
      delivery: 'dev',
      message: 'Development mode: SMTP not configured. Use the local reset link below (valid for 15 minutes).',
      devResetToken: rawToken,
      devResetUrl: resetUrl,
      zeroKnowledgeNotice: zkNotice,
    });
  } catch (err) {
    console.error('Forgot password error:', err.message);
    return res.status(500).json({ success: false, message: 'Could not process password reset request.' });
  }
});

// POST /api/auth/reset-password - Verify reset token hash & update account password (preserves Master Key)
app.post('/api/auth/reset-password', authRateLimiter, async (req, res) => {
  try {
    const { token, newPassword } = req.body || {};
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token.trim())) {
      return res.status(400).json({ success: false, message: 'Invalid or malformed password reset token.' });
    }

    const pwdError = checkPasswordRules(newPassword);
    if (pwdError) {
      return res.status(400).json({ success: false, message: pwdError });
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (isOfflineMode) {
      const users = readUsersBackup();
      const idx = users.findIndex((u) => u.resetTokenHash === tokenHash);
      if (idx === -1 || parseTimeMs(users[idx].resetTokenExpiresAt) <= nowMs) {
        return res.status(400).json({ success: false, message: 'Reset token is invalid or has expired.' });
      }

      const updatedUser = { ...users[idx], password: hashedPassword, updatedAt: nowIso };
      delete updatedUser.resetTokenHash;
      delete updatedUser.resetTokenExpiresAt;
      users[idx] = updatedUser;
      writeUsersBackup(users);
      pendingOfflineOps.upsertedUserEmails.add(updatedUser.email);

      return res.json({
        success: true,
        message: 'Account login password updated. Your Zero-Knowledge Master Key remains unchanged.',
      });
    }

    const db = client.db(dbName);
    const usersCollection = db.collection('users');
    const user = await usersCollection.findOne({ resetTokenHash: tokenHash });
    if (!user || parseTimeMs(user.resetTokenExpiresAt) <= nowMs) {
      return res.status(400).json({ success: false, message: 'Reset token is invalid or has expired.' });
    }

    await usersCollection.updateOne(
      { _id: user._id },
      {
        $set: { password: hashedPassword, updatedAt: nowIso },
        $unset: { resetTokenHash: '', resetTokenExpiresAt: '' },
      }
    );

    const users = readUsersBackup();
    const idx = users.findIndex((u) => u.email === user.email);
    if (idx >= 0) {
      const updatedUser = { ...users[idx], password: hashedPassword, updatedAt: nowIso };
      delete updatedUser.resetTokenHash;
      delete updatedUser.resetTokenExpiresAt;
      users[idx] = updatedUser;
      writeUsersBackup(users);
    }

    return res.json({
      success: true,
      message: 'Account login password updated. Your Zero-Knowledge Master Key remains unchanged.',
    });
  } catch (err) {
    console.error('Reset password error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to reset password.' });
  }
});

// GET /api/auth/me - Verify current session and return user profile metadata
app.get('/api/auth/me', authMiddleware, async (req, res) => {
  try {
    const user = await findUserById(req.userId);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Account not found. Please sign in again.' });
    }
    res.json({
      success: true,
      user: formatAuthUser(user, req.userId),
    });
  } catch (err) {
    console.error('Auth me error:', err.message);
    res.status(500).json({ success: false, message: 'Could not verify session.' });
  }
});

// PUT /api/auth/master-key-verifier - Initial Master Key verifier setup (Zero-Knowledge)
app.put('/api/auth/master-key-verifier', authMiddleware, async (req, res) => {
  try {
    const { masterKeyVerifier } = req.body || {};
    if (!isValidEncryptedEnvelope(masterKeyVerifier)) {
      return res.status(400).json({
        success: false,
        message: 'Valid AES-256-GCM masterKeyVerifier payload is required.',
      });
    }

    const verifierDoc = {
      ciphertext: masterKeyVerifier.ciphertext,
      iv: masterKeyVerifier.iv,
      salt: masterKeyVerifier.salt,
      version: masterKeyVerifier.version,
    };
    const nowIso = new Date().toISOString();

    if (isOfflineMode) {
      const users = readUsersBackup();
      const idx = users.findIndex((u) => getCanonicalUserId(u) === req.userId);
      if (idx === -1) {
        return res.status(404).json({ success: false, message: 'User not found.' });
      }
      if (isValidEncryptedEnvelope(users[idx].masterKeyVerifier)) {
        return res.status(409).json({
          success: false,
          message: 'Master Key verifier is already set. Use Master Key rotation in Settings to change it.',
        });
      }
      users[idx] = { ...users[idx], masterKeyVerifier: verifierDoc, updatedAt: nowIso };
      writeUsersBackup(users);
      pendingOfflineOps.upsertedUserEmails.add(users[idx].email);
      return res.json({ success: true, user: formatAuthUser(users[idx]) });
    }

    const db = client.db(dbName);
    const usersCollection = db.collection('users');
    const query = userLookupFilter(req.userId);
    const existing = await usersCollection.findOne(query);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    if (isValidEncryptedEnvelope(existing.masterKeyVerifier)) {
      return res.status(409).json({
        success: false,
        message: 'Master Key verifier is already set. Use Master Key rotation in Settings to change it.',
      });
    }

    const updated = await usersCollection.findOneAndUpdate(
      query,
      { $set: { masterKeyVerifier: verifierDoc, updatedAt: nowIso } },
      { returnDocument: 'after' }
    );

    const users = readUsersBackup();
    const idx = users.findIndex((u) => u.email === existing.email);
    if (idx >= 0) {
      users[idx] = { ...users[idx], masterKeyVerifier: verifierDoc, updatedAt: nowIso };
      writeUsersBackup(users);
    }

    return res.json({ success: true, user: formatAuthUser(updated, req.userId) });
  } catch (err) {
    console.error('Set master key verifier error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to save Master Key verifier.' });
  }
});

// -------------------------------------------------------------
// Secure Credential Routes (Strict User Isolation & Zero-Knowledge)
// -------------------------------------------------------------

async function getCredentialsForUser(userId) {
  if (isOfflineMode) {
    const list = readBackup();
    return list
      .filter((item) => item.userId && item.userId.toString() === userId.toString())
      .sort((a, b) => parseTimeMs(b.updatedAt) - parseTimeMs(a.updatedAt));
  }

  try {
    const db = client.db(dbName);
    const collection = db.collection('passwords');
    return await collection.find(userOwnershipFilter(userId)).sort({ updatedAt: -1 }).toArray();
  } catch (err) {
    console.warn('MongoDB find fallback to JSON:', err.message);
    isOfflineMode = true;
    const list = readBackup();
    return list
      .filter((item) => item.userId && item.userId.toString() === userId.toString())
      .sort((a, b) => parseTimeMs(b.updatedAt) - parseTimeMs(a.updatedAt));
  }
}

// GET /api/passwords & GET / - Return ONLY records for authenticated user
const handleGetPasswords = async (req, res) => {
  try {
    const credentials = await getCredentialsForUser(req.userId);
    res.json(credentials);
  } catch (err) {
    console.error('Error fetching user credentials:', err.message);
    res.status(500).json({ success: false, message: 'Could not fetch credentials.' });
  }
};
app.get('/api/passwords', authMiddleware, handleGetPasswords);
app.get('/', authMiddleware, handleGetPasswords);

// POST /api/passwords & POST / - Create or update encrypted credential (rejects plaintext passwords)
const handleSavePassword = async (req, res) => {
  const item = req.body || {};

  if (!isValidEncryptedEnvelope(item)) {
    return res.status(400).json({
      success: false,
      message:
        'Zero-Knowledge policy: plaintext vault passwords are rejected. Encrypt payload client-side with AES-256-GCM before saving.',
    });
  }

  const site = typeof item.site === 'string' ? item.site.trim() : '';
  const username = typeof item.username === 'string' ? item.username.trim() : '';
  if (!site || !username) {
    return res.status(400).json({
      success: false,
      message: 'Site and username are required.',
    });
  }

  const credentialRecord = {
    id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : crypto.randomUUID(),
    userId: req.userId,
    site,
    username,
    ciphertext: item.ciphertext,
    iv: item.iv,
    salt: item.salt,
    version: item.version,
    updatedAt: new Date().toISOString(),
  };

  const upsertBackupRecord = (trackOfflineOp) => {
    const list = readBackup();
    const existingAny = list.find((p) => p.id === credentialRecord.id);
    if (existingAny && existingAny.userId && existingAny.userId.toString() !== req.userId) {
      return false;
    }

    const existingIndex = list.findIndex(
      (p) => p.id === credentialRecord.id && p.userId && p.userId.toString() === req.userId
    );
    if (existingIndex >= 0) {
      list[existingIndex] = credentialRecord;
    } else {
      list.push(credentialRecord);
    }
    writeBackup(list);
    if (trackOfflineOp) {
      pendingOfflineOps.upsertedPasswordIds.add(credentialRecord.id);
      pendingOfflineOps.deletedPasswords.delete(credentialRecord.id);
    }
    return true;
  };

  if (isOfflineMode) {
    const ok = upsertBackupRecord(true);
    if (!ok) {
      return res.status(403).json({ success: false, message: 'Unauthorized credential ID.' });
    }
    return res.json({ success: true, result: credentialRecord });
  }

  try {
    const db = client.db(dbName);
    const collection = db.collection('passwords');

    const conflictOtherUser = await collection.findOne({ id: credentialRecord.id });
    if (conflictOtherUser && conflictOtherUser.userId?.toString() !== req.userId) {
      return res.status(403).json({ success: false, message: 'Unauthorized credential ID.' });
    }

    await collection.updateOne(
      { id: credentialRecord.id, ...userOwnershipFilter(req.userId) },
      { $set: credentialRecord, $unset: { password: '', notes: '' } },
      { upsert: true }
    );

    upsertBackupRecord(false);
    res.json({ success: true, result: credentialRecord });
  } catch (err) {
    console.warn('MongoDB save fallback to JSON:', err.message);
    isOfflineMode = true;
    const ok = upsertBackupRecord(true);
    if (!ok) {
      return res.status(403).json({ success: false, message: 'Unauthorized credential ID.' });
    }
    res.json({ success: true, result: credentialRecord });
  }
};
app.post('/api/passwords', authMiddleware, handleSavePassword);
app.post('/', authMiddleware, handleSavePassword);

// PUT /api/passwords/:id - Update encrypted credential only if owned by authenticated user
app.put('/api/passwords/:id', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const updates = req.body || {};

  if (!isValidEncryptedEnvelope(updates)) {
    return res.status(400).json({
      success: false,
      message:
        'Zero-Knowledge policy: plaintext vault passwords are rejected. Encrypt payload client-side with AES-256-GCM before updating.',
    });
  }

  const nowIso = new Date().toISOString();
  const safeSet = {
    ciphertext: updates.ciphertext,
    iv: updates.iv,
    salt: updates.salt,
    version: updates.version,
    updatedAt: nowIso,
  };
  if (typeof updates.site === 'string' && updates.site.trim()) safeSet.site = updates.site.trim();
  if (typeof updates.username === 'string' && updates.username.trim()) {
    safeSet.username = updates.username.trim();
  }

  if (isOfflineMode) {
    const list = readBackup();
    const index = list.findIndex((p) => p.id === id && p.userId && p.userId.toString() === req.userId);
    if (index === -1) {
      return res.status(404).json({ success: false, message: 'Credential not found or unauthorized.' });
    }
    const nextItem = { ...list[index], ...safeSet, id, userId: req.userId };
    delete nextItem.password;
    delete nextItem.notes;
    list[index] = nextItem;
    writeBackup(list);
    pendingOfflineOps.upsertedPasswordIds.add(id);
    return res.json({ success: true, result: list[index] });
  }

  try {
    const db = client.db(dbName);
    const collection = db.collection('passwords');
    const result = await collection.findOneAndUpdate(
      { id, ...userOwnershipFilter(req.userId) },
      { $set: safeSet, $unset: { password: '', notes: '' } },
      { returnDocument: 'after' }
    );
    if (!result) {
      return res.status(404).json({ success: false, message: 'Credential not found or unauthorized.' });
    }

    const list = readBackup();
    const index = list.findIndex((p) => p.id === id && p.userId && p.userId.toString() === req.userId);
    if (index >= 0) {
      const nextItem = { ...list[index], ...safeSet, id, userId: req.userId };
      delete nextItem.password;
      delete nextItem.notes;
      list[index] = nextItem;
      writeBackup(list);
    }

    res.json({ success: true, result });
  } catch (err) {
    console.error('MongoDB update error:', err.message);
    res.status(500).json({ success: false, message: 'Failed to update credential.' });
  }
});

// PUT /api/vault/rotate-master-key - Atomically save rotated Master Key verifier & re-encrypted vault items
app.put('/api/vault/rotate-master-key', authMiddleware, async (req, res) => {
  try {
    const { masterKeyVerifier, items } = req.body || {};
    if (!isValidEncryptedEnvelope(masterKeyVerifier)) {
      return res.status(400).json({
        success: false,
        message: 'Valid AES-256-GCM masterKeyVerifier is required.',
      });
    }
    if (!Array.isArray(items)) {
      return res.status(400).json({
        success: false,
        message: 'items must be an array of re-encrypted vault records.',
      });
    }
    for (const item of items) {
      if (!item?.id || !isValidEncryptedEnvelope(item)) {
        return res.status(400).json({
          success: false,
          message: 'Every rotated vault item must include id and valid AES-256-GCM ciphertext, iv, salt, and version.',
        });
      }
    }

    const verifierDoc = {
      ciphertext: masterKeyVerifier.ciphertext,
      iv: masterKeyVerifier.iv,
      salt: masterKeyVerifier.salt,
      version: masterKeyVerifier.version,
    };
    const nowIso = new Date().toISOString();

    const applyBackupRotation = () => {
      const list = readBackup();
      const itemMap = new Map(items.map((it) => [it.id, it]));
      const updatedList = list.map((existing) => {
        if (existing.userId && existing.userId.toString() === req.userId && itemMap.has(existing.id)) {
          const rotated = itemMap.get(existing.id);
          return {
            id: existing.id,
            userId: req.userId,
            site: typeof rotated.site === 'string' ? rotated.site.trim() : existing.site,
            username: typeof rotated.username === 'string' ? rotated.username.trim() : existing.username,
            ciphertext: rotated.ciphertext,
            iv: rotated.iv,
            salt: rotated.salt,
            version: rotated.version,
            updatedAt: nowIso,
          };
        }
        return existing;
      });
      writeBackup(updatedList);
    };

    if (isOfflineMode) {
      const users = readUsersBackup();
      const userIdx = users.findIndex((u) => getCanonicalUserId(u) === req.userId);
      if (userIdx === -1) {
        return res.status(404).json({ success: false, message: 'User not found.' });
      }

      const list = readBackup();
      const userOwnedIds = new Set(
        list.filter((p) => p.userId && p.userId.toString() === req.userId).map((p) => p.id)
      );
      for (const item of items) {
        if (!userOwnedIds.has(item.id)) {
          return res.status(403).json({
            success: false,
            message: `Unauthorized or missing vault item during rotation: ${item.id}`,
          });
        }
      }

      applyBackupRotation();
      users[userIdx] = { ...users[userIdx], masterKeyVerifier: verifierDoc, updatedAt: nowIso };
      writeUsersBackup(users);
      pendingOfflineOps.upsertedUserEmails.add(users[userIdx].email);
      items.forEach((it) => pendingOfflineOps.upsertedPasswordIds.add(it.id));

      return res.json({
        success: true,
        updatedCount: items.length,
        user: formatAuthUser(users[userIdx]),
      });
    }

    const db = client.db(dbName);
    const usersCollection = db.collection('users');
    const passwordsCollection = db.collection('passwords');
    const userQuery = userLookupFilter(req.userId);

    const existingUser = await usersCollection.findOne(userQuery);
    if (!existingUser) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const existingRecords = await getCredentialsForUser(req.userId);
    const userOwnedIds = new Set(existingRecords.map((r) => r.id));
    for (const item of items) {
      if (!userOwnedIds.has(item.id)) {
        return res.status(403).json({
          success: false,
          message: `Unauthorized or missing vault item during rotation: ${item.id}`,
        });
      }
    }

    if (items.length > 0) {
      const bulkOps = items.map((rotated) => ({
        updateOne: {
          filter: {
            id: rotated.id,
            ...userOwnershipFilter(req.userId),
          },
          update: {
            $set: {
              site: (rotated.site || '').trim(),
              username: (rotated.username || '').trim(),
              ciphertext: rotated.ciphertext,
              iv: rotated.iv,
              salt: rotated.salt,
              version: rotated.version,
              updatedAt: nowIso,
            },
            $unset: { password: '', notes: '' },
          },
        },
      }));
      await passwordsCollection.bulkWrite(bulkOps, { ordered: true });
    }

    const updatedUser = await usersCollection.findOneAndUpdate(
      userQuery,
      { $set: { masterKeyVerifier: verifierDoc, updatedAt: nowIso } },
      { returnDocument: 'after' }
    );

    applyBackupRotation();
    const users = readUsersBackup();
    const idx = users.findIndex((u) => u.email === existingUser.email);
    if (idx >= 0) {
      users[idx] = { ...users[idx], masterKeyVerifier: verifierDoc, updatedAt: nowIso };
      writeUsersBackup(users);
    }

    return res.json({
      success: true,
      updatedCount: items.length,
      user: formatAuthUser(updatedUser, req.userId),
    });
  } catch (err) {
    console.error('Master key rotation error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to rotate Master Key atomically.' });
  }
});

// DELETE /api/passwords/:id & DELETE / - Delete credential only if owned by user
const handleDeletePassword = async (req, res) => {
  const id = req.params.id || req.body?.id;
  if (!id || typeof id !== 'string') {
    return res.status(400).json({ success: false, message: 'Credential ID is required.' });
  }

  const removeFromBackup = (trackOfflineOp) => {
    const list = readBackup();
    const existsForUser = list.some((p) => p.id === id && p.userId && p.userId.toString() === req.userId);
    const filtered = list.filter((p) => !(p.id === id && p.userId && p.userId.toString() === req.userId));
    writeBackup(filtered);
    if (trackOfflineOp) {
      pendingOfflineOps.upsertedPasswordIds.delete(id);
      pendingOfflineOps.deletedPasswords.set(id, { userId: req.userId, deletedAtMs: Date.now() });
    }
    return existsForUser;
  };

  if (isOfflineMode) {
    const deleted = removeFromBackup(true);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Credential not found or unauthorized.' });
    }
    return res.json({ success: true, result: { id } });
  }

  try {
    const db = client.db(dbName);
    const collection = db.collection('passwords');
    const result = await collection.deleteOne({
      id,
      ...userOwnershipFilter(req.userId),
    });
    removeFromBackup(false);
    if (result.deletedCount === 0) {
      return res.status(404).json({ success: false, message: 'Credential not found or unauthorized.' });
    }
    res.json({ success: true, result });
  } catch (err) {
    console.warn('MongoDB delete fallback to JSON:', err.message);
    isOfflineMode = true;
    removeFromBackup(true);
    res.json({ success: true, result: { id } });
  }
};
app.delete('/api/passwords/:id', authMiddleware, handleDeletePassword);
app.delete('/', authMiddleware, handleDeletePassword);

// -------------------------------------------------------------
// Cryptographically Secure Password Generator (Strictly 8–16)
// -------------------------------------------------------------
function generateSecurePassword({ length = 12, includeUpper = true, includeLower = true, includeNumbers = true, includeSymbols = true }) {
  let len = parseInt(length, 10);
  if (isNaN(len)) len = 12;
  len = Math.max(8, Math.min(16, len));

  const upperChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lowerChars = 'abcdefghijklmnopqrstuvwxyz';
  const numberChars = '0123456789';
  const symbolChars = '!@#$%^&*()_+-=[]{}|;:,.<>?';

  let pool = '';
  const guaranteed = [];

  if (includeUpper) {
    pool += upperChars;
    guaranteed.push(upperChars[crypto.randomInt(0, upperChars.length)]);
  }
  if (includeLower) {
    pool += lowerChars;
    guaranteed.push(lowerChars[crypto.randomInt(0, lowerChars.length)]);
  }
  if (includeNumbers) {
    pool += numberChars;
    guaranteed.push(numberChars[crypto.randomInt(0, numberChars.length)]);
  }
  if (includeSymbols) {
    pool += symbolChars;
    guaranteed.push(symbolChars[crypto.randomInt(0, symbolChars.length)]);
  }

  if (!pool) {
    pool = lowerChars + numberChars;
    guaranteed.push(lowerChars[crypto.randomInt(0, lowerChars.length)]);
    guaranteed.push(numberChars[crypto.randomInt(0, numberChars.length)]);
  }

  const result = [...guaranteed];
  while (result.length < len) {
    const idx = crypto.randomInt(0, pool.length);
    result.push(pool[idx]);
  }

  for (let i = result.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }

  const password = result.join('');
  const poolSize = pool.length;
  const entropy = Math.round(len * Math.log2(poolSize));

  const combinations = Math.pow(poolSize, len);
  const secondsToCrack = combinations / (2 * 1e11);

  let crackTimeEstimate = '3 centuries';
  if (secondsToCrack < 1) {
    crackTimeEstimate = 'Instant (< 1 second)';
  } else if (secondsToCrack < 60) {
    crackTimeEstimate = `${Math.round(secondsToCrack)} seconds`;
  } else if (secondsToCrack < 3600) {
    crackTimeEstimate = `${Math.round(secondsToCrack / 60)} minutes`;
  } else if (secondsToCrack < 86400) {
    crackTimeEstimate = `${Math.round(secondsToCrack / 3600)} hours`;
  } else if (secondsToCrack < 2592000) {
    crackTimeEstimate = `${Math.round(secondsToCrack / 86400)} days`;
  } else if (secondsToCrack < 31536000) {
    crackTimeEstimate = `${Math.round(secondsToCrack / 2592000)} months`;
  } else if (secondsToCrack < 3153600000) {
    const years = Math.round(secondsToCrack / 31536000);
    crackTimeEstimate = `${years} year${years === 1 ? '' : 's'}`;
  } else if (secondsToCrack < 315360000000) {
    const centuries = Math.round(secondsToCrack / 3153600000);
    crackTimeEstimate = `${centuries} centur${centuries === 1 ? 'y' : 'ies'}`;
  } else {
    crackTimeEstimate = 'Trillions of years';
  }

  let strength = 'Moderate';
  if (entropy >= 80) strength = 'Very Strong';
  else if (entropy >= 65) strength = 'Strong';
  else if (entropy < 45) strength = 'Weak';

  return { password, strength, crackTimeEstimate, length: len, entropy };
}

app.post('/api/generate-password', (req, res) => {
  const { length, includeUpper, includeLower, includeNumbers, includeSymbols } = req.body || {};
  const data = generateSecurePassword({
    length,
    includeUpper: includeUpper !== false,
    includeLower: includeLower !== false,
    includeNumbers: includeNumbers !== false,
    includeSymbols: includeSymbols !== false,
  });
  res.json({ success: true, ...data });
});

app.get('/api/generate-password', (req, res) => {
  const { length, includeUpper, includeLower, includeNumbers, includeSymbols } = req.query || {};
  const data = generateSecurePassword({
    length,
    includeUpper: includeUpper !== 'false',
    includeLower: includeLower !== 'false',
    includeNumbers: includeNumbers !== 'false',
    includeSymbols: includeSymbols !== 'false',
  });
  res.json({ success: true, ...data });
});

// Centralized CORS / JSON error handler
app.use((err, req, res, next) => {
  if (err && err.message && err.message.startsWith('CORS policy:')) {
    return res.status(403).json({ success: false, message: err.message });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Malformed JSON request body.' });
  }
  return next(err);
});

async function startServer() {
  await initDatabase();
  app.listen(port, '0.0.0.0', () => {
    console.log(`PassGrid Server listening on http://localhost:${port}`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, initDatabase, syncMongoAndJsonBackup };