// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as Http from "node:http"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL, flat = (s) => s.replace(/\s+/g, " ").trim();
it("a Grok Build sign-out Windows refuses", async () => {
  D.os(); D.build(L); const root = K.tmp("grokout"), ud = P.join(root, "home", "userdata"), old = P.join(ud, "provider-auth", "groksim"); FS.mkdirSync(old, { recursive: true });
  // Stand-in for the account API: one user, one model.
  const api = Http.createServer((q, r) => { const b = q.url === "/v1/me" ? { apiKeyName: "T3 Code", createdAt: "2026-12-01T00:00:00Z", userEmail: "demo@example.com" } : q.url === "/v1/models" ? { items: [{ id: "demo-model", displayName: "Demo model" }] } : null; r.writeHead(b ? 200 : 404, { "content-type": "application/json" }); r.end(JSON.stringify(b ?? {})); });
  await new Promise((r) => api.listen(0, "127.0.0.1", r)); const url = `http://127.0.0.1:${api.address().port}`;
  FS.writeFileSync(P.join(old, "cursor.json"), JSON.stringify({ version: 1, backendUrl: url, apiKey: "stand-in-key", createdAtMs: Date.now(), email: "demo@example.com" }));
  const a = await D.launch(root, { providerInstances: { groksim: { driver: "cursor", displayName: "Grok Build", enabled: true, config: {} } } }, { CURSOR_BACKEND_URL: url }), { page } = a; let lock;
  const row = async () => { const t = await K.text(page); const i = t.lastIndexOf("\nAccount\n"); return flat(t.slice(i, i + 260)); }, open = async () => { await a.go(`#/settings/providers?environmentId=${a.environmentId}&instanceId=groksim`); await sleep(2500); }, btn = page.getByRole("button", { name: "Sign out", exact: true }).filter({ visible: true });
  const signOut = async () => { await btn.first().click({ timeout: 10_000 }); await sleep(1200); const c = page.locator('[role="alertdialog"]').filter({ visible: true }); if (await c.count()) await c.last().getByRole("button").last().click(); };
  try {
    await a.onboarded(); await K.size(a, 1200, 820); await open();
    await K.part(page, "grok", async () => {
      await K.until(() => btn.count(), 60_000, "Sign out"); out(`${L} at first: ${await row()}`);
      const dir = P.join(ud, "secrets"), files = FS.readdirSync(dir).filter((x) => /^provider-auth-.*\.bin$/.test(x)); out(`${L} saved sign-ins ${files.length}`); const f = P.join(dir, files[0]);
      // Another program holds the file without sharing delete, as a virus scanner or backup does.
      lock = CP.spawn("powershell", ["-NoProfile", "-Command", `$h=[IO.File]::Open('${f}','Open','Read',[IO.FileShare]::Read); 'held'; Start-Sleep 600`], { stdio: ["ignore", "pipe", "pipe"] }); let t = ""; lock.stdout.on("data", (d) => (t += d)); lock.stderr.on("data", (d) => (t += d)); await K.until(() => /held/.test(t), 30_000, `lock ${t}`);
      await signOut(); await K.until(async () => /clear the|sign-out failed/i.test(await row()), 60_000); await sleep(800); out(`${L} RESULT refused sign-out: ${await row()}; file still there ${FS.existsSync(f)}`); await K.shot(page, "grok-refused");
      await page.reload(); await sleep(4000); await open(); await sleep(3000); out(`${L} RESULT after a reload: ${await row()}`); await K.shot(page, "grok-reload");
      CP.spawnSync("taskkill", ["/pid", String(lock.pid), "/T", "/F"]); lock = null; await sleep(1000); await signOut(); await K.until(() => !FS.existsSync(f), 30_000, "sign-in removed"); await sleep(3000); out(`${L} RESULT unlocked sign-out: ${await row()}; file still there ${FS.existsSync(f)}`); await K.shot(page, "grok-out");
    });
  } finally { if (lock) CP.spawnSync("taskkill", ["/pid", String(lock.pid), "/T", "/F"]); await a.close(); api.closeAllConnections(); api.close(); }
}, 900_000);
