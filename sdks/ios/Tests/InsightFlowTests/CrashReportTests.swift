import XCTest
@testable import InsightFlow

final class CrashReportTests: XCTestCase {
    private let frame = "frame 11111111-2222-3333-4444-555555555555 0x1a2b Shop\n"

    private func install(in storage: Storage, consent: CrashReporter.Consent = .given) {
        CrashReporter.install(in: storage, launch: 1_765_432_100_000, consent: consent) {}
    }

    func testException() {
        let text = "exception NSGenericException\nreason Cart total is not a number\ntime 1765432100123\nlaunch 1765432100000\nbackground yes\n"
        let report = CrashReporter.parse("\(text)\(frame)\(frame)frame - 0x42\n")
        XCTAssertEqual(report?.ms, 1_765_432_100_123)
        XCTAssertEqual(report?.launch, 1_765_432_100_000)
        XCTAssertEqual(report?.wasInBackground, true)
        XCTAssertEqual(report?.error.message, "NSGenericException: Cart total is not a number")
        XCTAssertEqual(report?.error.fatal, true)
        XCTAssertEqual(report?.error.stack, "Shop 0x1a2b", "a function that calls itself is told once")
    }

    func testSwiftRuntimeError() {
        let report = CrashReporter.parse("signal 5\ntime 1765432100123\nreason Shop/Cart.swift:41: Fatal error: Index out of range \n\(frame)")
        XCTAssertEqual(report?.error.source, "Shop/Cart.swift:41")
        XCTAssertEqual(report?.error.message, "Fatal error: Index out of range")
        XCTAssertEqual(report?.wasInBackground, false)
    }

    func testBadAccess() {
        XCTAssertEqual(CrashReporter.parse("signal 11\ntime 1\naddress 16\n")?.error.message, "Bad memory access (null pointer)")
        XCTAssertEqual(CrashReporter.parse("signal 11\ntime 1\naddress 4294967296\n")?.error.message, "Bad memory access")
    }

    func testReportCutOff() {
        XCTAssertNil(CrashReporter.parse(""))
        XCTAssertNil(CrashReporter.parse("signal 5\nti"))
    }

    /// Writes a real report, the way a dying process does. That works once per process: this test is the only one.
    func testNoReportWithoutConsent() throws {
        let root = temporaryFolder(), storage = Storage(app: "com.example.shop", project: "if_test", root: root)
        let answer = temporaryFolder()
        defer {
            CrashReporter.uninstall()
            try? FileManager.default.removeItem(at: root)
            try? FileManager.default.removeItem(at: answer)
        }
        let exception = NSException(name: .genericException, reason: "Cart total is not a number", userInfo: nil)

        install(in: storage, consent: .unread(answer, isNeeded: true))
        CrashReporter.write(exception)
        try Data("{\"granted\":false}".utf8).write(to: answer)
        install(in: storage, consent: .unread(answer, isNeeded: false))
        CrashReporter.write(exception)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.path), "not asked yet, then refused: not even a folder")

        try Data("{\"granted\":true}".utf8).write(to: answer)
        install(in: storage, consent: .unread(answer, isNeeded: true))
        CrashReporter.write(exception)
        let report = CrashReporter.report(in: storage)
        XCTAssertEqual(report?.error.message, "NSGenericException: Cart total is not a number")
        XCTAssertEqual(report?.launch, 1_765_432_100_000)
        XCTAssertEqual(Double(report?.ms ?? 0), Date().timeIntervalSince1970 * 1000, accuracy: 60_000)
        CrashReporter.removeReport(in: storage)
        XCTAssertNil(CrashReporter.report(in: storage))
    }

    func testFunctionNames() {
        install(in: Storage(app: "a", project: "b", root: temporaryFolder()))
        defer { CrashReporter.uninstall() }
        let frames = StackTrace.frames(Thread.callStackReturnAddresses.map { $0.uintValue })
        XCTAssertGreaterThan(frames.count, 5)
        let text = StackTrace.describe(frames)
        XCTAssertTrue(text.contains("CrashReportTests.testFunctionNames()"), text)
    }

    func testMessages() {
        XCTAssertEqual(ErrorReport.message(of: CartError(total: 1)), "CartError: CartError(total: 1.0)")
        let offline = NSError(domain: NSURLErrorDomain, code: -1009, userInfo: [NSLocalizedDescriptionKey: "Offline."])
        XCTAssertEqual(ErrorReport.message(of: offline), "NSURLErrorDomain -1009: Offline.")
    }
}
