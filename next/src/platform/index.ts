// Platform entry for the app (#253): the Capacitor platform inside the native
// shell, the browser one everywhere else. Anything that goes wrong while
// detecting the shell falls back to the browser platform.
import { createBrowserPlatform } from "./browser.ts";
import { createCapacitorPlatform } from "./capacitor.ts";
import { capacitorHost } from "./capacitor-host.ts";
import type { Platform } from "./types.ts";

export { playEventSounds } from "./sounds.ts";

export function selectPlatform(): Platform {
  const browser = createBrowserPlatform();
  try {
    return capacitorHost.isNativePlatform()
      ? createCapacitorPlatform(capacitorHost, browser)
      : browser;
  } catch {
    return browser;
  }
}
