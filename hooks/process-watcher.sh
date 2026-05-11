#!/bin/bash
# Clawd on Desk — Agent Process Watcher
# Invoked periodically by the macOS LaunchAgent (com.clawd.agent-watcher).
# Auto-launches Clawd when a tracked agent (Claude Code / Codex) is detected.
# Install/remove via: hooks/watcher-install.js

RUNTIME_JSON="$HOME/.clawd/runtime.json"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

launch_dev() {
  local electron_exec="$1"
  local project_dir="$2"
  if [ -n "$electron_exec" ] && [ -x "$electron_exec" ] && [ -n "$project_dir" ] && [ -d "$project_dir" ]; then
    nohup "$electron_exec" "$project_dir" >/dev/null 2>&1 &
    disown $!
    exit 0
  fi
}

launch_node() {
  local node_exec="$1"
  local launch_js="$2"
  if [ -n "$launch_js" ] && [ -f "$launch_js" ]; then
    if [ -z "$node_exec" ] || [ ! -x "$node_exec" ]; then
      node_exec=$(command -v node 2>/dev/null)
    fi
    if [ -n "$node_exec" ] && [ -x "$node_exec" ]; then
      nohup "$node_exec" "$launch_js" >/dev/null 2>&1 &
      disown $!
      exit 0
    fi
  fi
}

launch_packaged() {
  local app_path="$1"
  if [ -n "$app_path" ] && [ -d "$app_path" ]; then
    open -g -a "$app_path" 2>/dev/null && exit 0
  fi
}

# 1. Check if any tracked agent process is running.
# `pgrep -x` is unreliable on macOS for Electron-style apps: it matches argv[0]
# from the kernel, which for Launch-Services-spawned apps is the full path
# (e.g. /Applications/Claude.app/Contents/MacOS/Claude), not the basename.
# That makes `pgrep -x claude` silently miss Claude.app and the Claude Code
# subprocess. `ps -axo comm` exposes the same full path — we strip to basename
# via the regex anchor. The `pgrep -f claude-code` fallback covers
# npm-installed Claude Code that runs as `node` with the CLI in argv.
if ! ps -axo comm 2>/dev/null | grep -qE '(^|/)(claude|Claude|codex|Codex)$' \
   && ! pgrep -f "claude-code" >/dev/null 2>&1; then
  exit 0
fi

# 2. Probe Clawd's HTTP server via the port stored in runtime.json
if [ -f "$RUNTIME_JSON" ]; then
  PORT=$(python3 -c "import json; d=json.load(open('$RUNTIME_JSON')); print(d.get('port',''))" 2>/dev/null)
  if [ -n "$PORT" ]; then
    if nc -z -w1 127.0.0.1 "$PORT" 2>/dev/null; then
      exit 0  # Clawd already running
    fi
  fi
fi

# 3. Launch Clawd
# First preference: persistent metadata injected into the LaunchAgent plist at
# install time. This survives Clawd being closed, whereas runtime.json is
# intentionally removed during shutdown.
launch_dev "${CLAWD_WATCH_ELECTRON_EXEC:-}" "${CLAWD_WATCH_PROJECT_DIR:-}"
launch_node "${CLAWD_WATCH_NODE_EXEC:-}" "${CLAWD_WATCH_LAUNCH_JS:-}"
launch_packaged "${CLAWD_WATCH_APP_PATH:-}"

if [ -f "$RUNTIME_JSON" ]; then
  # --- Dev mode (preferred): Electron binary + project dir ---
  # launchd does NOT set ELECTRON_RUN_AS_NODE, so Electron starts in GUI mode
  # directly — no Node.js intermediary needed.
  ELECTRON_EXEC=$(python3 -c "import json; d=json.load(open('$RUNTIME_JSON')); print(d.get('electronExecPath','') or '')" 2>/dev/null)
  PROJECT_DIR=$(python3 -c "import json; d=json.load(open('$RUNTIME_JSON')); print(d.get('projectDir','') or '')" 2>/dev/null)
  launch_dev "$ELECTRON_EXEC" "$PROJECT_DIR"

  # --- Dev mode (legacy fallback): node binary + launch.js ---
  NODE_EXEC=$(python3 -c "import json; d=json.load(open('$RUNTIME_JSON')); print(d.get('nodeExecPath','') or '')" 2>/dev/null)
  LAUNCH_JS=$(python3 -c "import json; d=json.load(open('$RUNTIME_JSON')); print(d.get('launchScript','') or '')" 2>/dev/null)
  launch_node "$NODE_EXEC" "$LAUNCH_JS"

  # --- Packaged mode: .app bundle path stored in runtime.json ---
  APP_PATH=$(python3 -c "import json; d=json.load(open('$RUNTIME_JSON')); print(d.get('appPath','') or '')" 2>/dev/null)
  launch_packaged "$APP_PATH"
fi

# 4. Last-resort source fallback: derive the repo root from this script path.
launch_dev "${CLAWD_WATCH_ELECTRON_EXEC:-}" "$REPO_ROOT"
launch_node "${CLAWD_WATCH_NODE_EXEC:-}" "$REPO_ROOT/launch.js"

# 5. Fallback: search the filesystem via Spotlight
FOUND=$(mdfind "kMDItemFSName == 'Clawd on Desk.app'" 2>/dev/null | head -1)
[ -n "$FOUND" ] && open -g -a "$FOUND" 2>/dev/null
