// Director app wiring (S5-T3): loads the provider config from
// platform storage (never the save), builds the provider
// director when configured, and hands the controller a getter
// so Menu settings take effect without a restart. Scenarios
// stay director-free so the perf gate is unchanged.

import { createDirectorController } from "../director/controller.ts";
import type { DirectorController, VisibilitySource } from "../director/controller.ts";
import { cleanConfig, directorReady, loadConfig, saveConfig } from "../director/config.ts";
import type { DirectorConfig } from "../director/config.ts";
import { createProviderDirector, providerTimeoutMs } from "../director/providers.ts";
import type { Director } from "../director/types.ts";
import type { StorageAdapter } from "../platform/types.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";

export interface DirectorWiring {
  controller: DirectorController;
  config(): DirectorConfig;
  setConfig(config: DirectorConfig): void;
}

export async function createDirectorWiring(deps: {
  storage: StorageAdapter;
  enqueue(command: Command): void;
  getState(): SimState;
  // Platform lifecycle: the call timeout counts visible time only.
  visibility?: VisibilitySource;
}): Promise<DirectorWiring> {
  let config = await loadConfig(deps.storage);
  let director: Director | null = null;
  const rebuild = (): void => {
    director = directorReady(config) ? createProviderDirector(config) : null;
  };
  rebuild();
  const controller = createDirectorController({
    director: () => director,
    // Local models may load slowly; the controller timeout is
    // read per call from the config in force.
    get timeoutMs() {
      return providerTimeoutMs(config);
    },
    enqueue: deps.enqueue,
    getState: deps.getState,
    visibility: deps.visibility,
  });
  return {
    controller,
    config: () => config,
    setConfig(next: DirectorConfig): void {
      config = cleanConfig(next);
      rebuild();
      void saveConfig(deps.storage, config);
    },
  };
}
