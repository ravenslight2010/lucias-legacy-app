import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { LaunchOptions } from "@playwright/test";

const NIX_LIBRARY_ATTRIBUTES = [
  "gcc.cc.lib",
  "libglvnd",
  "x264.lib",
  "libwpe-fdo",
] as const;

function resolveNixLibraryPath(): string | undefined {
  const configured = process.env.PLAYWRIGHT_WEBKIT_LIBRARY_PATH?.trim();
  if (configured) return configured;
  // Release gates run with CI=true even in the Replit Nix workspace. Keep the
  // local Nix wrapper there, but leave ordinary CI hosts on Playwright's
  // installed system libraries.
  if (process.env.CI && !process.env.REPLIT_DEV_DOMAIN) return undefined;

  try {
    const paths = NIX_LIBRARY_ATTRIBUTES.map((attribute) => {
      const outputPath = execFileSync(
        "nix",
        ["eval", "--raw", `nixpkgs#${attribute}.outPath`],
        { encoding: "utf8" },
      ).trim();
      return `${outputPath}/lib`;
    });
    return paths.join(":");
  } catch {
    return undefined;
  }
}

function resolveGioModulePath(): string | undefined {
  const configured = process.env.GIO_EXTRA_MODULES?.trim();
  if (configured) return configured;

  try {
    const outputPath = execFileSync(
      "nix",
      [
        "build",
        "--no-link",
        "--print-out-paths",
        "nixpkgs#glib-networking",
      ],
      { encoding: "utf8" },
    )
      .trim()
      .split(/\s+/)
      .at(-1);
    if (outputPath) return `${outputPath}/lib/gio/modules`;
  } catch (error) {
    throw new Error(
      "Unable to load WebKit's GIO TLS modules from nixpkgs#glib-networking.",
      { cause: error },
    );
  }

  throw new Error(
    "nixpkgs#glib-networking did not provide a GIO module path for WebKit.",
  );
}

function resolveOpenSslCryptoPath(): string {
  const configured = process.env.PLAYWRIGHT_WEBKIT_OPENSSL_CRYPTO?.trim();
  if (configured) return configured;

  try {
    const outputPath = execFileSync(
      "nix",
      ["eval", "--raw", "nixpkgs#openssl.out.outPath"],
      { encoding: "utf8" },
    ).trim();
    return `${outputPath}/lib/libcrypto.so.3`;
  } catch (error) {
    throw new Error(
      "Unable to load WebKit's matching OpenSSL 3 library from nixpkgs.",
      { cause: error },
    );
  }
}

function resolveEglVendorConfigPath(): string | undefined {
  const configured = process.env.__EGL_VENDOR_LIBRARY_FILENAMES?.trim();
  const dataDirectories = new Set([
    ...(process.env.XDG_DATA_DIRS ?? "").split(":"),
    "/usr/local/share",
    "/usr/share",
  ]);
  for (const dataDirectory of dataDirectories) {
    if (!dataDirectory) continue;
    const candidate = join(
      dataDirectory,
      "glvnd",
      "egl_vendor.d",
      "50_mesa.json",
    );
    if (existsSync(candidate)) return candidate;
  }
  // Prefer a Mesa config registered with this runtime over an inherited
  // platform-wide value, which may point at an incompatible Mesa version.
  return configured || undefined;
}

export function webkitLaunchOptions(): LaunchOptions {
  const nixLibraryPath = resolveNixLibraryPath();
  // An undefined project option inherits the shared Chromium executable.
  // Explicitly override it with Playwright's own engine defaults on CI hosts.
  if (!nixLibraryPath) return {};

  const gioModulePath = resolveGioModulePath();
  const opensslCryptoPath = resolveOpenSslCryptoPath();
  const eglVendorConfigPath = resolveEglVendorConfigPath();
  const libraryPath = [
    nixLibraryPath,
    process.env.LD_LIBRARY_PATH,
  ]
    .filter(Boolean)
    .join(":");
  const skipHostValidation =
    process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS ?? "1";

  // Host validation runs before launchOptions.env is applied. Export the
  // scoped Nix values at config load time as well as to the browser child.
  process.env.LD_LIBRARY_PATH = libraryPath;
  process.env.GIO_EXTRA_MODULES = gioModulePath;
  process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = skipHostValidation;
  if (eglVendorConfigPath) {
    process.env.__EGL_VENDOR_LIBRARY_FILENAMES = eglVendorConfigPath;
  }

  return {
    executablePath: fileURLToPath(
      new URL("./run-playwright-webkit-nix.sh", import.meta.url),
    ),
    env: {
      ...process.env,
      LD_LIBRARY_PATH: libraryPath,
      GIO_EXTRA_MODULES: gioModulePath,
      ...(eglVendorConfigPath
        ? { __EGL_VENDOR_LIBRARY_FILENAMES: eglVendorConfigPath }
        : {}),
      // The preload must reach only MiniBrowser. The shell wrapper resolves
      // Nix paths before setting LD_PRELOAD so Node and the nix CLI keep their
      // own OpenSSL versions.
      PLAYWRIGHT_WEBKIT_LD_PRELOAD: opensslCryptoPath,
      EGL_PLATFORM: process.env.EGL_PLATFORM ?? "surfaceless",
      LIBGL_ALWAYS_SOFTWARE: process.env.LIBGL_ALWAYS_SOFTWARE ?? "1",
      // Replit's Nix libraries are available to the browser process, but are
      // not registered in the host's Debian package database. Playwright's
      // runtime launch is the authoritative check in this environment.
      PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS: skipHostValidation,
    },
  };
}
