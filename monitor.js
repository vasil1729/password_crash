/**
 * monitor.js — Live "task manager" style dashboard for the Docker container.
 *
 * Shows real-time CPU %, memory usage, event-loop responsiveness,
 * and container stats in a terminal UI (blessed-contrib).
 *
 * Usage:  node monitor.js
 *         (run OUTSIDE the container, while docker-compose is up)
 */

const blessed = require("blessed");
const contrib = require("blessed-contrib");
const http = require("http");
const Docker = require("dockerode");

const docker = new Docker({ socketPath: "/var/run/docker.sock" });
const CONTAINER_NAME = "password_crash";
const APP_URL = "http://localhost:3000";
const HISTORY_LEN = 120; // data points to keep

// --- Data buffers ---
const cpuHistory = new Array(HISTORY_LEN).fill(0);
const memHistory = new Array(HISTORY_LEN).fill(0);
const latencyHistory = new Array(HISTORY_LEN).fill(0);
const labels = new Array(HISTORY_LEN).fill("");

let tickCount = 0;

// --- Screen setup ---
const screen = blessed.screen({
  smartCSR: true,
  title: "Password Crash — Live Monitor",
});

const grid = new contrib.grid({ rows: 12, cols: 12, screen });

// CPU chart (top-left)
const cpuLine = grid.set(0, 0, 4, 6, contrib.line, {
  label: " CPU % (container) ",
  style: { line: "cyan", text: "green", baseline: "black" },
  xLabelPadding: 3,
  showLegend: false,
  maxY: 100,
});

// Memory chart (top-right)
const memLine = grid.set(0, 6, 4, 6, contrib.line, {
  label: " Memory MB (container) ",
  style: { line: "magenta", text: "green", baseline: "black" },
  xLabelPadding: 3,
  showLegend: false,
});

// Latency chart (middle)
const latLine = grid.set(4, 0, 4, 12, contrib.line, {
  label: " /health Latency ms (event-loop responsiveness) ",
  style: { line: "yellow", text: "green", baseline: "black" },
  xLabelPadding: 3,
  showLegend: false,
});

// Log box (bottom-left)
const logBox = grid.set(8, 0, 4, 8, contrib.log, {
  label: " Event Log ",
  fg: "green",
  selectedFg: "green",
  tags: true,
});

// Gauges (bottom-right)
const cpuGauge = grid.set(8, 8, 2, 4, contrib.gauge, {
  label: " CPU ",
  stroke: "cyan",
  fill: "white",
});

const memGauge = grid.set(10, 8, 2, 4, contrib.gauge, {
  label: " Memory ",
  stroke: "magenta",
  fill: "white",
});

// --- Data fetchers ---

// Docker container stats (CPU + Memory)
async function getContainerStats() {
  try {
    const container = docker.getContainer(CONTAINER_NAME);
    const stream = await container.stats({ stream: false });

    // CPU %
    const cpuDelta =
      stream.cpu_stats.cpu_usage.total_usage -
      stream.precpu_stats.cpu_usage.total_usage;
    const systemDelta =
      stream.cpu_stats.system_cpu_usage -
      stream.precpu_stats.system_cpu_usage;
    const numCpus = stream.cpu_stats.online_cpus || 1;
    const cpuPercent =
      systemDelta > 0 ? (cpuDelta / systemDelta) * numCpus * 100 : 0;

    // Memory
    const memUsageMB = stream.memory_stats.usage / (1024 * 1024);
    const memLimitMB = stream.memory_stats.limit / (1024 * 1024);

    return {
      cpuPercent: Math.min(cpuPercent, 100),
      memUsageMB,
      memLimitMB,
      memPercent: (memUsageMB / memLimitMB) * 100,
    };
  } catch (err) {
    return null;
  }
}

// Health endpoint latency (measures event-loop responsiveness)
function getHealthLatency() {
  return new Promise((resolve) => {
    const start = performance.now();
    const req = http.get(`${APP_URL}/health`, { timeout: 5000 }, (res) => {
      res.resume();
      res.on("end", () => resolve(performance.now() - start));
    });
    req.on("error", () => resolve(-1));
    req.on("timeout", () => {
      req.destroy();
      resolve(5000);
    });
  });
}

// --- Main tick ---
async function tick() {
  tickCount++;
  const now = new Date().toLocaleTimeString();

  const [stats, latency] = await Promise.all([
    getContainerStats(),
    getHealthLatency(),
  ]);

  // Shift in new data
  cpuHistory.shift();
  memHistory.shift();
  latencyHistory.shift();
  labels.shift();

  if (stats) {
    cpuHistory.push(parseFloat(stats.cpuPercent.toFixed(1)));
    memHistory.push(parseFloat(stats.memUsageMB.toFixed(1)));
    cpuGauge.setPercent(Math.round(stats.cpuPercent));
    memGauge.setPercent(Math.round(stats.memPercent));

    if (stats.cpuPercent > 80) {
      logBox.log(`{red-fg}⚠ CPU SPIKE: ${stats.cpuPercent.toFixed(1)}%{/}`);
    }
    if (stats.memPercent > 80) {
      logBox.log(
        `{red-fg}⚠ MEMORY HIGH: ${stats.memUsageMB.toFixed(1)}MB / ${stats.memLimitMB.toFixed(0)}MB{/}`
      );
    }
  } else {
    cpuHistory.push(0);
    memHistory.push(0);
    if (tickCount % 10 === 0) {
      logBox.log(`{yellow-fg}⚠ Container '${CONTAINER_NAME}' not found{/}`);
    }
  }

  if (latency >= 0) {
    latencyHistory.push(parseFloat(latency.toFixed(1)));
    if (latency > 1000) {
      logBox.log(
        `{red-fg}🔥 EVENT LOOP BLOCKED — /health latency: ${latency.toFixed(0)}ms{/}`
      );
    } else if (latency > 100) {
      logBox.log(
        `{yellow-fg}⚡ Latency spike: ${latency.toFixed(0)}ms{/}`
      );
    }
  } else {
    latencyHistory.push(0);
  }

  labels.push(now);

  // Update charts
  cpuLine.setData([{ title: "CPU", x: labels, y: cpuHistory }]);
  memLine.setData([{ title: "Mem", x: labels, y: memHistory }]);
  latLine.setData([{ title: "Latency", x: labels, y: latencyHistory }]);

  screen.render();
}

// --- Keyboard shortcuts ---
screen.key(["escape", "q", "C-c"], () => process.exit(0));

screen.key(["a"], () => {
  logBox.log("{cyan-fg}🎯 Triggering attack (1M char password)...{/}");
  const payload = JSON.stringify({ password: "A".repeat(1_000_000) });
  const req = http.request(
    {
      hostname: "localhost",
      port: 3000,
      path: "/login",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
      timeout: 120_000,
    },
    (res) => {
      res.resume();
      res.on("end", () =>
        logBox.log("{green-fg}✅ Attack request completed{/}")
      );
    }
  );
  req.on("error", (e) =>
    logBox.log(`{red-fg}❌ Attack error: ${e.message}{/}`)
  );
  req.write(payload);
  req.end();
});

// --- Start ---
logBox.log("{green-fg}🖥  Password Crash Monitor started{/}");
logBox.log("{cyan-fg}   Press 'a' to trigger attack, 'q' to quit{/}");
logBox.log("");

setInterval(tick, 1000);
tick();

screen.render();
