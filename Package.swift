// swift-tools-version:5.9
// The InsightFlow SDK for Apple platforms. Swift Package Manager wants this file at the root of the repository; the code
// is in sdks/ios.
import PackageDescription

let package = Package(
    name: "InsightFlow",
    platforms: [.iOS(.v13), .macCatalyst(.v13), .macOS(.v10_15)],
    products: [
        .library(name: "InsightFlow", targets: ["InsightFlow"]),
    ],
    targets: [
        .target(
            name: "InsightFlow",
            dependencies: ["CInsightFlow"],
            path: "sdks/ios/Sources/InsightFlow",
            resources: [.copy("PrivacyInfo.xcprivacy")],
            linkerSettings: [.linkedLibrary("z")]
        ),
        // Signal handlers may only run async-signal-safe code, which Swift cannot promise.
        .target(name: "CInsightFlow", path: "sdks/ios/Sources/CInsightFlow"),
        .testTarget(name: "InsightFlowTests", dependencies: ["InsightFlow"], path: "sdks/ios/Tests/InsightFlowTests"),
    ]
)
