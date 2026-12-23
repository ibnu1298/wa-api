const { Pool } = require("pg");
const {
  initAuthCreds,
  BufferJSON,
  proto,
} = require("@whiskeysockets/baileys");

let sharedPool = null;
let initializedPool = null;

function resolveSslConfig(connectionString) {
  const sslEnv = (process.env.DATABASE_SSL || "").trim().toLowerCase();
  if (sslEnv === "true" || sslEnv === "1") {
    return { rejectUnauthorized: false };
  }
  if (sslEnv === "false" || sslEnv === "0") {
    return false;
  }

  try {
    const url = new URL(connectionString);
    const sslMode = (url.searchParams.get("sslmode") || "").toLowerCase();
    if (sslMode === "disable") return false;
    if (sslMode === "require" || sslMode === "verify-ca" || sslMode === "verify-full") {
      return { rejectUnauthorized: false };
    }

    const host = url.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.endsWith(".railway.internal")
    ) {
      return false;
    }
  } catch {
    // Fallback to pg default if URL cannot be parsed
  }

  return undefined;
}

function getPool(connectionString) {
  if (!sharedPool) {
    sharedPool = new Pool({
      connectionString,
      ssl: resolveSslConfig(connectionString),
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });

    sharedPool.on("error", (err) => {
      console.error("PostgreSQL pool error:", err.message || err);
    });
  }
  return sharedPool;
}

async function ensureTable(pool) {
  if (initializedPool === pool) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS wa_auth_state (
      session_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (session_id, key)
    );
  `);

  initializedPool = pool;
}

async function clearPostgresAuthState(connectionString, sessionId = "default") {
  const pool = getPool(connectionString);
  await ensureTable(pool);
  await pool.query("DELETE FROM wa_auth_state WHERE session_id = $1", [sessionId]);
}

async function usePostgresAuthState(connectionString, sessionId = "default") {
  const pool = getPool(connectionString);
  await ensureTable(pool);

  const writeData = async (key, data) => {
    const serialized = JSON.stringify(data, BufferJSON.replacer);
    await pool.query(
      `
        INSERT INTO wa_auth_state (session_id, key, value, updated_at)
        VALUES ($1, $2, $3, NOW())
        ON CONFLICT (session_id, key)
        DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `,
      [sessionId, key, serialized]
    );
  };

  const readData = async (key) => {
    const { rows } = await pool.query(
      "SELECT value FROM wa_auth_state WHERE session_id = $1 AND key = $2",
      [sessionId, key]
    );
    if (!rows.length) return null;
    return JSON.parse(rows[0].value, BufferJSON.reviver);
  };

  const creds = (await readData("creds")) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          if (!ids.length) return data;

          const dbKeys = ids.map((id) => `${type}-${id}`);
          const { rows } = await pool.query(
            "SELECT key, value FROM wa_auth_state WHERE session_id = $1 AND key = ANY($2::text[])",
            [sessionId, dbKeys]
          );

          const rowMap = new Map(rows.map((row) => [row.key, row.value]));

          for (const id of ids) {
            const raw = rowMap.get(`${type}-${id}`);
            let value = raw ? JSON.parse(raw, BufferJSON.reviver) : null;
            if (type === "app-state-sync-key" && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            data[id] = value;
          }

          return data;
        },
        set: async (data) => {
          const upsertKeys = [];
          const upsertValues = [];
          const deleteKeys = [];

          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const dbKey = `${category}-${id}`;
              if (value) {
                upsertKeys.push(dbKey);
                upsertValues.push(JSON.stringify(value, BufferJSON.replacer));
              } else {
                deleteKeys.push(dbKey);
              }
            }
          }

          if (upsertKeys.length > 0) {
            await pool.query(
              `
                INSERT INTO wa_auth_state (session_id, key, value, updated_at)
                SELECT $1, k, v, NOW()
                FROM UNNEST($2::text[], $3::text[]) AS t(k, v)
                ON CONFLICT (session_id, key)
                DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
              `,
              [sessionId, upsertKeys, upsertValues]
            );
          }

          if (deleteKeys.length > 0) {
            await pool.query(
              "DELETE FROM wa_auth_state WHERE session_id = $1 AND key = ANY($2::text[])",
              [sessionId, deleteKeys]
            );
          }
        },
      },
    },
    saveCreds: async () => {
      await writeData("creds", creds);
    },
  };
}

module.exports = {
  usePostgresAuthState,
  clearPostgresAuthState,
};
