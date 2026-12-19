import assert from "node:assert/strict";
import { build } from "esbuild";
import path from "node:path";
import { pathToFileURL } from "node:url";

async function loadTsModule(relPath) {
  const outfile = `/tmp/lovetravel_tier_test_${path.basename(relPath, ".ts")}.mjs`;
  await build({
    entryPoints: [path.resolve(relPath)],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
  });
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
}

const ai = await loadTsModule("src/services/aiService.ts");

// 1. 有序檔位陣列定義
assert.deepEqual(ai.THINKING_TIERS, ["minimal", "low", "medium", "high", "xhigh"]);

// 2. helium + minimal -> minimal
{
  const res = ai.clampThinkingTierForModel("gemini-helium", "minimal");
  assert.equal(res.effectiveTier, "minimal");
  assert.equal(res.desiredTier, "minimal");
  assert.equal(res.adjusted, false);
  assert.equal(res.reason, "supported");
}

// 3. 3.8-flash + minimal -> low（自動升檔，不覆蓋 desiredTier）
{
  const res = ai.clampThinkingTierForModel("gemini-3.8-flash", "minimal");
  assert.equal(res.effectiveTier, "low");
  assert.equal(res.desiredTier, "minimal");
  assert.equal(res.adjusted, true);
  assert.equal(res.reason, "clamped");
  assert.match(res.message, /gemini-3\.8-flash.*minimal.*low/);
}

// 4. 3.8-flash + xhigh -> high（自動降檔，不覆蓋 desiredTier）
{
  const res = ai.clampThinkingTierForModel("gemini-3.8-flash", "xhigh");
  assert.equal(res.effectiveTier, "high");
  assert.equal(res.desiredTier, "xhigh");
  assert.equal(res.adjusted, true);
  assert.equal(res.reason, "clamped");
  assert.match(res.message, /gemini-3\.8-flash.*xhigh.*high/);
}

// 5. 自訂前綴／大小寫與前後空白正規化命中對照表
{
  const res = ai.clampThinkingTierForModel("  GEMINI-3.8-FLASH  ", "  MINIMAL  ");
  assert.equal(res.normalizedModel, "gemini-3.8-flash");
  assert.equal(res.matchedModelPrefix, "gemini-3.8-flash");
  assert.equal(res.effectiveTier, "low");
  assert.equal(res.desiredTier, "minimal");
  assert.equal(res.adjusted, true);

  const prefixRes = ai.clampThinkingTierForModel("  Gemini-4-Hydrogen-Preview ", "XHIGH");
  assert.equal(prefixRes.matchedModelPrefix, "gemini-4-hydrogen");
  assert.equal(prefixRes.effectiveTier, "high");
  assert.equal(prefixRes.adjusted, true);
}

// 6. 未知模型 fallback：保留原值不阻擋並提示伺服器驗證
{
  const res = ai.clampThinkingTierForModel("gemini-2.5-flash", "xhigh");
  assert.equal(res.matchedModelPrefix, null);
  assert.equal(res.effectiveTier, "xhigh");
  assert.equal(res.adjusted, false);
  assert.equal(res.reason, "unknown");
  assert.equal(res.message, "未收錄此模型檔位表，將以伺服器驗證為準");
}

// 7. 切回 gemini-helium 時可重新套用 desiredTier = minimal
{
  const onFlash = ai.clampThinkingTierForModel("gemini-3.8-flash", "minimal");
  assert.equal(onFlash.effectiveTier, "low");
  assert.equal(onFlash.desiredTier, "minimal");

  const backToHelium = ai.clampThinkingTierForModel("gemini-helium", onFlash.desiredTier);
  assert.equal(backToHelium.effectiveTier, "minimal");
  assert.equal(backToHelium.adjusted, false);
}

// 8. 請求組裝必須送 thinkingLevel，不得送 thinkingBudget / thinking_budget
{
  const cfg = ai.buildGeminiGenerationConfig("minimal", true, "gemini-3.8-flash");
  assert.deepEqual(cfg.thinkingConfig, { thinkingLevel: "low" });
  assert.equal("thinkingBudget" in cfg.thinkingConfig, false);
  assert.equal("thinking_budget" in cfg.thinkingConfig, false);

  const cfgHigh = ai.buildGeminiGenerationConfig("xhigh", true, "gemini-4-hydrogen");
  assert.deepEqual(cfgHigh.thinkingConfig, { thinkingLevel: "high" });
}

// 9. 舊 geminiThinkingMode 轉檔相容
{
  assert.equal(ai.mapLegacyThinkingModeToTier("fast"), "minimal");
  assert.equal(ai.mapLegacyThinkingModeToTier("balance"), "medium");
  assert.equal(ai.mapLegacyThinkingModeToTier("hard"), "high");
}

console.log("PASS: thinking_tier.test.mjs (9/9 assertions passed)");
