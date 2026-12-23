require("dotenv").config();

const express = require("express");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
} = require("@whiskeysockets/baileys");
const P = require("pino");
const QRCodeTerminal = require("qrcode-terminal");
const QRCode = require("qrcode");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const openApiSpec = require("./src/docs/openapi");
const {
  usePostgresAuthState,
  clearPostgresAuthState,
} = require("./src/auth/usePostgresAuthState");

const app = express();
app.use(express.json());

const DATABASE_URL = process.env.DATABASE_URL?.trim() || "";
const SESSION_ID = process.env.SESSION_ID?.trim() || "default";
const SESSION_DIR = process.env.SESSION_DIR
  ? path.resolve(process.env.SESSION_DIR)
  : path.join(__dirname, "session");
let sock;
let isReady = false;
let isResetting = false;
let reconnectTimer = null;
let latestQr = null;
let latestQrImage = null;
let connectionStatus = "connecting";

const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 10 * 1024 * 1024 },
});

async function clearSessionFolder() {
  if (!fs.existsSync(SESSION_DIR)) return;

  const entries = await fs.promises.readdir(SESSION_DIR);
  await Promise.all(
    entries.map((entry) =>
      fs.promises.rm(path.join(SESSION_DIR, entry), {
        recursive: true,
        force: true,
      })
    )
  );
}

async function loadAuthState() {
  if (DATABASE_URL) {
    console.log(`🗄️ Menggunakan PostgreSQL auth state (session: ${SESSION_ID})`);
    return usePostgresAuthState(DATABASE_URL, SESSION_ID);
  }

  console.log(`📁 Menggunakan file auth state lokal (${SESSION_DIR})`);
  return useMultiFileAuthState(SESSION_DIR);
}

async function clearAuthState() {
  if (DATABASE_URL) {
    await clearPostgresAuthState(DATABASE_URL, SESSION_ID);
    return;
  }

  await clearSessionFolder();
}

async function startWhatsApp() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  let state;
  let saveCreds;
  try {
    ({ state, saveCreds } = await loadAuthState());
  } catch (err) {
    connectionStatus = "disconnected";
    console.error("❌ Gagal memuat auth state:", err?.message || err);
    console.log("🔄 Mencoba lagi dalam 10 detik...");
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      startWhatsApp();
    }, 10000);
    return;
  }

  // Gunakan versi manual untuk pengujian
  const version = [2, 3000, 1054953954];

  console.log("WhatsApp Web Version:", version);

  const currentSock = makeWASocket({
    version,
    logger: P({ level: "silent" }),
    auth: state,
    browser: ["Windows", "Chrome", "120.0.0"],
  });

  sock = currentSock;

  currentSock.ev.on("creds.update", () => {
    if (currentSock !== sock || isResetting) return;
    return saveCreds();
  });

  currentSock.ev.on("connection.update", async (update) => {
    if (currentSock !== sock || isResetting) return;

    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      latestQr = qr;
      connectionStatus = "qr";

      try {
        latestQrImage = await QRCode.toDataURL(qr);
      } catch (qrErr) {
        console.error("Gagal generate QR image:", qrErr);
        latestQrImage = null;
      }

      console.log("Scan QR ini:");
      QRCodeTerminal.generate(qr, { small: true });
    }

    if (connection === "connecting") {
      connectionStatus = "connecting";
      console.log("🔄 Connecting to WhatsApp...");
    }

    if (connection === "open") {
      console.log("✅ WhatsApp Connected");
      isReady = true;
      connectionStatus = "connected";
      latestQr = null;
      latestQrImage = null;
    }

    if (connection === "close") {
      isReady = false;
      latestQr = null;
      latestQrImage = null;

      const statusCode = lastDisconnect?.error?.output?.statusCode;
      connectionStatus =
        statusCode === DisconnectReason.loggedOut ? "logged_out" : "disconnected";

      console.log("❌ Koneksi terputus.");
      console.log("Status Code:", statusCode);
      console.log("Error:", lastDisconnect?.error);

      if (statusCode !== DisconnectReason.loggedOut) {
        console.log("🔄 Reconnecting in 10 seconds...");

        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          startWhatsApp();
        }, 10000);
      } else {
        console.log("⚠️ WhatsApp logged out. Menghapus session lama & menyiapkan QR baru...");
        isResetting = true;
        sock = null;
        currentSock.ev.removeAllListeners("creds.update");
        currentSock.ev.removeAllListeners("connection.update");

        try {
          await clearAuthState();
          console.log(
            DATABASE_URL
              ? "🗑️ Session lama di PostgreSQL berhasil dihapus."
              : "🗑️ Isi folder session lama berhasil dihapus."
          );
        } catch (clearErr) {
          console.error("Gagal menghapus session lama:", clearErr?.message || clearErr);
        } finally {
          isResetting = false;
        }

        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          startWhatsApp();
        }, 3000);
      }
    }
  });
}

startWhatsApp();

// ================= DOCS (SCALAR) =================

app.get("/openapi.json", (req, res) => {
  res.json(openApiSpec);
});

