// App settings (plan.md R5): provider defaults, the animations setting and the settings
// dialog. A is the shared app context from bootstrap.js (cfg, LS, router, start).
import Router from "../engine/planning/router.js";
import Turn from "../engine/story/turn.js";
import Story from "../engine/story/story.js";

export const DEF = { anthropic: "auto", openai: "auto", gemini: "auto", local: "auto" };
// Animations default to always on: the phone's reduce-motion setting used
// to freeze the ambient island, weather overlay and fades while walking and
// work kept playing, so half the game moved and half was a still photo.
// Only an explicit "phone" choice follows the phone for decoration. The
// old stored value "auto" was written on every settings save whether or
// not it was ever chosen, so it counts as unset and gets the new default;
// choosing Auto again stores "phone".
export const motionMode = cfg => cfg?.motion == "phone" ? "phone" : "on";
export const applyMotion = cfg => document.body.classList.toggle("motion-on", motionMode(cfg) == "on");

export function wireSettings(A) {
  const $ = A.$;
  const storyMode = () => Story.mode(A.cfg.story);
  function openCfg() { $("#prov").value = A.cfg.prov; $("#model").value = A.cfg.model || DEF[A.cfg.prov]; $("#key").value = A.cfg.key || ""; $("#url").value = A.cfg.url || Router.LOCAL_URL; showUrl(); $("#story-mode").value = storyMode(); $("#motion").value = motionMode(A.cfg); $("#pace").value = Turn.PACE[A.cfg.pace] ? A.cfg.pace : "normal"; $("#dlg").showModal() }
  A.openCfg = openCfg;
  $("#cfg").onclick = openCfg;
  $("#x").onclick = () => $("#dlg").close();
  $("#dlg").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close() });
  const showUrl = () => { $("#url-row").hidden = $("#prov").value != "local" };
  $("#prov").onchange = e => { $("#model").value = DEF[e.target.value]; showUrl() };
  $("#save").onclick = () => { A.setCfg({ prov: $("#prov").value, model: $("#model").value.trim() || DEF[$("#prov").value], key: $("#key").value.trim(), url: Router.localBase($("#url").value), story: $("#story-mode").value, motion: $("#motion").value == "phone" ? "phone" : "on", pace: $("#pace").value }); applyMotion(A.cfg); try { A.LS.pclCfg = JSON.stringify(A.cfg) } catch { } A.R.reset(); $("#dlg").close(); A.start() };
}
