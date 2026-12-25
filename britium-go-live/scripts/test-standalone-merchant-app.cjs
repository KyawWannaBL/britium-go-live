const assert = require("node:assert/strict");
const fs = require("node:fs");
const React = require("react");
const { act, create } = require("react-test-renderer");
const ts = require("typescript");

let auth;
const operations = [];
const modules = {
  "@/contexts/AuthContext": { useAuth: () => auth, getErrorMessage: error => error.message },
  "@/contexts/LanguageContext": { useLanguage: () => ({ lang: "en", setLang() {}, t: english => english }) },
  "@/integrations/supabase/client": { supabase: {
    auth: { updateUser: async ({ password }) => { operations.push(["change", password.length]); return {}; } },
    rpc: async name => { operations.push(name); return {}; },
  } },
  "./MerchantPortalPage": { default: () => React.createElement("p", null, "Merchant workspace opened") },
};
const source = fs.readFileSync("src/pages/MerchantApp.tsx", "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
}});
const exportsObject = {};
Function("require", "exports", outputText)(name => modules[name] ?? require(name), exportsObject);
const App = exportsObject.default;
global.FormData = class {
  constructor(fields) { this.fields = fields; }
  get(name) { return this.fields[name]; }
};
const readText = node => typeof node === "string" ? node : (node?.children ?? []).map(readText).join(" ");

async function verify() {
  const signIn = async (email, password) => operations.push(["sign-in", email, password.length]);
  const signOut = async () => operations.push("sign-out");
  const refreshProfile = async () => operations.push("refresh-profile");
  auth = { loading: false, session: null, profile: null, signIn, signOut, refreshProfile };
  let app;
  await act(async () => { app = create(React.createElement(App)); });
  const submit = fields => act(async () => app.root.findByType("form").props.onSubmit({ preventDefault() {}, currentTarget: fields }));
  const update = patch => act(async () => { auth = { ...auth, ...patch }; app.update(React.createElement(App)); });

  await submit({ email: " merchant@example.test ", password: "temporary" });
  assert.deepEqual(operations.pop(), ["sign-in", "merchant@example.test", 9]);
  await update({ session: {}, profile: { role: "superadmin", authorized: true } });
  assert.match(readText(app.toJSON()), /linked merchant account/);
  assert.equal(app.root.findAllByType("form").length, 0);
  await act(async () => app.root.findAllByType("button").find(node => readText(node) === "Switch account").props.onClick());
  assert.equal(operations.pop(), "sign-out");

  await update({ profile: { role: "merchant", authorized: true, must_change_password: true } });
  await submit({ password: "long-password", confirmPassword: "bad" });
  assert.match(readText(app.toJSON()), /enter the same password twice/);
  assert.deepEqual(operations, []);
  await submit({ password: "long-password", confirmPassword: "long-password" });
  assert.deepEqual(operations, [["change", 13], "be_complete_password_change", "refresh-profile"]);
  await update({ profile: { role: "merchant", authorized: true, must_change_password: false } });
  assert.match(readText(app.toJSON()), /Merchant workspace opened/);
  await act(async () => app.unmount());
  console.log("PASS standalone merchant sign-in, staff-account boundary and first-login password change");
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
