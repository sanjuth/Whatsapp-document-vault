PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ─── Users ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    phone_number    TEXT NOT NULL UNIQUE,          -- E.164 format: +919876543210
    display_name    TEXT NOT NULL,                 -- "Mom", "Dad", "Sanju"
    role            TEXT NOT NULL DEFAULT 'user'   -- 'user' | 'admin'
        CHECK(role IN ('user', 'admin')),
    aliases         TEXT DEFAULT '[]',             -- JSON array: ["mom","amma","mother"]
    created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
    last_seen_at    INTEGER
);

-- ─── Documents ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS documents (
    id              TEXT PRIMARY KEY,              -- UUID v4
    owner_user_id   INTEGER NOT NULL
        REFERENCES users(id) ON DELETE RESTRICT,
    doc_type        TEXT NOT NULL,                 -- 'aadhaar' | 'passport' | 'pan' | 'driving_license' | 'birth_certificate' | 'photo_id' | 'other'
    doc_label       TEXT NOT NULL,                 -- human label: "Aadhaar Card"
    original_name   TEXT,                          -- filename as received
    mime_type       TEXT NOT NULL,                 -- 'image/jpeg' | 'application/pdf' etc.
    file_size_bytes INTEGER NOT NULL,
    storage_path    TEXT NOT NULL UNIQUE,          -- relative path under storage/
    iv              TEXT NOT NULL,                 -- AES-GCM IV (hex), per-file unique
    auth_tag        TEXT NOT NULL,                 -- AES-GCM auth tag (hex)
    -- Extracted metadata (stored plaintext for search; sensitive fields are hashed)
    doc_number_hash TEXT,                          -- SHA-256 of doc number, for dedup
    expiry_date     INTEGER,                       -- unix timestamp, nullable
    -- AI analysis
    ai_confidence   REAL,                          -- 0.0–1.0
    ai_raw_result   TEXT,                          -- JSON blob from Claude Vision
    -- Lifecycle
    uploaded_by     INTEGER NOT NULL
        REFERENCES users(id),
    created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at      INTEGER NOT NULL DEFAULT (unixepoch()),
    deleted_at      INTEGER                        -- soft delete
);

CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_documents_type  ON documents(doc_type)      WHERE deleted_at IS NULL;

-- ─── Audit Log ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_log (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id   INTEGER NOT NULL
        REFERENCES users(id),
    action          TEXT NOT NULL,  -- 'STORE' | 'RETRIEVE' | 'LIST' | 'DELETE' | 'ADMIN_ACCESS'
    target_doc_id   TEXT
        REFERENCES documents(id),
    target_user_id  INTEGER
        REFERENCES users(id),
    details         TEXT,           -- JSON: extra context
    created_at      INTEGER NOT NULL DEFAULT (unixepoch())
);

-- ─── Conversation State ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS conversation_state (
    phone_number    TEXT PRIMARY KEY,
    state           TEXT NOT NULL,      -- JSON blob: pending intent, awaiting media, etc.
    expires_at      INTEGER NOT NULL    -- TTL: auto-cleaned after SESSION_TTL_SECONDS
);
