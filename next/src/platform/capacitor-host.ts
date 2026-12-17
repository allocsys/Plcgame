// The one place that imports @capacitor/core (#253); capacitor.ts takes this
// host as an argument so it can be tested without the runtime.
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { CapacitorHost } from "./capacitor.ts";

export const capacitorHost: CapacitorHost = {
  isNativePlatform: () => Capacitor.isNativePlatform(),
  isPluginAvailable: (name) => Capacitor.isPluginAvailable(name),
  getPlugin: <T>(name: string): T => registerPlugin<T>(name),
};
