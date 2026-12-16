// App settings (plan.md R5): provider defaults, the animations setting and the settings
// dialog. A is the shared app context from bootstrap.js (cfg, LS, router, start).
import Router from "../engine/planning/router.js";
import Turn from "../engine/story/turn.js";
import Story from "../engine/story/story.js";

export const DEF = { anthropic: "auto", openai: "auto", gemini: "auto", local: "auto" };
// Animations: "auto" follows the phone for decoration (fades, weather overlay); "on" keeps them even when the phone asks to reduce motion. Walking and work always play.
export const applyMotion = cfg => document.body.classList.toggle("motion-on", cfg.motion == "on");

export function wireSettings(A) {
  const $ = A.$;
  const storyMode = () => Story.mode(A.cfg.story);
  function openCfg() { $("#prov").value = A.cfg.prov; $("#model").value = A.cfg.model || DEF[A.cfg.prov]; $("#key").value = A.cfg.key || ""; $("#url").value = A.cfg.url || Router.LOCAL_URL; showUrl(); $("#story-mode").value = storyMode(); $("#motion").value = A.cfg.motion == "on" ? "on" : "auto"; $("#pace").value = Turn.PACE[A.cfg.pace] ? A.cfg.pace : "normal"; $("#dlg").showModal() }
  A.openCfg = openCfg;
  $("#cfg").onclick = openCfg;
  $("#x").onclick = () => $("#dlg").close();
  $("#dlg").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close() });
  const showUrl = () => { $("#url-row").hidden = $("#prov").value != "local" };
  $("#prov").onchange = e => { $("#model").value = DEF[e.target.value]; showUrl() };
  $("#save").onclick = () => { A.setCfg({ prov: $("#prov").value, model: $("#model").value.trim() || DEF[$("#prov").value], key: $("#key").value.trim(), url: Router.localBase($("#url").value), story: $("#story-mode").value, motion: $("#motion").value == "on" ? "on" : "auto", pace: $("#pace").value }); applyMotion(A.cfg); try { A.LS.pclCfg = JSON.stringify(A.cfg) } catch { } A.R.reset(); $("#dlg").close(); A.start() };
}
