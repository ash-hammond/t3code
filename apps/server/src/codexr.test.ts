// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as Http from "node:http"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep, startServer } from "./e2eSrv.ts"; import * as M from "./e2eMore.ts"; import * as X from "./e2eProxy.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL, flat = (s) => s.replace(/\s+/g, " ").trim();
it("the sign-in steps in the Windows desktop app", async () => {
  D.os(); const codexP = K.codexExe().catch((e) => { out("codex " + e.message); return null; }); D.build(L); const codex = await codexP;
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
  let ws; const other = (tag, input) => ws.call(tag, input), flow = async (id) => { const s = await other("provider.auth.start", { instanceId: id, methodId: "web", callbackMode: "server" }); return s.flowId; };
  try {
    await a.onboarded(); await K.size(a, 1200, 820); ws = await W.connect(a.home, a.state().origin);
    const home2 = P.join(root, "second", "home"); FS.mkdirSync(P.join(home2, "userdata"), { recursive: true }); FS.writeFileSync(P.join(home2, "userdata", "settings.json"), JSON.stringify({ providerInstances: { codex: { driver: "codex", enabled: true, config: { enabled: true, binaryPath: codex } } } }));
    const s2 = await startServer(home2, { CODEX_HOME: P.join(root, "codex-home"), T3CODE_ENVIRONMENT_LABEL: "Second box" }), remote = (await (await fetch(`${s2.origin}/.well-known/t3/environment`)).json()).environmentId, token = /#token=([^\s\x1b]+)/.exec((await M.cliAsync(home2, ["pair"])).text)?.[1];
    try { await a.go("#/settings/connections"); await X.list(page); const lan = Object.values(process.getBuiltinModule("node:os").networkInterfaces()).flat().find((x) => x.family === "IPv4" && !x.internal && !x.address.startsWith("169.254")).address, px = await X.proxy(s2.origin, lan); await X.add(page, `${px.url}/pair#token=${token}`); await sleep(4000);
    await K.part(page, "codex code", async () => {
      await a.go(`#/settings/providers?environmentId=${remote}&instanceId=codex`); await K.until(async () => /\nAccount\n/.test(await K.text(page)), 40_000, "codex account row"); await sleep(1500); await press(/^(Sign in|Retry sign-in)$/); await sleep(1200); const cb = dlg().getByRole("combobox"); if (await cb.count()) { await cb.first().click(); await sleep(500); const opts = await page.getByRole("option").allInnerTexts(); out(`${L} codex methods ${JSON.stringify(opts)}`); await page.getByRole("option", { name: "ChatGPT account" }).first().click(); await sleep(400); await dlg().getByRole("button", { name: "Sign in", exact: true }).click(); }
      const copy = dlg().getByRole("button", { name: "Copy code" }); await K.until(async () => (await copy.count()) || /[A-Z0-9]{4}-[A-Z0-9]{4,5}/.test(await dlg().innerText()), 40_000, "device code"); const text = await dlg().innerText(), code = /[A-Z0-9]{4}-[A-Z0-9]{4,5}/.exec(text)?.[0]; out(`${L} codex step ${JSON.stringify(flat(text).replace(code, "<code>"))}`);
      const hide = () => page.evaluate((c) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode()); ) if (n.nodeValue.includes(c)) n.nodeValue = n.nodeValue.replace(c, "XXXX-XXXXX"); }, code);
      if (await copy.count()) { await copy.click(); await sleep(700); out(`${L} Copy code gives exactly the shown code ${(await clip()) === code}`); await page.keyboard.press("Escape"); await sleep(600); await press("Continue sign-in"); await sleep(900); out(`${L} same code after Escape and Continue ${(await dlg().innerText()).includes(code)}`); } await hide(); await pic("7-codex");
      await dlg().getByRole("button", { name: "Cancel sign-in" }).click(); await sleep(2500); await page.keyboard.press("Escape"); await sleep(500); out(`${L} codex after cancel: row ${JSON.stringify((await row()).replace(code, "<code>").slice(0, 170))}`);
    });
    } finally { await s2.stop(); }
  } finally { free(); ws?.close(); await a.close(); web.closeAllConnections(); web.close(); }
}, 900_000);
