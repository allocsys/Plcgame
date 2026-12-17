import { createState } from "../sim/state.ts";
import { hashState } from "../sim/hash.ts";

// Placeholder entry (S1-T1): proves the toolchain and sim core wire up.
// The real loop, renderer and input arrive in S1-T6/S1-T7.
const state = createState(1);
const app = document.getElementById("app");
if (app) {
  app.textContent = `Plcgame next — sim v${state.version}, step ${state.step}, hash ${hashState(state)}`;
}
