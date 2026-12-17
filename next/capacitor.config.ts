import type { CapacitorConfig } from "@capacitor/cli";

// Capacitor shell (S1-T10, plan.md 12.11): Android only, wrapping the Vite
// build in dist/. The game itself stays a static bundle; this is packaging.
const config: CapacitorConfig = {
  appId: "com.allocsys.plcgame",
  appName: "Castaway",
  webDir: "dist",
};

export default config;
