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
    await K.part(page, "browser", async () => {
      FS.writeFileSync(P.join(ctl, "manual"), ""); await open("sbrowser"); await say("signed out"); await press("Sign in"); await btn("Open browser").waitFor({ timeout: 30_000 }); await sleep(600); await say("started"); await pic("1-started");
      if (!(await dialogs())) { out(`${L} no dialog in this version`); await press(/^Cancel/); return; }
      await page.keyboard.press("Escape"); await sleep(800); await say("after Escape"); await pic("2-row");
      await press("Continue sign-in"); await sleep(800); await say("continued"); await dlg().getByRole("button", { name: "Open browser" }).click(); await K.until(() => visits > 0, 30_000); await sleep(1500); out(`${L} visits ${visits}, agent log ${JSON.stringify(FS.readFileSync(P.join(ctl, "log-browser"), "utf8"))}`);
      FS.writeFileSync(P.join(ctl, "go-browser"), "no"); await K.until(async () => /refused/.test(await K.text(page)), 20_000); await sleep(500); await say("refused"); await pic("3-refused");
      FS.rmSync(P.join(ctl, "manual")); await dlg().getByRole("button", { name: "Retry sign-in" }).click(); await btn("Open browser", dlg()).waitFor({ timeout: 30_000 }); await say("retry"); const v = visits; await dlg().getByRole("button", { name: "Open browser" }).click(); if (!(await K.until(() => visits > v, 20_000))) { out(`${L} browser did not open again, approved by hand`); FS.writeFileSync(P.join(ctl, "go-browser"), "ok"); }
      await btn("Done").waitFor({ timeout: 40_000 }); await say("signed in"); await pic("4-signed-in"); await press("Done"); await sleep(900); await say("after Done"); await pic("5-row-signed-in");
    });
    await K.part(page, "cancel", async () => {
      await open("sbrowser"); FS.writeFileSync(P.join(ctl, "manual"), ""); if (!(await btn("Change account").count())) out(`${L} no Change account, row ${await row()}`);
      await press(/^(Change account|Sign in|Retry sign-in)$/); await btn("Open browser").waitFor({ timeout: 30_000 }); if (!(await dialogs())) return; await page.keyboard.press("Escape"); await sleep(600);
      hold.tag = "provider.auth.cancel"; await btn("Cancel sign-in").click(); await sleep(2500); await say("cancel held"); const main = page.getByRole("button", { name: /^(Change account|Sign in|Retry sign-in|Continue sign-in)$/ }).filter({ visible: true }).first(); out(`${L} button aria-disabled ${await main.getAttribute("aria-disabled")}`); await main.click({ force: true, timeout: 5000 }).catch((e) => out(`${L} click ${flat(e.message).slice(0, 120)}`)); await sleep(1000); await say("pressed while the cancel runs"); await pic("6-cancel-held");
      free(); await sleep(1500); await page.keyboard.press("Escape"); await sleep(600); await say("cancel finished");
    });
    await K.part(page, "signout", async () => { await open("sbrowser"); page.once("dialog", (d) => d.accept()); await press("Sign out"); await sleep(1200); const c = page.locator('[role="alertdialog"]').filter({ visible: true }); if (await c.count()) await c.getByRole("button").last().click(); await K.until(async () => !/Signed in\./.test(await row()), 25_000); await sleep(1500); await say("signed out again"); });
    await K.part(page, "two", async () => { await open("stwo"); await press("Sign in"); await sleep(1200); await say("two methods"); await pic("7-methods"); if (await dialogs()) { await dlg().getByRole("combobox").click(); await sleep(500); await page.getByRole("option", { name: "Work account" }).click(); await sleep(400); await dlg().getByRole("button", { name: "Sign in", exact: true }).click(); await btn("Open browser", dlg()).waitFor({ timeout: 30_000 }); await say("second method"); out(`${L} agent log ${JSON.stringify(FS.readFileSync(P.join(ctl, "log-two"), "utf8"))}`); await dlg().getByRole("button", { name: "Cancel sign-in" }).click(); await sleep(1500); await say("cancelled from the dialog"); } });
    await K.part(page, "terminal", async () => {
      await open("sterm"); await press("Sign in"); await sleep(5000); await say("terminal"); if (!(await dialogs())) { await pic("8-terminal"); return; }
      const term = dlg().locator("canvas, textarea").first(); await term.click({ force: true }); await page.keyboard.type("999", { delay: 60 }); await page.keyboard.press("Enter"); await sleep(1500); await pic("8-terminal"); await dlg().getByRole("button", { name: "Close", exact: true }).last().click(); await sleep(900); await say("terminal closed"); await press("Continue sign-in"); await sleep(1500); await say("terminal continued"); await pic("9-terminal-continued");
      await dlg().locator("canvas, textarea").first().click({ force: true }); await page.keyboard.type("1234", { delay: 60 }); await page.keyboard.press("Enter"); await btn("Done").waitFor({ timeout: 40_000 }); await say("terminal signed in"); await press("Done"); await sleep(800); await say("terminal after Done");
    });
    if (codex) await K.part(page, "nested", async () => {
      await btn("Add provider").click(); await sleep(1000); out(`${L} wizard ${JSON.stringify(flat(await dlg().innerText()).slice(0, 300))}`); await dlg().getByRole("radio", { name: /Codex/ }).or(dlg().getByRole("button", { name: /^Codex/ })).first().click(); await sleep(500);
      await btn("Next", dlg()).click().catch(() => {}); await sleep(800); await btn("Sign in to Codex", dlg()).click(); await sleep(5000); await say("wizard sign-in step"); await btn(/^(Sign in|Retry sign-in)$/, dlg()).click(); await sleep(2500); await say("nested"); await pic("10-nested");
      await page.keyboard.press("Escape"); await sleep(900); await say("nested after Escape"); await pic("11-nested-closed");
    });
  } finally { free(); await a.close(); web.closeAllConnections(); web.close(); }
}, 900_000);
