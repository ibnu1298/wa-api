const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "WhatsApp API Service",
    version: "1.0.0",
    description:
      "Dokumentasi REST API untuk layanan WhatsApp berbasis Baileys (kirim teks, kirim file, ambil QR untuk UI, dan reset session).",
  },
  servers: [
    {
      url: "/",
      description: "Server saat ini",
    },
  ],
  tags: [
    {
      name: "Messages",
      description: "Endpoint untuk mengirim pesan teks maupun file/dokumen.",
    },
    {
      name: "Session",
      description: "Endpoint untuk manajemen sesi WhatsApp dan QR code.",
    },
  ],
  paths: {
    "/send": {
      post: {
        tags: ["Messages"],
        summary: "Kirim pesan teks",
        description: "Mengirim pesan teks ke nomor WhatsApp tujuan.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["to", "message"],
                properties: {
                  to: {
                    type: "string",
                    description: "Nomor tujuan format internasional tanpa tanda + (contoh: 6281234567890)",
                    example: "6281234567890",
                  },
                  message: {
                    type: "string",
                    description: "Isi pesan teks yang akan dikirim",
                    example: "Halo, ini pesan dari WhatsApp API!",
                  },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: "Pesan berhasil dikirim",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    status: { type: "boolean", example: true },
                    message: { type: "string", example: "Pesan berhasil dikirim" },
                  },
                },
              },
            },
          },
          400: {
            description: "Parameter to atau message tidak diisi",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    status: { type: "boolean", example: false },
                    message: { type: "string", example: "to dan message wajib diisi" },
                  },
                },
              },
            },
          },
          500: {
            description: "Gagal mengirim pesan",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    status: { type: "boolean", example: false },
                    message: { type: "string", example: "Gagal kirim pesan" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/send-file": {
      post: {
        tags: ["Messages"],
        summary: "Kirim file / dokumen (atau teks)",
        description:
          "Mengirim file dokumen (maksimal 10 MB) beserta caption opsional, atau mengirim teks saja jika tanpa file. Nomor tujuan akan divalidasi terlebih dahulu di WhatsApp.",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["to"],
                properties: {
                  to: {
                    type: "string",
                    description: "Nomor WhatsApp tujuan (10-15 digit, diawali kode negara seperti 62)",
                    example: "6281234567890",
                  },
                  message: {
                    type: "string",
                    description: "Caption file, atau pesan teks jika file tidak dilampirkan",
                    example: "Berikut terlampir dokumen invoice.",
                  },
                  file: {
                    type: "string",
                    format: "binary",
                    description: "File dokumen yang ingin dikirim (maksimal 10 MB)",
                  },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: "File atau pesan berhasil dikirim",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    to: { type: "string", example: "6281234567890" },
                    type: {
                      type: "string",
                      enum: ["file", "text"],
                      example: "file",
                    },
                  },
                },
              },
            },
          },
          400: {
            description: "Validasi gagal (parameter kurang, format nomor salah, atau nomor tidak terdaftar di WhatsApp)",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: false },
                    message: {
                      type: "string",
                      example: "Nomor tidak terdaftar di WhatsApp",
                    },
                  },
                },
              },
            },
          },
          503: {
            description: "WhatsApp belum terkoneksi",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: false },
                    message: { type: "string", example: "WhatsApp belum siap" },
                  },
                },
              },
            },
          },
          500: {
            description: "Gagal mengirim file/pesan",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: false },
                    message: { type: "string", example: "Gagal kirim" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/qr": {
      get: {
        tags: ["Session"],
        summary: "Ambil QR Code untuk UI",
        description:
          "Mengambil status koneksi WhatsApp dan QR code terbaru dalam bentuk string & Base64 PNG Data URL (default), atau langsung sebagai gambar PNG jika `format=image`.",
        parameters: [
          {
            name: "format",
            in: "query",
            required: false,
            description: "Format output: `json` (default) atau `image` (langsung PNG)",
            schema: {
              type: "string",
              enum: ["json", "image"],
              default: "json",
            },
          },
        ],
        responses: {
          200: {
            description: "Berhasil mengambil status / QR code",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    status: {
                      type: "string",
                      enum: ["qr", "connected", "connecting", "disconnected", "logged_out"],
                      example: "qr",
                    },
                    message: { type: "string", example: "Silakan scan QR code" },
                    qr: {
                      type: ["string", "null"],
                      description: "Raw QR string (null jika sudah connected atau belum tersedia)",
                      example: "2@exampleQrString...",
                    },
                    qrImage: {
                      type: ["string", "null"],
                      description: "Data URL PNG Base64 siap pasang di <img src=...>",
                      example: "data:image/png;base64,iVBORw0KGgo...",
                    },
                  },
                },
              },
              "image/png": {
                schema: {
                  type: "string",
                  format: "binary",
                },
              },
            },
          },
          500: {
            description: "Gagal generate gambar QR",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: false },
                    message: { type: "string", example: "Gagal generate gambar QR" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/reset-session": {
      post: {
        tags: ["Session"],
        summary: "Reset session & scan QR ulang",
        description:
          "Memutuskan koneksi WhatsApp saat ini, menghapus seluruh data di folder `session/`, lalu memulai ulang koneksi agar QR code baru muncul untuk di-scan ulang.",
        responses: {
          200: {
            description: "Session berhasil direset",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    message: {
                      type: "string",
                      example: "Session berhasil direset. Silakan scan QR ulang di terminal.",
                    },
                  },
                },
              },
            },
          },
          409: {
            description: "Proses reset session sedang berjalan",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: false },
                    message: {
                      type: "string",
                      example: "Proses reset session sedang berjalan",
                    },
                  },
                },
              },
            },
          },
          500: {
            description: "Gagal reset session",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: false },
                    message: { type: "string", example: "Gagal reset session" },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

module.exports = openApiSpec;
