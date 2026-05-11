"use strict";

const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { setTimeout: delay } = require("node:timers/promises");

const tempDirs = [];

function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeExecutable(filePath, source) {
  fs.writeFileSync(filePath, source, "utf8");
  fs.chmodSync(filePath, 0o755);
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("process-watcher", () => {
  it("launches Clawd from LaunchAgent env metadata when runtime.json is absent", async () => {
    const fakeBin = makeTempDir("clawd-watcher-bin-");
    const fakeHome = makeTempDir("clawd-watcher-home-");
    const fakeProjectDir = makeTempDir("clawd-watcher-project-");
    const fakeElectronExec = path.join(fakeBin, "electron");
    const captureFile = path.join(fakeHome, "launch.txt");

    // ps -axo comm: the script greps the output for /(claude|codex)$
    // Returning a fake `/usr/bin/claude` line makes the agent check pass.
    writeExecutable(path.join(fakeBin, "ps"), "#!/bin/sh\necho /usr/bin/claude\n");
    // pgrep is still used as a fallback (`pgrep -f claude-code`). It is not
    // strictly needed for this test path, but stub it so the real /usr/bin/pgrep
    // is never reached (it could find Claude Code processes on the dev host).
    writeExecutable(path.join(fakeBin, "pgrep"), "#!/bin/sh\nexit 1\n");
    writeExecutable(
      path.join(fakeBin, "nohup"),
      `#!/bin/sh\nprintf '%s\\n' \"$@\" > "${captureFile}"\nexit 0\n`
    );
    writeExecutable(fakeElectronExec, "#!/bin/sh\nexit 0\n");

    execFileSync("bash", ["hooks/process-watcher.sh"], {
      cwd: path.resolve(__dirname, ".."),
      env: {
        ...process.env,
        HOME: fakeHome,
        PATH: `${fakeBin}:/usr/bin:/bin:/usr/sbin:/sbin`,
        CLAWD_WATCH_ELECTRON_EXEC: fakeElectronExec,
        CLAWD_WATCH_PROJECT_DIR: fakeProjectDir,
      },
      stdio: "pipe",
    });

    for (let i = 0; i < 20 && !fs.existsSync(captureFile); i++) {
      await delay(25);
    }

    const launchedArgs = fs.readFileSync(captureFile, "utf8").trim().split("\n");
    assert.deepStrictEqual(launchedArgs, [fakeElectronExec, fakeProjectDir]);
  });
});
