const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function loadTypeScript(path, resolve = require) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  Function('require', 'exports', outputText)(resolve, exports);
  return exports;
}

const { calculateParcelVolume, resolveMerchantQuoteTownship } = loadTypeScript(
  'src/pages/merchantRateCalculator.ts',
  name => name === '@/lib/postalCodeData' ? loadTypeScript('src/lib/postalCodeData.ts') : require(name),
);

async function verify() {
  assert.equal(await resolveMerchantQuoteTownship('Shwe Pyi Thar'), 'ရွှေပြည်သာ');
  assert.equal(await resolveMerchantQuoteTownship(' SHWEPYITHAR Township '), 'ရွှေပြည်သာ');
  assert.equal(await resolveMerchantQuoteTownship('Insein'), 'အင်းစိန်');
  assert.equal(await resolveMerchantQuoteTownship('ရွှေပြည်သာ'), 'ရွှေပြည်သာ');
  assert.equal(await resolveMerchantQuoteTownship('Pyinmana'), 'Pyinmana');
  assert.equal(await resolveMerchantQuoteTownship('Unknown destination'), 'Unknown destination');
  assert.deepEqual(calculateParcelVolume(50, 40, 30, 3), { perParcel: 0.06, total: 0.18 });
  assert.deepEqual(calculateParcelVolume(100, 100, 100, 1), { perParcel: 1, total: 1 });
  assert.equal(calculateParcelVolume(0, 10, 10, 1), null);
  assert.equal(calculateParcelVolume(10, 10, 10, 1.5), null);
  assert.equal(calculateParcelVolume(Infinity, 10, 10, 1), null);
  console.log('PASS merchant township matching and CBM arithmetic');
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
