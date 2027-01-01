import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webkitLaunchOptions } from "./webkit-runtime.ts";

const previousConfigured = process.env.PLAYWRIGHT_WEBKIT_LIBRARY_PATH;
const previousLibraryPath = process.env.LD_LIBRARY_PATH;
const previousGioModules = process.env.GIO_EXTRA_MODULES;
const previousEglVendorConfig =
  process.env.__EGL_VENDOR_LIBRARY_FILENAMES;
const previousXdgDataDirs = process.env.XDG_DATA_DIRS;
const previousHostValidation =
  process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS;
const previousCi = process.env.CI;
const previousDevDomain = process.env.REPLIT_DEV_DOMAIN;
const temporaryXdgDataDirectory = mkdtempSync(
  join(tmpdir(), "webkit-egl-vendor-"),
);
const eglVendorConfigPath = join(
  temporaryXdgDataDirectory,
  "glvnd",
  "egl_vendor.d",
  "50_mesa.json",
);

try {
  mkdirSync(join(temporaryXdgDataDirectory, "glvnd", "egl_vendor.d"), {
    recursive: true,
  });
  writeFileSync(eglVendorConfigPath, "{}");
  process.env.PLAYWRIGHT_WEBKIT_LIBRARY_PATH =
    "  /configured/webkit:/configured/extra  ";
  process.env.LD_LIBRARY_PATH = "/existing/lib";
  process.env.GIO_EXTRA_MODULES = "  /configured/gio/modules  ";
  process.env.XDG_DATA_DIRS = temporaryXdgDataDirectory;
  process.env.__EGL_VENDOR_LIBRARY_FILENAMES = "/configured/egl.json";
  process.env.CI = "true";
  delete process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS;

  const options = webkitLaunchOptions();
  assert.ok(options, "an explicit WebKit library path must enable the wrapper");
  assert.ok(options.executablePath);
  assert.ok(options.env);
  assert.match(
    options.executablePath,
    /run-playwright-webkit-nix\.sh$/,
    "the launcher must use the repository WebKit wrapper",
  );
  assert.equal(
    options.env.LD_LIBRARY_PATH,
    "/configured/webkit:/configured/extra:/existing/lib",
    "the TypeScript launcher must preserve the trimmed configured path before inherited libraries",
  );
  assert.equal(
    options.env.GIO_EXTRA_MODULES,
    "/configured/gio/modules",
    "the WebKit launch must keep the configured GIO TLS modules",
  );
  assert.equal(
    options.env.__EGL_VENDOR_LIBRARY_FILENAMES,
    eglVendorConfigPath,
    "the WebKit child must receive the Mesa EGL vendor config from XDG data directories",
  );
  assert.equal(
    process.env.GIO_EXTRA_MODULES,
    options.env.GIO_EXTRA_MODULES,
    "the browser child and Playwright host must receive the same GIO modules",
  );
  assert.equal(
    process.env.LD_LIBRARY_PATH,
    options.env.LD_LIBRARY_PATH,
    "host validation and the browser child must receive the same library path",
  );
  assert.equal(
    options.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS,
    "1",
    "the local wrapper launch must retain the host-validation bypass",
  );
  delete process.env.PLAYWRIGHT_WEBKIT_LIBRARY_PATH;
  delete process.env.REPLIT_DEV_DOMAIN;
  assert.deepEqual(
    webkitLaunchOptions(),
    {},
    "host-installed WebKit must explicitly replace inherited Chromium launch options",
  );
} finally {
  if (previousConfigured === undefined) {
    delete process.env.PLAYWRIGHT_WEBKIT_LIBRARY_PATH;
  } else {
    process.env.PLAYWRIGHT_WEBKIT_LIBRARY_PATH = previousConfigured;
  }
  if (previousLibraryPath === undefined) {
    delete process.env.LD_LIBRARY_PATH;
  } else {
    process.env.LD_LIBRARY_PATH = previousLibraryPath;
  }
  if (previousGioModules === undefined) {
    delete process.env.GIO_EXTRA_MODULES;
  } else {
    process.env.GIO_EXTRA_MODULES = previousGioModules;
  }
  if (previousEglVendorConfig === undefined) {
    delete process.env.__EGL_VENDOR_LIBRARY_FILENAMES;
  } else {
    process.env.__EGL_VENDOR_LIBRARY_FILENAMES = previousEglVendorConfig;
  }
  if (previousXdgDataDirs === undefined) {
    delete process.env.XDG_DATA_DIRS;
  } else {
    process.env.XDG_DATA_DIRS = previousXdgDataDirs;
  }
  if (previousHostValidation === undefined) {
    delete process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS;
  } else {
    process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS =
      previousHostValidation;
  }
  if (previousCi === undefined) {
    delete process.env.CI;
  } else {
    process.env.CI = previousCi;
  }
  if (previousDevDomain === undefined) delete process.env.REPLIT_DEV_DOMAIN;
  else process.env.REPLIT_DEV_DOMAIN = previousDevDomain;
  rmSync(temporaryXdgDataDirectory, { recursive: true, force: true });
}

console.log("WebKit runtime launcher tests passed.");