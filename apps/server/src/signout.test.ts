// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as Http from "node:http"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL, flat = (s) => s.replace(/\s+/g, " ").trim();
it("provider sign-in in the Windows desktop app", async () => {
  D.os(); const codexP = K.codexExe().catch((e) => { out("codex " + e.message); return null; }); D.build(L); const codex = await codexP;
  const root = K.tmp("signin"), ctl = P.join(root, "ctl"); FS.mkdirSync(ctl); let visits = 0;
  // The page the real default browser opens. Loading it is what approves the sign-in.
  const web = Http.createServer((q, r) => { const m = /^\/login\/(\w+)/.exec(q.url)?.[1]; if (m) { visits++; out(`${L} browser opened /login/${m} with ${/Edg/.test(q.headers["user-agent"]) ? "Edge" : q.headers["user-agent"]}`); if (!FS.existsSync(P.join(ctl, "manual"))) FS.writeFileSync(P.join(ctl, `go-${m}`), "ok"); } r.end("<h1>Signed in, you can close this tab</h1>"); });
  await new Promise((r) => web.listen(0, "127.0.0.1", r)); FS.writeFileSync(P.join(ctl, "url"), `http://127.0.0.1:${web.address().port}/login/`);
  const inst = (mode, displayName) => ({ driver: "acpRegistry", displayName, enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [P.join(import.meta.dirname, "e2eSign.mjs"), ctl, mode] } });
  const a = await K.launch(root, { providerInstances: { sbrowser: inst("browser", "Demo Browser"), stwo: inst("two", "Demo Two"), sterm: inst("term", "Demo Terminal") } }, codex ? { PATH: `${P.dirname(codex)};${process.env.PATH ?? process.env.Path}`, CODEX_HOME: P.join(root, "codex-home") } : {}); FS.mkdirSync(P.join(root, "codex-home"), { recursive: true });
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
    await K.part(page, "signout", async () => {
      await a.app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); });
      await open("sbrowser"); await press("Sign in"); await btn("Open browser").waitFor({ timeout: 30_000 }); await sleep(600); await say("started"); await pic("s1-started"); if (!(await dialogs() - 1)) out(`${L} sign-in runs inside the row`);
      await btn("Open browser").click(); await K.until(async () => /Signed in\./.test(await row()), 40_000, "signed in"); await sleep(500); if (await btn("Done").count()) await press("Done"); await sleep(600);
      const t = Date.now(); const seen = await K.until(() => btn("Sign out").count(), 70_000); out(`${L} Sign out ${seen ? "appeared" : "never appeared"} after ${((Date.now() - t) / 1000).toFixed(1)} s`); await say("checked"); await pic("s2-signed-in"); if (!seen) return;
      hold.tag = "provider.auth.logout"; await press("Sign out"); await sleep(1200); const c = page.locator('[role="alertdialog"]').filter({ visible: true }); if (await c.count()) { out(`${L} confirm ${JSON.stringify(flat(await c.last().innerText()))}`); await c.last().getByRole("button").last().click(); } await sleep(2500);
      await say("sign-out held"); const main = btn(/^(Change account|Sign in|Retry sign-in)$/); out(`${L} button aria-disabled ${await main.getAttribute("aria-disabled")}, disabled ${await main.isDisabled()}`); const n = await dialogs(); await main.click({ force: true, timeout: 4000 }).catch(() => {}); await sleep(900); out(`${L} pressing it opened ${(await dialogs()) - n} dialogs`); await pic("s3-sign-out-held");
      free(); await K.until(async () => !/Signed in\./.test(await row()), 30_000); await sleep(1500); await say("signed out"); await pic("s4-signed-out");
      if (n === (await dialogs())) { await press(/^(Sign in|Retry sign-in)$/); await btn("Open browser").waitFor({ timeout: 30_000 }); await say("sign in works again"); }
    });
  } finally { free(); await a.close(); web.closeAllConnections(); web.close(); }
}, 900_000);
