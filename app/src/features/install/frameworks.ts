/**
 * How to add InsightFlow to an app, one entry per way of building apps. The install screen shows the steps, and the prompt
 * for coding agents is written from the same ones, so the two can't drift apart.
 */
const REPO = "https://github.com/Ayushhgit/insightflow";

export interface InstallInput {
  /** Public project key, "if_…". */
  publicKey: string;
  /** Address of this InsightFlow server. */
  origin: string;
  /** Bundle id or package name; may be empty. */
  appId: string;
}

export interface InstallStep {
  title: string;
  text?: string;
  code?: { label: string; code: string }[];
}

export interface Framework {
  id: "react-native" | "flutter" | "android" | "ios" | "web" | "other";
  label: string;
  /** Longer name, for the prompt and for screen readers. */
  name: string;
  /** How to recognize it in a codebase. */
  signs: string;
  /** Where the full guide is. */
  guide: string;
  /** What is hidden on its own, and how to hide more. */
  privacy: string;
  steps: (p: InstallInput) => InstallStep[];
}

const exampleId = (p: InstallInput) => p.appId || "com.example.app";
const hide = (how: string) => `What people type is hidden by default. To hide anything else, ${how}.`;

const ALL: Framework[] = [
  {
    id: "react-native",
    label: "React Native",
    name: "React Native, with or without Expo",
    signs: "package.json has react-native",
    guide: `${REPO}/tree/main/sdks/react-native#readme`,
    privacy: hide("wrap it in <InsightFlowMask>, imported from the same package"),
    steps: (p) => [
      {
        title: "Install the package",
        text:
          "It is plain JavaScript: nothing to link, and it also runs in Expo Go. To recognize people when they come back, it uses the storage " +
          "your app already has (AsyncStorage, MMKV, expo-sqlite or expo-file-system). If your app has none of these, install " +
          "@react-native-async-storage/async-storage as well.",
        code: [{ label: "Terminal", code: "npm install @insightflow/react-native" }],
      },
      {
        title: "Wrap your root component",
        text:
          "In App.tsx, or in app/_layout.tsx with Expo Router. Screens of React Navigation and Expo Router are recognized on their own; with " +
          'another navigator, call InsightFlow.screen("Cart") when a screen opens.',
        code: [
          {
            label: "App.tsx",
            code:
              'import { InsightFlow } from "@insightflow/react-native";\n\n' +
              "export default InsightFlow.wrap(App, {\n" +
              `  projectId: "${p.publicKey}",\n` +
              `  apiHost: "${p.origin}",\n` +
              "});",
          },
        ],
      },
    ],
  },
  {
    id: "flutter",
    label: "Flutter",
    name: "Flutter",
    signs: "pubspec.yaml",
    guide: `${REPO}/tree/main/sdks/flutter#readme`,
    privacy: hide("wrap it in InsightFlowMask(child: …)"),
    steps: (p) => [
      {
        title: "Add the package",
        text: "Then run flutter pub get. The app needs Flutter 3.24 or newer.",
        code: [
          {
            label: "pubspec.yaml",
            code: `dependencies:\n  insightflow:\n    git:\n      url: ${REPO}.git\n      path: sdks/flutter`,
          },
        ],
      },
      {
        title: "Start it in place of runApp",
        text: "If your app does not use the network yet, add the INTERNET permission to AndroidManifest.xml: Flutter allows it in debug builds only.",
        code: [
          {
            label: "lib/main.dart",
            code:
              "import 'package:insightflow/insightflow.dart';\n\n" +
              "void main() => InsightFlow.runApp(\n" +
              "  const MyApp(),\n" +
              `  projectId: '${p.publicKey}',\n` +
              `  apiHost: '${p.origin}',\n` +
              ");",
          },
        ],
      },
      {
        title: "Add the observer to your navigator",
        text: "It reports which screen is showing. go_router takes it as observers.",
        code: [{ label: "Where you build your app", code: "MaterialApp(\n  navigatorObservers: [InsightFlow.observer],\n  // …\n)" }],
      },
    ],
  },
  {
    id: "android",
    label: "Android",
    name: "Native Android, Kotlin or Java, Views or Compose",
    signs: "build.gradle with com.android.application",
    guide: `${REPO}/tree/main/sdks/android#readme`,
    privacy: hide('set android:tag="if-mask" in a layout, or Modifier.testTag("if-mask") in Compose'),
    steps: (p) => [
      {
        title: "Add the library",
        text: "Your InsightFlow server also serves the library.",
        code: [
          {
            label: "settings.gradle.kts",
            code:
              "dependencyResolutionManagement {\n  repositories {\n    // google(), mavenCentral() …\n" +
              `    maven("${p.origin}/maven") {\n      content { includeGroup("io.github.ayushhgit") }\n    }\n  }\n}`,
          },
          { label: "app/build.gradle.kts", code: 'dependencies {\n  implementation("io.github.ayushhgit:insightflow-android:0.1.0")\n}' },
        ],
      },
      {
        title: "Put the project in your manifest",
        text: "It starts with the app. Screens, taps, time and crashes are recorded without any code.",
        code: [
          {
            label: "AndroidManifest.xml, inside <application>",
            code:
              `<meta-data android:name="dev.insightflow.PROJECT_ID" android:value="${p.publicKey}" />\n` +
              `<meta-data android:name="dev.insightflow.API_HOST" android:value="${p.origin}" />`,
          },
        ],
      },
      {
        title: "With the Navigation component, name the screens after your destinations",
        text: "Activities and fragments are named on their own. Call this once where you create the NavController, also in Compose.",
        code: [{ label: "Kotlin", code: "InsightFlow.trackNavigation(navController)" }],
      },
    ],
  },
  {
    id: "ios",
    label: "iOS",
    name: "Native iOS, Swift or Objective-C, UIKit or SwiftUI",
    signs: "an .xcodeproj or .xcworkspace with Swift or Objective-C code",
    guide: `${REPO}/tree/main/sdks/ios#readme`,
    privacy: hide("add .insightFlowMask() to it in SwiftUI, or set insightFlowMasked = true on the view in UIKit"),
    steps: (p) => [
      {
        title: "Add the package",
        text: "In Xcode, choose File, Add Package Dependencies, paste this address and pick the branch main. With CocoaPods, use the line for your Podfile.",
        code: [
          { label: "Package address", code: `${REPO}` },
          { label: "Podfile", code: `pod 'InsightFlow', :git => '${REPO}.git', :branch => 'main'` },
        ],
      },
      {
        title: "Start it when the app launches",
        text: "In the init of a SwiftUI App, or in application(_:didFinishLaunchingWithOptions:) of your app delegate.",
        code: [
          {
            label: "Swift",
            code:
              "import InsightFlow\n\n" +
              "@main\nstruct MyApp: App {\n" +
              "  init() {\n" +
              "    InsightFlow.start(\n" +
              `      projectId: "${p.publicKey}",\n` +
              `      apiHost: "${p.origin}"\n` +
              "    )\n" +
              "  }\n" +
              "  // …\n}",
          },
        ],
      },
      {
        title: "Name your SwiftUI screens",
        text: "UIKit screens are named on their own.",
        code: [{ label: "Swift", code: 'CartView()\n  .insightFlowScreen("Cart")' }],
      },
    ],
  },
  {
    id: "web",
    label: "Electron, Tauri, Capacitor",
    name: "Electron, Tauri, Capacitor, Ionic, Cordova, or your own pages in a WebView",
    signs: "package.json has electron, @tauri-apps/api, @capacitor/core or cordova",
    guide: `${REPO}/blob/main/docs/sdk-installation.md#apps-built-with-web-technology`,
    privacy: hide("add the attribute data-if-mask to the element"),
    steps: (p) => [
      { title: "Install the package", code: [{ label: "Terminal", code: "npm install @insightflow/tracker" }] },
      {
        title: "Start it in the script of your window",
        text: "With Electron that is the renderer, not the main process. Use your app's real id and version.",
        code: [
          {
            label: "JavaScript",
            code:
              'import InsightFlow from "@insightflow/tracker";\n' +
              'import "@insightflow/tracker/recorder";\n\n' +
              "InsightFlow.init({\n" +
              `  projectId: "${p.publicKey}",\n` +
              `  apiHost: "${p.origin}",\n` +
              `  app: { id: "${exampleId(p)}", version: "1.0.0" },\n` +
              "});",
          },
          {
            label: "Without a bundler, in the <head>",
            code: `<script async src="${p.origin}/tracker.js" data-project-id="${p.publicKey}" data-app-id="${exampleId(p)}" data-app-version="1.0.0"></script>`,
          },
        ],
      },
      {
        title: "Allow the connection, if your app has a Content Security Policy",
        text: "The script tag also needs the address in script-src.",
        code: [{ label: "Content-Security-Policy", code: `connect-src 'self' ${p.origin}` }],
      },
    ],
  },
  {
    id: "other",
    label: "Anything else",
    name: "Anything else that can send an HTTP request: Unity, .NET MAUI, Qt, games, command line tools",
    signs: "none of the above",
    guide: `${REPO}/blob/main/docs/app-protocol.md`,
    privacy: "Nothing is recorded but what you send.",
    steps: (p) => [
      {
        title: "Send one request when the app opens",
        text: "Make up the visitor id (v) once per install and keep it. Use a new s for every session, and a new u for every event.",
        code: [
          {
            label: "curl",
            code:
              `curl ${p.origin}/i -H 'Content-Type: text/plain' --data-binary @- <<'EOF'\n` +
              "{\n" +
              `  "k": "${p.publicKey}",\n` +
              '  "v": "6f0c1c0e-6f0e-4b57-9a30-0f5b7c0f5a11",\n' +
              '  "t": 1765432109999,\n' +
              `  "a": { "pl": "windows", "id": "${exampleId(p)}", "v": "1.0.0" },\n` +
              '  "e": [{\n' +
              '    "u": "a3c1e0f2-0001", "n": "$pageview", "t": 1765432109000,\n' +
              '    "s": "mj10oyeg-1f2e3d4c5b6a", "p": "view-0001",\n' +
              `    "url": "app://${exampleId(p)}/Main"\n` +
              "  }]\n" +
              "}\nEOF",
          },
        ],
      },
      {
        title: "Report time, taps and errors",
        text:
          "The guide lists every field, for time in the app, taps, crashes, devices and recordings. The repository also has a complete small " +
          "client in JavaScript to copy from: examples/any-language/insightflow.mjs.",
      },
    ],
  },
];

/** The native Android and iOS SDKs are still being finished; until then such apps use the protocol ("other"). */
const NOT_YET = new Set<Framework["id"]>(["android", "ios"]);

export const FRAMEWORKS: Framework[] = ALL.filter((f) => !NOT_YET.has(f.id));
