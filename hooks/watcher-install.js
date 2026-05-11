// Clawd on Desk — Agent Watcher LaunchAgent Installer (macOS only)
// Installs/uninstalls a macOS LaunchAgent that polls for tracked agent
// processes (Claude Code, Codex) and auto-launches Clawd when found.
//
// Usage (from main.js deps injection):
//   const { installWatcher, uninstallWatcher, isWatcherInstalled } = require("./watcher-install");
//   installWatcher(watcherScriptPath);   // called when autoStartWatcher turns on
//   uninstallWatcher();                  // called when autoStartWatcher turns off

"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

const PLIST_LABEL = "com.clawd.agent-watcher";
const LAUNCH_AGENTS_DIR = path.join(os.homedir(), "Library", "LaunchAgents");
const PLIST_PATH = path.join(LAUNCH_AGENTS_DIR, `${PLIST_LABEL}.plist`);

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildLaunchEnv(options = {}) {
  const env = {};

  if (options.isPackaged) {
    if (typeof options.appPath === "string" && options.appPath) {
      env.CLAWD_WATCH_APP_PATH = options.appPath;
    }
    return env;
  }

  if (typeof options.electronExecPath === "string" && options.electronExecPath) {
    env.CLAWD_WATCH_ELECTRON_EXEC = options.electronExecPath;
  }
  if (typeof options.projectDir === "string" && options.projectDir) {
    env.CLAWD_WATCH_PROJECT_DIR = options.projectDir;
  }
  if (typeof options.nodeExecPath === "string" && options.nodeExecPath) {
    env.CLAWD_WATCH_NODE_EXEC = options.nodeExecPath;
  }
  if (typeof options.launchScript === "string" && options.launchScript) {
    env.CLAWD_WATCH_LAUNCH_JS = options.launchScript;
  }
  return env;
}

function buildPlist(scriptPath, options = {}) {
  const launchEnv = buildLaunchEnv(options);
  const envBlock = Object.keys(launchEnv).length
    ? [
        "  <key>EnvironmentVariables</key>",
        "  <dict>",
        ...Object.entries(launchEnv).flatMap(([key, value]) => [
          `    <key>${xmlEscape(key)}</key>`,
          `    <string>${xmlEscape(value)}</string>`,
        ]),
        "  </dict>",
      ].join("\n") + "\n"
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${PLIST_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${scriptPath}</string>
  </array>
  <key>StartInterval</key>
  <integer>15</integer>
  <key>RunAtLoad</key>
  <true/>
  <!--
    AbandonProcessGroup is REQUIRED for a watcher pattern.
    Without it, when this short-lived script exits, launchd sends SIGTERM/SIGKILL
    to every process sharing the script's process-group ID — which includes the
    Electron app we just spawned. nohup + disown do not change the pgid, so the
    freshly-launched Clawd would be killed within ~1s of starting. Setting this
    to true lets the spawned Clawd outlive the watcher invocation.
    See: launchd.plist(5) — AbandonProcessGroup.
  -->
  <key>AbandonProcessGroup</key>
  <true/>
${envBlock}  <key>StandardOutPath</key>
  <string>/dev/null</string>
  <key>StandardErrorPath</key>
  <string>/dev/null</string>
</dict>
</plist>
`;
}

function isWatcherInstalled() {
  if (process.platform !== "darwin") return false;
  return fs.existsSync(PLIST_PATH);
}

function installWatcher(watcherScriptPath, launchOptions = {}) {
  if (process.platform !== "darwin") return;

  const scriptPath = watcherScriptPath || path.resolve(__dirname, "process-watcher.sh");

  // Make the script executable
  try { fs.chmodSync(scriptPath, 0o755); } catch {}

  fs.mkdirSync(LAUNCH_AGENTS_DIR, { recursive: true });

  // Write plist atomically
  const tmp = `${PLIST_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buildPlist(scriptPath, launchOptions), "utf8");
  fs.renameSync(tmp, PLIST_PATH);

  // Unload any stale copy first, then load
  try { execFileSync("launchctl", ["unload", PLIST_PATH], { stdio: "ignore" }); } catch {}
  execFileSync("launchctl", ["load", PLIST_PATH], { stdio: "pipe" });
}

function uninstallWatcher() {
  if (process.platform !== "darwin") return;
  if (!fs.existsSync(PLIST_PATH)) return;

  try { execFileSync("launchctl", ["unload", PLIST_PATH], { stdio: "ignore" }); } catch {}
  try { fs.unlinkSync(PLIST_PATH); } catch {}
}

module.exports = {
  installWatcher,
  uninstallWatcher,
  isWatcherInstalled,
  PLIST_PATH,
  __test: {
    buildLaunchEnv,
    buildPlist,
    xmlEscape,
  },
};
