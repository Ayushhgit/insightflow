@testable import InsightFlow
import UIKit
import XCTest

/// A crash in the first moments of an app is reported with what the SDK noted when it started. That is not much, and it
/// has to cover the app's own code. Runs before the other tests, which note everything.
final class EarlyCrashTests: XCTestCase {
    func testTheAppIsKnownFromTheStart() throws {
        let delegate = try XCTUnwrap(UIApplication.shared.delegate)
        let launching = #selector(UIApplicationDelegate.application(_:didFinishLaunchingWithOptions:))
        let method = try XCTUnwrap(class_getInstanceMethod(type(of: delegate), launching))
        let inside = UInt(bitPattern: method_getImplementation(method)) + 8
        try XCTSkipUnless(StackTrace.frames([inside]).isEmpty, "all libraries were noted before this test")

        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let storage = Storage(app: "dev.insightflow.cornershop", project: "if_test", root: folder)
        let answer = folder.appendingPathComponent("consent.json")
        CrashReporter.install(in: storage, launch: 1, consent: .unread(answer, isNeeded: false)) {}
        defer { CrashReporter.uninstall() }

        let frame = try XCTUnwrap(StackTrace.frames([inside]).first, "the app's code is not among the first libraries")
        XCTAssertEqual(frame.image, "CornerShop")
        XCTAssertTrue(frame.symbol?.name.contains("AppDelegate") == true, "\(String(describing: frame.symbol))")
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path), "nothing is stored for that")
    }
}
