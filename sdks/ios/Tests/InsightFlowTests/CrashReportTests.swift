import XCTest
@testable import InsightFlow

final class CrashReportTests: XCTestCase {
    private let frame = "frame 11111111-2222-3333-4444-555555555555 0x1a2b Shop\n"

    func testException() {
        let report = CrashReporter.parse("exception NSGenericException\nreason Cart total is not a number\ntime 1765432100123\n\(frame)\(frame)frame - 0x42\n")
        XCTAssertEqual(report?.ms, 1_765_432_100_123)
        XCTAssertEqual(report?.error.message, "NSGenericException: Cart total is not a number")
        XCTAssertEqual(report?.error.fatal, true)
        XCTAssertEqual(report?.error.stack, "Shop 0x1a2b", "a function that calls itself is told once")
    }

    func testSwiftRuntimeError() {
        let report = CrashReporter.parse("signal 5\ntime 1765432100123\nreason Shop/Cart.swift:41: Fatal error: Index out of range \n\(frame)")
        XCTAssertEqual(report?.error.source, "Shop/Cart.swift:41")
        XCTAssertEqual(report?.error.message, "Fatal error: Index out of range")
    }

    func testBadAccess() {
        XCTAssertEqual(CrashReporter.parse("signal 11\ntime 1\naddress 16\n")?.error.message, "Bad memory access (null pointer)")
        XCTAssertEqual(CrashReporter.parse("signal 11\ntime 1\naddress 4294967296\n")?.error.message, "Bad memory access")
    }

    func testReportCutOff() {
        XCTAssertNil(CrashReporter.parse(""))
        XCTAssertNil(CrashReporter.parse("signal 5\nti"))
    }

    func testFunctionNames() {
        CrashReporter.install(in: Storage(app: "a", project: "b", root: temporaryFolder())) {}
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
