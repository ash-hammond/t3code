// @ts-nocheck -- throwaway e2e proof
import * as Crypto from "node:crypto"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL, flat = (s) => s.replace(/\s+/g, " ").trim();
it("a refused Antigravity sign-out in the Windows desktop app", async () => {
  D.os(); D.build(L); const root = K.tmp("agyout"), bin = P.join(root, "bin"); FS.mkdirSync(bin);
  // A stand-in agy that answers ACP but, like an old version, does not offer sign-out.
  FS.writeFileSync(P.join(bin, "agy.mjs"), `import rl from "node:readline"; import fs from "node:fs"; const a = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(P.join(root, "calls.txt"))}, a[0] + "\\n");
if (a[0] !== "acp") { if (a.includes("--version")) console.log("1.5.31"); else process.exit(a.includes("--help") ? 0 : 1); } else rl.createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); if (m.id === undefined || !m.method) return; fs.appendFileSync(${JSON.stringify(P.join(root, "calls.txt"))}, "  " + m.method + "\\n");
 const r = m.method === "initialize" ? { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: {}, sessionCapabilities: { list: {}, resume: {} } }, authMethods: [{ id: "oauth-personal", name: "Log in with Google" }], agentInfo: { name: "antigravity-acp", version: "1.5.31" } } : /^session\\/(new|load|resume)$/.test(m.method) ? { sessionId: "s1", models: { currentModelId: "gemini-4-neon", availableModels: [{ modelId: "gemini-4-neon", name: "Gemini 4 Neon" }] }, modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "yolo", name: "Yolo" }] } } : m.method === "session/prompt" ? { stopReason: "end_turn" } : {}; process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: r }) + "\\n"); });`);
  FS.writeFileSync(P.join(bin, "agy.cmd"), `@echo off\r\n"${process.execPath}" "${P.join(bin, "agy.mjs")}" %*\r\n`);
  const prof = P.join(root, "home", "userdata", "providers", "antigravity", Crypto.createHash("sha256").update("antigravity").digest("hex"), "antigravity-acp"); FS.mkdirSync(prof, { recursive: true }); FS.writeFileSync(P.join(prof, "antigravity-oauth-token"), "placeholder");
  const a = await D.launch(root, { providerInstances: { antigravity: { driver: "antigravity", displayName: "Antigravity", enabled: true, config: { enabled: true, binaryPath: P.join(bin, "agy.cmd"), authMethod: "oauth-personal" } } } }), { page } = a;
  const row = async () => { const t = await K.text(page); const i = t.lastIndexOf("\nAccount\n"); return flat(t.slice(i, i + 260)); }, open = async () => { await a.go(`#/settings/providers?environmentId=${a.environmentId}&instanceId=antigravity`); await sleep(2500); }, btn = page.getByRole("button", { name: "Sign out", exact: true }).filter({ visible: true });
  try {
    await a.onboarded(); await K.size(a, 1200, 820); await open(); out(`${L} at first: ${await row()}`);
    await K.part(page, "agy", async () => {
      if (!(await K.until(() => btn.count(), 15_000))) { const dir = K.repo(P.join(root, "shop")); K.must(a.home, ["project", "add", dir]); await K.start(a.home, dir, "Hello", "antigravity", "gemini-4-neon").catch((e) => out(`${L} thread ${flat(e.message).slice(0, 300)}`)); await sleep(8000); await open(); await K.until(() => btn.count(), 40_000); out(`${L} after a thread: ${await row()}`); }
      await btn.first().click({ timeout: 10_000 }); await sleep(1200); const c = page.locator('[role="alertdialog"]').filter({ visible: true }); if (await c.count()) await c.last().getByRole("button").last().click(); await K.until(async () => /sign-out/i.test((await row()).replace(/Sign out/g, "")), 60_000); await sleep(800); out(`${L} RESULT refused sign-out: ${await row()}`); await K.shot(page, "agy-refused"); await page.reload(); await sleep(4000); await open(); await sleep(3000); out(`${L} RESULT after a reload: ${await row()}`); await K.shot(page, "agy-reload");
    });
    out(`${L} agy calls ${flat(FS.existsSync(P.join(root, "calls.txt")) ? FS.readFileSync(P.join(root, "calls.txt"), "utf8") : "none").slice(-500)}`);
  } finally { await a.close(); }
}, 900_000);