let scalarHandlerPromise = null;
app.use("/docs", async (req, res, next) => {
  try {
    if (!scalarHandlerPromise) {
      scalarHandlerPromise = import("@scalar/express-api-reference").then(
        ({ apiReference }) =>
          apiReference({
            url: "/openapi.json",
            theme: "purple",
          })
      );
    }
    const handler = await scalarHandlerPromise;
    return handler(req, res, next);
  } catch (err) {
    return next(err);
  }
});

// ================= API =================

// kirim text
app.post("/send", async (req, res) => {
  try {
    const { to, message } = req.body;

    if (!to || !message) {
      return res.status(400).json({
        status: false,
        message: "to dan message wajib diisi",
      });
    }

    const jid = to + "@s.whatsapp.net";

    await sock.sendMessage(jid, { text: message });

    res.json({
      status: true,
      message: "Pesan berhasil dikirim",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      status: false,
      message: "Gagal kirim pesan",
    });
  }
});

// kirim file
app.post("/send-file", upload.single("file"), async (req, res) => {
  const { to, message } = req.body;
  const file = req.file;

  if (!to || (!message && !file)) {
    return res.status(400).json({
      success: false,
      message: "to & (message atau file) wajib diisi",
    });
  }

  const cleanNumber = to.replace(/[^0-9]/g, "");

  if (!/^[1-9][0-9]{9,14}$/.test(cleanNumber)) {
    return res.status(400).json({
      success: false,
      message: "Format nomor tidak valid",
    });
  }

  if (!isReady || !sock) {
    return res.status(503).json({
      success: false,
      message: "WhatsApp belum siap",
    });
  }

  const jid = cleanNumber + "@s.whatsapp.net";

  try {
    const [result] = await sock.onWhatsApp(jid);

    if (!result?.exists) {
      return res.status(400).json({
        success: false,
        message: "Nomor tidak terdaftar di WhatsApp",
      });
    }

    if (!file) {
      await sock.sendMessage(jid, { text: message });

      return res.json({
        success: true,
        to: cleanNumber,
        type: "text",
      });
    }

    const buffer = await fs.promises.readFile(file.path);

    const mediaPayload = {
      document: buffer,
      mimetype: file.mimetype,
      fileName: file.originalname,
      caption: message || "",
    };

    await sock.sendMessage(jid, mediaPayload);

    return res.json({
      success: true,
      to: cleanNumber,
      type: "file",
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      message: "Gagal kirim",
    });
  } finally {
    if (file && fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
  }
});

// ambil QR untuk ditampilkan di UI
app.get("/qr", async (req, res) => {
  if (isReady) {
    return res.json({
      success: true,
      status: "connected",
      message: "WhatsApp sudah terhubung",
      qr: null,
      qrImage: null,
    });
  }

  if (!latestQr) {
    return res.json({
      success: true,
      status: connectionStatus,
      message: "QR belum tersedia, silakan coba beberapa saat lagi",
      qr: null,
      qrImage: null,
    });
  }

  if (req.query.format === "image") {
    try {
      const pngBuffer = await QRCode.toBuffer(latestQr, { type: "png" });
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "no-store");
      return res.send(pngBuffer);
    } catch (err) {
      console.error("Gagal render PNG QR:", err);
      return res.status(500).json({
        success: false,
        message: "Gagal generate gambar QR",
      });
    }
  }

  return res.json({
    success: true,
    status: "qr",
    message: "Silakan scan QR code",
    qr: latestQr,
    qrImage: latestQrImage,
  });
});

// reset session & scan QR ulang
app.post("/reset-session", async (req, res) => {
  if (isResetting) {
    return res.status(409).json({
      success: false,
      message: "Proses reset session sedang berjalan",
    });
  }

  isResetting = true;
  const wasReady = isReady;
  isReady = false;
  latestQr = null;
  latestQrImage = null;
  connectionStatus = "connecting";

  try {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    if (sock) {
      const oldSock = sock;
      sock = null;

      oldSock.ev.removeAllListeners("creds.update");
      oldSock.ev.removeAllListeners("connection.update");

      if (wasReady) {
        try {
          await Promise.race([
            oldSock.logout(),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error("Logout timeout")), 5000)
            ),
          ]);
        } catch (logoutErr) {
          console.log(
            "Logout skipped/failed (lanjut tutup koneksi):",
            logoutErr?.message || logoutErr
          );
        }
      }

      try {
        oldSock.end(undefined);
      } catch (endErr) {
        console.log("End socket warning:", endErr?.message || endErr);
      }
    }

    await clearAuthState();
    console.log(
      DATABASE_URL
        ? "🗑️ Session di PostgreSQL berhasil dihapus."
        : "🗑️ Isi folder session berhasil dihapus."
    );

    isResetting = false;
    await startWhatsApp();

    return res.json({
      success: true,
      message: "Session berhasil direset. Silakan scan QR ulang di terminal atau endpoint /qr.",
    });
  } catch (err) {
    isResetting = false;
    console.error("Gagal reset session:", err);
    return res.status(500).json({
      success: false,
      message: "Gagal reset session",
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log("Server jalan di port", PORT);
  console.log(`Dokumentasi Scalar: http://localhost:${PORT}/docs`);
});
