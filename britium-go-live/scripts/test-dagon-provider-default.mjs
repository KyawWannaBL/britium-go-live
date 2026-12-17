import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } });
try {
  const { resolveDataEntryServiceProvider: resolve } = await server.ssrLoadModule("/src/lib/dataEntryServiceProviderRouting.ts");
  const cases = [
    ["ဒဂုံဆိပ်ကမ်း", "ဒဂုံဆိပ်ကမ်းမြို့သစ်", "Dagon Seikkan Township", "ဒဂုံဆိပ်ကမ်းမြို့နယ်"],
    ["အရှေ့ဒဂုံ", "ဒဂုံမြို့သစ်အရှေ့ပိုင်းမြို့နယ်", "East Dagon Township", "ဒဂုံမြို့သစ်အရှေ့ပိုင်း"],
    ["မြောက်ဒဂုံ", "ဒဂုံမြို့သစ် မြောက်ပိုင်းမြို့နယ်", "North Dagon Township", "ဒဂုံမြို့သစ်မြောက်ပိုင်း"],
    ["တောင်ဒဂုံ", "ဒဂုံမြို့သစ်တောင်ပိုင်းမြို့နယ်", "South Dagon Township", "ဒဂုံမြို့သစ်တောင်ပိုင်း"],
  ];
  const tariffs = cases.flatMap(([key, full]) => [
    { destination_key: key, destination_name: key, provider_code: "BRITIUM", standard_rate_mmk: 4000 },
    { destination_key: key + "-royal", destination_name: full, provider_code: "ROYAL EXPRESS", standard_rate_mmk: 4000 },
  ]);
  for (const [key, full, english, alias] of cases) {
    for (const spelling of [key, full, english, alias]) {
      const base = resolve(spelling, "Sample recipient address", tariffs, { itemPrice: 10000 });
      assert.deepEqual([base.township, base.providerCode, base.routeRegion, base.deliveryMode, base.mapRequired], [key, "BRITIUM", "YANGON", "DOORSTEP_MAP", true], spelling);
      assert.equal(base.option?.provider_code, "BRITIUM", spelling);
      const direct = resolve(spelling, "Sample recipient address", [], {});
      assert.equal(direct.providerCode, "BRITIUM", spelling + " before tariff load");
      const exception = resolve(spelling, "Sample remote recipient address", tariffs, { requestedProvider: "ROYAL EXPRESS", itemPrice: 10000 });
      assert.deepEqual([exception.providerCode, exception.routeRegion, exception.deliveryMode, exception.mapRequired, exception.option?.destination_key], ["ROYAL EXPRESS", "YANGON", "ROYAL_EXPRESS", false, key + "-royal"], spelling);
      const forceDirect = resolve(spelling, "Sample recipient address", tariffs, { requestedProvider: "BRITIUM" });
      assert.equal(forceDirect.providerCode, "BRITIUM", spelling);
    }
    assert.equal(resolve(key + " (Royal)", "Sample remote address", tariffs).providerCode, "ROYAL EXPRESS", key);
  }
  assert.equal(resolve("ဒဂုံ", "", tariffs, { requestedProvider: "ROYAL EXPRESS" }).providerCode, "BRITIUM");
  console.log("Dagon default Britium and explicit Royal exception routing verified (four townships in Myanmar and English).");
} finally { await server.close(); }
