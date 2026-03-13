const express = require("express");
const { z } = require("zod");
const zxcvbn = require("zxcvbn");

const app = express();
app.use(express.json({ limit: "10mb" }));

// --- The vulnerable schema ---
// Zod runs ALL validations (including .refine) even if .max() fails.
// This means a 1MB password string still gets fed into zxcvbn, which is O(n²).
const passwordSchema = z.object({
  password: z
    .string()
    .min(3, "Password must be at least 3 characters")
    .max(30, "Password must be at most 30 characters")
    .refine(
      (data) => {
        const result = zxcvbn(data);
        return result.score >= 2;
      },
      { message: "Password is too weak" }
    ),
});

let requestCounter = 0;

// Health check — used to prove the event loop is blocked
app.get("/health", (req, res) => {
  res.json({ status: "ok", uptime: process.uptime(), pid: process.pid });
});

// Memory/CPU stats endpoint for the monitor
app.get("/stats", (req, res) => {
  const mem = process.memoryUsage();
  res.json({
    rss: mem.rss,
    heapUsed: mem.heapUsed,
    heapTotal: mem.heapTotal,
    external: mem.external,
    uptime: process.uptime(),
    cpuUsage: process.cpuUsage(),
    activeRequests: requestCounter,
  });
});

// --- The vulnerable endpoint ---
app.post("/login", (req, res) => {
  const id = ++requestCounter;
  const start = performance.now();
  const payloadSize = JSON.stringify(req.body).length;

  console.log(
    `[REQ #${id}] Received — payload size: ${payloadSize.toLocaleString()} bytes`
  );

  const result = passwordSchema.safeParse(req.body);
  const elapsed = (performance.now() - start).toFixed(2);

  if (!result.success) {
    console.log(`[REQ #${id}] FAILED in ${elapsed}ms — ${result.error.issues[0].message}`);
    return res.status(400).json({
      error: result.error.issues[0].message,
      processingTimeMs: elapsed,
      payloadSize,
    });
  }

  console.log(`[REQ #${id}] OK in ${elapsed}ms`);
  res.json({ message: "Login accepted", processingTimeMs: elapsed });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`\n🔓 Vulnerable server listening on :${PORT}`);
  console.log(`   POST /login   — the vulnerable endpoint`);
  console.log(`   GET  /health  — health check`);
  console.log(`   GET  /stats   — memory/cpu stats\n`);
});
