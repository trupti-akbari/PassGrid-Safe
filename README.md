# PassFort — Zero-Knowledge Password Vault & Security Manager

A modern, production-grade SaaS-style Single Page Application (SPA) built with React, Tailwind CSS, Express, and MongoDB. Features dark theme aesthetics (`slate-950`/`slate-900`), responsive Sidebar + Tabs navigation, client-side encryption simulation, automated security health auditing, and an auto-fetching favicon previewer.

---

## 🌟 Highlights & Features

### 1. Modern SaaS Dashboard Layout (SPA)
- **Responsive Sidebar & Navigation**:
  - 🔑 **All Vault Items**: Manage and search encrypted credentials.
  - 🛡️ **Security Audit**: Real-time risk analysis with count badges.
  - 🎲 **Password Generator**: High-entropy password and passphrase generator.
  - ⚙️ **Settings & Export**: JSON/CSV exports, batch imports, inactivity timers, and diagnostics.
  - 🔒 **Lock Vault**: One-click manual vault locking.
- **Top Navbar**: Instant search filtering, live **● AES-256 Simulated / Active** indicator badge, and `+ Add Password` modal trigger.

### 2. Vault Credentials & Auto-Favicon Previewer
- **Live Favicon Fetcher**: Automatically displays high-resolution website logos as the domain is typed via Google Favicons (`https://www.google.com/s2/favicons?domain=...`).
- **Dual View**: Seamlessly switch between **Card Grid** and **Table View**.
- **Real-time Password Strength Bar**: Evaluates entropy and verifies backend rule compliance (1 uppercase, 1 lowercase, 1 digit, 1 special character, no spaces).
- **Client-Side Encryption Simulation**: Inspect the simulated AES-256-GCM cipher payload, 96-bit IV, 128-bit Salt, and PBKDF2 parameters.
- **One-Click Copy**: Instant clipboard copying for URLs, usernames, and passwords with dark toast notifications.

### 3. Automated Security Health Audit
- **Health Score Gauge (0–100%)**: Visual grade (A+, Good, Moderate, At Risk, Critical).
- **Metrics Grid**: Total Passwords, Weak Passwords (< 8 characters or no symbols), Reused Passwords (duplicate credentials), and Safe/Unique accounts.
- **Actionable Flagged Accounts**: Direct "Fix Password" action routing straight into the edit dialog.

### 4. Advanced Password & Passphrase Generator
- **Random Characters Mode**: Configurable length (8–64 characters) with uppercase, lowercase, numbers, symbols, and ambiguous glyph filtering.
- **Passphrase Mode**: Generates 3–6 memorable, hyphen-separated words with capitalization and numbers.
- **Session History**: Track and re-copy previously generated passwords.
- **One-Click "Use in Vault"**: Pre-fills the generated password into the Vault modal.

### 5. Settings, Backup, and Diagnostics
- **Export Vault**: Download full JSON snapshots or CSV spreadsheets.
- **Import Vault**: Batch import from CSV or JSON files directly into MongoDB.
- **Auto-Lock Inactivity Timer**: Configurable timeout (1 min, 2 mins, 5 mins, 15 mins, 30 mins, Never) triggered by user inactivity.
- **Master PIN / Password**: Default master key is `admin123` (customizable in Settings).
- **Backend Diagnostics**: Live endpoint ping tool testing response times to `http://localhost:3000/`.

---

## 🚀 Quick Start Guide

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or higher recommended)
- [MongoDB](https://www.mongodb.com/) (Optional: if local MongoDB is not running, the backend automatically uses `backend/passwords.json` fallback mode).

### Installation

1. Install root dependencies:
   ```bash
   npm install
   ```

2. (Optional) Install backend dependencies:
   ```bash
   cd backend && npm install && cd ..
   ```

### Running the Application

Run frontend and backend simultaneously with one command:
```bash
npm run dev
```

- **Frontend App**: [http://localhost:5173/](http://localhost:5173/)
- **Backend API**: [http://localhost:3000/](http://localhost:3000/)

### Default Master Key
- Enter **`admin123`** on the lock screen overlay to decrypt and unlock the vault.

---

## 🛠️ Tech Stack
- **Frontend**: React 18, Vite 5, Tailwind CSS, React-Toastify, UUID
- **Backend**: Node.js, Express 5, MongoDB Driver, CORS, Dotenv
- **Architecture**: Zero-Knowledge Client-Side AES-256 Simulation & SPA Dashboard
