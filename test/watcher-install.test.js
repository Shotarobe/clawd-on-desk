"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert");

const watcherInstall = require("../hooks/watcher-install.js");

describe("watcher-install launch metadata", () => {
  it("buildLaunchEnv emits packaged app metadata for packaged installs", () => {
    const env = watcherInstall.__test.buildLaunchEnv({
      isPackaged: true,
      appPath: "/Applications/Clawd on Desk.app",
      electronExecPath: "/should/not/be/used",
      projectDir: "/should/not/be/used",
    });

    assert.deepStrictEqual(env, {
      CLAWD_WATCH_APP_PATH: "/Applications/Clawd on Desk.app",
    });
  });

  it("buildLaunchEnv emits Electron launch metadata for source installs", () => {
    const env = watcherInstall.__test.buildLaunchEnv({
      isPackaged: false,
      electronExecPath: "/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
      projectDir: "/repo",
    });

    assert.deepStrictEqual(env, {
      CLAWD_WATCH_ELECTRON_EXEC: "/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
      CLAWD_WATCH_PROJECT_DIR: "/repo",
    });
  });

  it("buildPlist embeds EnvironmentVariables for the watcher launch fallback", () => {
    const plist = watcherInstall.__test.buildPlist("/repo/hooks/process-watcher.sh", {
      isPackaged: false,
      electronExecPath: "/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
      projectDir: "/repo",
    });

    assert.match(plist, /<key>EnvironmentVariables<\/key>/);
    assert.match(plist, /<key>CLAWD_WATCH_ELECTRON_EXEC<\/key>/);
    assert.match(plist, /<string>\/repo<\/string>/);
  });

  it("buildPlist sets AbandonProcessGroup so launchd does not reap the spawned Clawd", () => {
    // Without this key, launchd kills every process sharing the script's pgid
    // when the script exits — including the Electron app the script just
    // spawned. Regression coverage so this never gets accidentally dropped.
    const plist = watcherInstall.__test.buildPlist("/repo/hooks/process-watcher.sh", {
      isPackaged: false,
      electronExecPath: "/repo/electron",
      projectDir: "/repo",
    });

    assert.match(plist, /<key>AbandonProcessGroup<\/key>\s*<true\/>/);
  });
});
