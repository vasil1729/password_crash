# Password Crash — Zod Refinement CPU DoS Reproduction

Demonstrates how a Zod `.refine()` calling `zxcvbn()` creates a CPU denial-of-service
vulnerability. Even though `.max(30)` exists, Zod runs the `.refine()` callback on the
**full input**, blocking the Node.js event loop.

## Quick Start

```bash
# 1. Build and start the constrained container (0.5 CPU, 128MB RAM)
docker compose up --build -d

# 2. Open the live monitor (like a task manager)
npm install        # needed for blessed-contrib + dockerode on host
node monitor.js    # press 'a' to trigger attack, 'q' to quit

# 3. Or run the scripted attack
node attack.js
```

## Architecture

| File              | Purpose                                              |
| ----------------- | ---------------------------------------------------- |
| `server.js`       | Vulnerable Express server with Zod + zxcvbn          |
| `attack.js`       | Sends 1M-char password + concurrent healthy requests |
| `monitor.js`      | Live terminal dashboard (CPU, memory, latency)       |
| `Dockerfile`      | Alpine Node 20 image                                 |
| `docker-compose.yml` | Resource-limited container (0.5 CPU, 128MB)       |

## What You'll See

1. **Baseline**: `/health` responds in ~1ms
2. **Attack**: A 1M-char password is sent to `/login`
3. **Blocked**: All `/health` requests hang until zxcvbn finishes (~10-60s)
4. **Result**: Zod eventually returns "max 30 chars" error, but the damage is done

## Monitor Keyboard Shortcuts

- `a` — Trigger a 1M-character attack from the monitor
- `q` / `Esc` — Quit
