const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');
let locale = 'en', auth = { loading: false, session: null, profile: null };
let response = { data: { url: 'https://example.test/auth/authorize' }, error: null };
const calls = [], redirects = [];
const mockedWindow = { location: { origin: 'https://merchant.example.test', search: '', assign: url => redirects.push(url) } };
const mocks = {
  '@/contexts/AuthContext': { useAuth: () => auth, getErrorMessage: e => e.message },
  '@/contexts/LanguageContext': { useLanguage: () => ({ lang: locale, t: (en, my) => locale === 'en' ? en : my, setLang: v => { locale = v; } }) },
  '@/integrations/supabase/client': {
    merchantGoogleAvailable: () => { throw new Error('Google settings probe must not gate merchant login'); },
    supabase: { auth: { signInWithOAuth: async options => { calls.push(options); return response; } } }
  },
  '../styles/merchantSignIn.css': {},
};
const compiled = ts.transpileModule(fs.readFileSync('src/pages/MerchantApp.tsx','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
}).outputText;
const output = {};
Function('require','exports','window',compiled)(name => mocks[name] ?? require(name), output, mockedWindow);
const app = () => React.createElement(output.default);
const nodeText = node => typeof node === 'string' ? node : (node?.children || []).map(nodeText).join('');
const button = (tree, label) => tree.root.findAllByType('button').find(node => nodeText(node) === label);
(async () => {
  let tree;
  await act(async () => { tree = create(app()); });
  assert.ok(button(tree, 'Sign in with Google'), 'Google login must be visible without a provider-settings response');
  assert.ok(button(tree, 'Sign in'), 'Email/password fallback must be preserved');
  assert.equal(calls.length, 0, 'No OAuth initiation before explicit click');
  await act(async () => button(tree, 'Sign in with Google').props.onClick());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider,'google');
  assert.equal(calls[0].options.redirectTo,'https://merchant.example.test/merchant');
  assert.equal(calls[0].options.skipBrowserRedirect,true);
  assert.equal(calls[0].options.queryParams.prompt,'select_account');
  assert.deepEqual(redirects,['https://example.test/auth/authorize']);
  response = { data: null, error: new Error('OAuth temporarily unavailable') };
  await act(async () => button(tree, 'Sign in with Google').props.onClick());
  assert.ok(nodeText(tree.toJSON()).includes('OAuth temporarily unavailable'));
  assert.equal(button(tree,'Sign in with Google').props.disabled,false,'Retry remains available');
  assert.equal(redirects.length,1,'A failed request must not redirect');
  response = { data: { url: null }, error: null };
  await act(async () => button(tree, 'Sign in with Google').props.onClick());
  assert.ok(nodeText(tree.toJSON()).includes('Google sign-in could not be started'));
  assert.equal(redirects.length,1,'Missing URL must not navigate');
  locale = 'my';
  await act(async () => tree.update(app()));
  assert.ok(button(tree,'Google ဖြင့် ဝင်ရောက်ရန်'),'Burmese Google sign-in remains visible');
  locale = 'en';
  auth = { loading: false, session: { user: { id: 'test' } }, profile: { authorized: false, role: 'merchant' } };
  await act(async () => tree.update(app()));
  assert.equal(button(tree,'Sign in with Google'),undefined);
  assert.ok(button(tree,'Log out'),'Unauthorized merchant stays blocked');
  auth = { loading: false, session: { user: { id: 'test' } }, profile: { authorized: true, role: 'merchant', must_change_password: true } };
  await act(async () => tree.update(app()));
  assert.equal(button(tree,'Sign in with Google'),undefined);
  assert.ok(button(tree,'Change password'),'Mandatory password-change flow is preserved');
  assert.ok(button(tree,'Log out'),'Mandatory password change must offer logout');
  let signOutCalls = 0;
  auth = { loading: true, session: { user: { id: 'test' } }, profile: null, signOut: async () => { signOutCalls++; } };
  await act(async () => tree.update(app()));
  assert.ok(button(tree,'Log out'),'A signed-in user must be able to log out while access is checked');
  await act(async () => button(tree,'Log out').props.onClick());
  assert.equal(signOutCalls,1,'Loading-state logout invokes actual auth-context method');
  auth = { loading: true, session: null, profile: null };
  await act(async () => tree.update(app()));
  assert.equal(button(tree,'Log out'),undefined,'No logout when there is no session');
  await act(async () => tree.unmount());
  console.log('PASS merchant Google login visibility, redirect, retry, bilingual labels and role/password safeguards');
})().catch(e => { console.error(e); process.exitCode = 1; });
