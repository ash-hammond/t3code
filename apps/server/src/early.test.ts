// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as Http from "node:http"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL, flat = (s) => s.replace(/\s+/g, " ").trim();
it("provider sign-in in the Windows desktop app", async () => {
  D.os(); D.build(L); const codex = null;
  const root = K.tmp("signin"), ctl = P.join(root, "ctl"); FS.mkdirSync(ctl); let visits = 0;
  // The page the real default browser opens. Loading it is what approves the sign-in.
  const web = Http.createServer((q, r) => { const m = /^\/login\/(\w+)/.exec(q.url)?.[1]; if (m) { visits++; out(`${L} browser opened /login/${m} with ${/Edg/.test(q.headers["user-agent"]) ? "Edge" : q.headers["user-agent"]}`); if (!FS.existsSync(P.join(ctl, "manual"))) FS.writeFileSync(P.join(ctl, `go-${m}`), "ok"); } r.end("<h1>Signed in, you can close this tab</h1>"); });
  await new Promise((r) => web.listen(0, "127.0.0.1", r)); FS.writeFileSync(P.join(ctl, "url"), `http://127.0.0.1:${web.address().port}/login/`);
  const inst = (mode, displayName) => ({ driver: "acpRegistry", displayName, enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [P.join(import.meta.dirname, "e2eSign.mjs"), ctl, mode] } });
  const one = (n) => { const c = P.join(root, n); FS.mkdirSync(c, { recursive: true }); FS.copyFileSync(P.join(ctl, "url"), P.join(c, "url")); const x = inst("browser", `Demo ${n}`); x.config.commandArgs[1] = c; return x; }; FS.writeFileSync(P.join(ctl, "manual"), "");
  const a = await K.launch(root, { providerInstances: { bquick: one("bquick"), bslow: one("bslow") } }, codex ? { PATH: `${P.dirname(codex)};${process.env.PATH ?? process.env.Path}`, CODEX_HOME: P.join(root, "codex-home") } : {}); FS.mkdirSync(P.join(root, "codex-home"), { recursive: true });
  const { page } = a; const pic = (n) => K.shot(page, n);
  // Holds only the reply to the named request, like a slow connection would.
  const hold = { tag: null, ids: new Set(), queue: [], release: null };
  await page.routeWebSocket(/.*/, (ws) => { const s = ws.connectToServer(); hold.seen = true;
    ws.onMessage((m) => { try { for (const x of [JSON.parse(String(m))].flat()) if (hold.tag && x.tag === hold.tag) { hold.ids.add(String(x.id)); out(`${L} request ${x.tag} held`); } } catch {} s.send(m); });
    s.onMessage((m) => { try { const l = [JSON.parse(String(m))].flat(); const kept = l.filter((x) => x._tag === "Exit" && hold.ids.has(String(x.requestId))); if (kept.length) { hold.queue.push(() => ws.send(JSON.stringify(kept))); const rest = l.filter((x) => !kept.includes(x)); if (rest.length) ws.send(JSON.stringify(rest)); return; } } catch {} ws.send(m); }); }).catch((e) => out("route " + e.message));
  const free = () => { hold.tag = null; hold.queue.splice(0).forEach((f) => f()); hold.ids.clear(); };
  const dlg = () => page.locator('[role="dialog"]').filter({ visible: true }).last();
  const btn = (n, scope = page) => scope.getByRole("button", { name: n, exact: typeof n === "string" }).filter({ visible: true }).first();
  const focus = () => page.evaluate(() => { const e = document.activeElement; return e === document.body ? "body" : (e?.innerText || e?.getAttribute("aria-label") || e?.tagName).trim().slice(0, 60); });
  const row = async () => { const t = await K.text(page); const i = t.lastIndexOf("\nAccount\n"); return flat(t.slice(i, i + 230)); };
  const dialogs = () => page.locator('[role="dialog"]').filter({ visible: true }).count();
  const say = async (w) => out(`${L} ${w}: dialogs ${await dialogs()}, focus ${JSON.stringify(await focus())}, dialog ${JSON.stringify((await dialogs()) ? flat(await dlg().innerText()).slice(0, 260) : "")}, row ${JSON.stringify((await row()).slice(0, 170))}`);
  const open = async (id) => { await a.go(`#/settings/providers?environmentId=${a.environmentId}&instanceId=${id}`); await K.until(async () => /\nAccount\n/.test(await K.text(page)), 25_000, `account row of ${id}`); await K.until(async () => !/Discovering/.test(await K.text(page)), 40_000); await sleep(800); };
  const press = (n) => btn(n).click({ timeout: 15_000 });
  try {
    await a.onboarded(); await K.size(a, 1200, 820); out(`${L} websocket seen ${!!hold.seen}`);
    const ws = await W.connect(a.home, a.state().origin); const back = (ms) => K.until(() => btn("Sign out").count(), ms);
    for (const [id, how] of [["bquick", "app"], ["bslow", "server"]]) await K.part(page, id, async () => {
      const c = P.join(root, id); await open(id); await press("Sign in"); await btn("Open browser").click({ timeout: 30_000 }); await K.until(() => FS.existsSync(P.join(c, "log-browser")) && /accept/.test(FS.readFileSync(P.join(c, "log-browser"), "utf8")), 20_000, "consent"); FS.writeFileSync(P.join(c, "go-browser"), "ok");
      await K.until(async () => /Signed in\./.test(await row()), 40_000, "signed in"); if (await btn("Done").count()) await press("Done"); await sleep(300); out(`${L} RESULT ${id} just signed in: Change account ${await btn("Change account").count()}, Sign out ${await btn("Sign out").count()}`); await pic(`${id}-just`);
      if (how === "app") { const t = Date.now(); await K.until(() => btn("Change account").count(), 30_000); out(`${L} RESULT ${id} Change account offered after ${((Date.now() - t) / 1000).toFixed(1)} s, Sign out ${await btn("Sign out").count()}`); await press("Change account"); await btn("Open browser").waitFor({ timeout: 30_000 }); await sleep(500); await btn(/^Cancel/).click(); }
      else { const s = await ws.call("provider.auth.start", { instanceId: id, methodId: "web", callbackMode: "server" }); await sleep(1100); await ws.call("provider.auth.cancel", { instanceId: id, flowId: s.flowId }); }
      out(`${L} RESULT ${id} early change by ${how}, cancelled: Sign out ${(await back(20_000)) ? "is back" : "is missing after 20 s"}; row ${JSON.stringify((await row()).slice(0, 80))}`); await pic(`${id}-after`);
      if (!(await btn("Sign out").count())) { const r = page.getByRole("button", { name: /Checked|Refresh|Check/ }).filter({ visible: true }).first(); if (await r.count()) { await r.click(); out(`${L} RESULT ${id} after Refresh: Sign out ${(await back(20_000)) ? "is back" : "is missing after 20 s"}`); } else out(`${L} no refresh button`); }
    }); ws.close();
  } finally { free(); await a.close(); web.closeAllConnections(); web.close(); }
}, 900_000);
