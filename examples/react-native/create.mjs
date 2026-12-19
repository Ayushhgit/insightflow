// Creates a runnable Corner Shop project from the current React Native or Expo template, with the SDK of this repository.
// Usage: node examples/react-native/create.mjs bare|expo <folder> --key if_… --host https://… [--version 0.88.1] [--platform ios]
// Native folders and version numbers change with every React Native release, so the repository keeps only the app's code.
import { execSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [kind, folder] = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
if (!["bare", "expo"].includes(kind) || !folder) throw new Error("usage: create.mjs bare|expo <folder> --key if_… --host https://…");
const here = path.dirname(fileURLToPath(import.meta.url));
const sdk = path.resolve(here, "../../sdks/react-native");
const target = path.resolve(folder);
const run = (cmd, cwd = target) => execSync(cmd, { cwd, stdio: "inherit", env: { ...process.env, CI: "1" } });
const edit = (file, ...changes) => {
  let s = readFileSync(path.join(target, file), "utf8");
  for (const [from, to] of changes) {
    if (!from.test(s)) throw new Error(`${file}: nothing matches ${from}`);
    s = s.replace(from, to);
  }
  writeFileSync(path.join(target, file), s);
};
if (existsSync(target)) throw new Error(`${target} exists already`);
const platform = arg("platform", "android");

/** A test server on this Mac speaks plain http, which iOS allows only when the app says so. */
function allowLocalNetworking(file) {
  let s = readFileSync(file, "utf8");
  if (/<key>NSAllowsLocalNetworking<\/key>\s*<true\/>/.test(s)) return;
  const key = "<key>NSAllowsLocalNetworking</key>\n\t\t<true/>";
  if (/<key>NSAllowsLocalNetworking<\/key>/.test(s)) s = s.replace(/(<key>NSAllowsLocalNetworking<\/key>\s*)<false\/>/, "$1<true/>");
  else if (/<key>NSAppTransportSecurity<\/key>\s*<dict>/.test(s)) s = s.replace(/(<key>NSAppTransportSecurity<\/key>\s*<dict>)/, `$1\n\t\t${key}`);
  else s = s.replace(/<\/dict>\s*<\/plist>\s*$/, `\t<key>NSAppTransportSecurity</key>\n\t<dict>\n\t\t${key}\n\t</dict>\n</dict>\n</plist>\n`);
  writeFileSync(file, s);
}

const tarball = path.join(sdk, execSync("npm pack --silent", { cwd: sdk }).toString().trim().split("\n").pop());
const insightflow = JSON.stringify({ projectId: arg("key", process.env.IF_KEY), host: arg("host", process.env.IF_HOST) });

/** Native libraries follow React Native closely: the last ones made for these older versions. */
const OLDER = {
  "0.73": {
    cli: "12.3.7",
    libraries: "@react-navigation/native@6 @react-navigation/native-stack@6 react-native-screens@3.29.0 react-native-safe-area-context@4.8.2 react-native-svg@14.1.0 @react-native-async-storage/async-storage@1.21.0",
  },
  "0.81": {
    libraries: "@react-navigation/native@7 @react-navigation/native-stack@7 react-native-screens@~4.16.0 react-native-safe-area-context@~5.6.0 react-native-svg@15.12.1 @react-native-async-storage/async-storage@2",
  },
};
const LATEST = { libraries: "@react-navigation/native@7 @react-navigation/native-stack@7 react-native-screens react-native-safe-area-context react-native-svg @react-native-async-storage/async-storage@2" };

if (kind === "bare") {
  const version = arg("version", "latest");
  const { cli = "latest", libraries } = OLDER[version.split(".").slice(0, 2).join(".")] ?? LATEST;
  run(`npx --yes @react-native-community/cli@${cli} init CornerShop --directory "${target}" --version ${version} --package-name dev.insightflow.cornershop --pm npm --skip-git-init --install-pods false`, process.cwd());
  rmSync(path.join(target, "__tests__"), { recursive: true, force: true });
  cpSync(path.join(here, "bare/App.tsx"), path.join(target, "App.tsx"));
  run(`npm install --legacy-peer-deps --no-audit --no-fund "${tarball}" ${libraries}`);
  edit("android/app/build.gradle", [/versionCode \d+/, "versionCode 45"], [/versionName "[^"]*"/, 'versionName "1.2.3"']);
  // The test server speaks plain http. Newer templates have the attribute already.
  const manifest = readFileSync(path.join(target, "android/app/src/main/AndroidManifest.xml"), "utf8");
  edit(
    "android/app/src/main/AndroidManifest.xml",
    /usesCleartextTraffic/.test(manifest) ? [/android:usesCleartextTraffic="[^"]*"/, 'android:usesCleartextTraffic="true"'] : [/<application/, '<application android:usesCleartextTraffic="true"'],
  );
  if (arg("old-architecture", null)) edit("android/gradle.properties", [/newArchEnabled=true/, "newArchEnabled=false"]);
  if (platform === "ios") {
    allowLocalNetworking(path.join(target, "ios/CornerShop/Info.plist"));
    run("pod install", path.join(target, "ios"));
  }
} else {
  run(`npx --yes create-expo-app@latest "${target}" --template blank-typescript --no-install`, process.cwd());
  for (const f of ["App.tsx", "index.ts"]) rmSync(path.join(target, f), { force: true });
  cpSync(path.join(here, "expo"), target, { recursive: true });
  const p = JSON.parse(readFileSync(path.join(target, "package.json"), "utf8"));
  writeFileSync(path.join(target, "package.json"), JSON.stringify({ ...p, main: "expo-router/entry" }, null, 2));
  run("npm install --no-audit --no-fund");
  run("npx expo install expo-router expo-linking expo-constants expo-device expo-application expo-battery expo-network expo-localization expo-status-bar expo-build-properties react-native-screens react-native-safe-area-context react-native-svg react-dom react-native-web @expo/metro-runtime @react-native-async-storage/async-storage");
  run(`npm install --legacy-peer-deps --no-audit --no-fund "${tarball}"`);
}
cpSync(path.join(here, "shop.tsx"), path.join(target, "shop.tsx"));
writeFileSync(path.join(target, "insightflow.json"), insightflow);
rmSync(tarball, { force: true });
console.log(`\nCorner Shop is ready in ${target}`);
