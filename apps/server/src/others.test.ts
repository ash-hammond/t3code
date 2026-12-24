// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as Http from "node:http"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL, flat = (s) => s.replace(/\s+/g, " ").trim();
it("the sign-in steps in the Windows desktop app", async () => {
  D.os(); D.build(L); const codex = null;
  const root = K.tmp("signin"), ctl = P.join(root, "ctl"); FS.mkdirSync(ctl); let visits = 0;
  // The page the real default browser opens. Loading it is what approves the sign-in.
  const web = Http.createServer((q, r) => { const m = /^\/login\/(\w+)/.exec(q.url)?.[1]; if (m) { visits++; out(`${L} browser opened /login/${m} with ${/Edg/.test(q.headers["user-agent"]) ? "Edge" : q.headers["user-agent"]}`); if (!FS.existsSync(P.join(ctl, "manual"))) FS.writeFileSync(P.join(ctl, `go-${m}`), "ok"); } r.end("<h1>Signed in, you can close this tab</h1>"); });
  await new Promise((r) => web.listen(0, "127.0.0.1", r)); FS.writeFileSync(P.join(ctl, "url"), `http://127.0.0.1:${web.address().port}/login/`);
  const inst = (mode, displayName) => ({ driver: "acpRegistry", displayName, enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [P.join(import.meta.dirname, "e2eSign.mjs"), ctl, mode] } });
  const a = await K.launch(root, { providerInstances: { sbrowser: inst("browser", "Demo Browser"), stwo: inst("two", "Demo Two"), ...(codex ? { codex: { driver: "codex", enabled: true, config: { enabled: true, binaryPath: codex } } } : {}), sterm: inst("term", "Demo Terminal") } }, codex ? { PATH: `${P.dirname(codex)};${process.env.PATH ?? process.env.Path}`, CODEX_HOME: P.join(root, "codex-home") } : {}); FS.mkdirSync(P.join(root, "codex-home"), { recursive: true });
  const { page } = a; const pic = (n) => K.shot(page, n);
  // Holds only the reply to the named request, like a slow connection would.
  const hold = { tag: null, ids: new Set(), queue: [], release: null };
  await page.routeWebSocket(/.*/, (ws) => { const s = ws.connectToServer(); hold.seen = true;
    ws.onMessage((m) => { if (hold.wrong) { try { const x = JSON.parse(String(m)); if (x.tag === hold.wrong) { x.payload.flowId = "00000000-0000-4000-8000-000000000000"; hold.wrong = null; s.send(JSON.stringify(x)); return; } } catch {} } try { for (const x of [JSON.parse(String(m))].flat()) if (hold.tag && x.tag === hold.tag) { hold.ids.add(String(x.id)); out(`${L} request ${x.tag} held`); } } catch {} s.send(m); });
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
  const clip = () => a.app.evaluate(({ clipboard }) => clipboard.readText()), confirmOut = async () => { await press("Sign out"); await sleep(1200); const c = page.locator('[role="alertdialog"]').filter({ visible: true }); if (await c.count()) await c.last().getByRole("button").last().click(); };
  let ws; const other = (tag, input) => ws.call(tag, input), flow = async (id) => { const s = await other("provider.auth.start", { instanceId: id, methodId: "web", callbackMode: "server" }); let it; ws.call("provider.auth.subscribe", { instanceId: id }, (vs) => { for (const v of vs) { const x = v.state ?? v; if (x.flowId === s.flowId && x.interaction) it = x.interaction; } }).catch(() => {}); await K.until(() => it, 20_000, "the other client's browser step"); await other("provider.auth.respond", { instanceId: id, flowId: s.flowId, interactionId: it.id, response: { type: "browser", action: "accept" } }); return s.flowId; };
  try {
    await a.onboarded(); await K.size(a, 1200, 820); ws = await W.connect(a.home, a.state().origin);
    await K.part(page, "other client", async () => {
      await open("stwo"); await press(/^(Sign in|Retry sign-in)$/); await sleep(1000);
      FS.writeFileSync(P.join(ctl, "manual"), ""); for (const how of ["cancelled", "denied", "approved"]) { const id = await flow("stwo"); await sleep(1500); await say(`another client signs in`); if (how === "cancelled") await other("provider.auth.cancel", { instanceId: "stwo", flowId: id }); else { FS.writeFileSync(P.join(ctl, "go-two"), how === "denied" ? "no" : "ok"); }
        await sleep(3500); if (how === "approved") await K.until(async () => /Signed in/.test(await dlg().innerText()), 10_000); await say(`the other client was ${how}`); await pic(`4-other-${how}`); }
      if ((await dialogs()) > 1) await page.keyboard.press("Escape"); await sleep(600);
    });
    await K.part(page, "refused sign-out", async () => {
      if (!(await btn("Sign out").count())) await open("stwo"); await K.until(() => btn("Sign out").count(), 70_000, "Sign out"); FS.writeFileSync(P.join(ctl, "refuse-two"), ""); await confirmOut(); await sleep(4000); await say("sign-out refused"); await pic("5-signout-refused");
      const id = await flow("stwo"); await sleep(2500); FS.writeFileSync(P.join(ctl, "go-two"), "ok"); await sleep(4000); await say("later sign-in by another client approved"); await pic("6-after-later"); FS.rmSync(P.join(ctl, "refuse-two")); await K.until(() => btn("Sign out").count(), 70_000); await confirmOut(); await K.until(async () => !/Signed in\./.test(await row()), 25_000); await sleep(1000); await say("signed out for real");
    });
  } finally { free(); ws?.close(); await a.close(); web.closeAllConnections(); web.close(); }
}, 900_000);
