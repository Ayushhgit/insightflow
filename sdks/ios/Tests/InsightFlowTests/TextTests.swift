import XCTest
@testable import InsightFlow

/// What is sent as text: links, labels, names, JSON.
final class TextTests: XCTestCase {
    func testLinksLoseEverythingPrivate() {
        let links = [
            "https://shop.example/p/filter-coffee?utm_source=mail&id=7&utm_campaign=may#reviews": "https://shop.example/p/filter-coffee?utm_source=mail&utm_campaign=may",
            "https://shop.example/reset/eyJhbGciOiJIUzI1NiJ9abc/now?token=s3cret": "https://shop.example/reset/[redacted]/now",
            "shop://eyJhbGciOiJIUzI1NiJ9abc": "shop://[redacted]",
            "https://ann:secret@shop.example/": "https://shop.example/",
            "https://shop.example/a-long-title-without-digits": "https://shop.example/a-long-title-without-digits",
            "https://shop.example/%31%31%31%31%31%31%31%31%31%31%31%31%31%31%31%31%31%31%31%31": "https://shop.example/[redacted]",
            "https://shop.example#access_token=1?utm_source=x": "https://shop.example",
        ]
        for (link, cleaned) in links { XCTAssertEqual(Links.clean(link), cleaned) }
    }

    func testScreensAsLinks() {
        XCTAssertEqual(Links.screen(app: "com.example.shop", name: "Product details"), "app://com.example.shop/Product%20details")
        XCTAssertEqual(Links.screen(app: "com.example.shop", name: "/user/[id]"), "app://com.example.shop/user/%5Bid%5D")
        XCTAssertEqual(Links.screen(app: "com.example.shop", name: "Café/menu", campaign: "utm_source=x"), "app://com.example.shop/Caf%C3%A9/menu?utm_source=x")
    }

    func testLabels() {
        XCTAssertEqual(Label.tidy("  Add \n to\tcart "), "Add to cart")
        XCTAssertEqual(Label.tidy("Write to ann.smith@example.com"), "Write to [email]")
        XCTAssertEqual(Label.tidy("Call 0123456789 or 12345"), "Call [number] or 12345")
        XCTAssertEqual(Label.tidy(String(repeating: "x", count: 100)).count, 60)
        XCTAssertEqual(Label.tidy("\u{FFFC} Settings"), "Settings")
    }

    func testScreenNames() {
        let names = [
            "HomeViewController": "Home", "OrderHistoryViewController": "Order history", "FAQViewController": "FAQ",
            "HTMLPageController": "HTML page", "Shop.CartVC": "Cart", "ListController<Order>": "List", "ViewController": "Main",
            "checkout_step2": "checkout step2",
        ]
        for (type, name) in names { XCTAssertEqual(ScreenName.from(className: type), name) }
        XCTAssertEqual(ScreenName.from(hosting: "UIHostingController<ProductView>"), "Product")
        XCTAssertEqual(ScreenName.from(hosting: "UIHostingController<OrderHistoryScreen>"), "Order history")
        XCTAssertNil(ScreenName.from(hosting: "UIHostingController<ModifiedContent<ProductView, _PaddingLayout>>"))
        XCTAssertNil(ScreenName.from(hosting: "UIHostingController<AnyView>"))
        XCTAssertNil(ScreenName.from(hosting: "MFMailComposeViewController"))
        XCTAssertNil(ScreenName.from(hosting: "ListController<Order>"))
    }

    func testJSONFromAnything() {
        enum Plan { case pro }
        let nothing: String? = nil
        let values: [String: Any] = [
            "text": "a \"quoted\"\\ line\n\u{1}", "int": 3, "big": Int64.max, "flag": true, "price": 2.5, "float": Float(0.1), "whole": 180.0,
            "nan": Double.nan, "infinite": -Double.infinity, "list": [1, "two", [3.5]], "nested": ["a": ["b": false]],
            "date": Date(timeIntervalSince1970: 0), "url": URL(string: "https://a.example/b")!, "none": nothing as Any, "null": NSNull(), "plan": Plan.pro,
        ]
        let back = object(JSON.text(values))
        XCTAssertEqual(back["text"] as? String, "a \"quoted\"\\ line\n\u{1}")
        XCTAssertEqual(back["big"] as? Int64, .max)
        XCTAssertEqual(JSON.text(["flag": true, "int": 1] as [String: Any]), "{\"flag\":true,\"int\":1}")
        let numbers: [String: Any] = ["price": 2.5, "whole": 180.0, "float": Float(0.1)]
        XCTAssertEqual(JSON.text(numbers), "{\"float\":0.1,\"price\":2.5,\"whole\":180}")
        XCTAssertTrue(back["nan"] is NSNull)
        XCTAssertTrue(back["infinite"] is NSNull)
        XCTAssertTrue(back["none"] is NSNull)
        XCTAssertEqual(back["list"] as? NSArray, [1, "two", [3.5]])
        XCTAssertEqual(back["date"] as? String, "1970-01-01T00:00:00Z")
        XCTAssertEqual(back["url"] as? String, "https://a.example/b")
        XCTAssertEqual(back["plan"] as? String, "pro")
    }

    func testProperties() {
        XCTAssertEqual(Properties([:]).json, "{}")
        XCTAssertEqual(Properties(["b": 1, "a": 2]).json, "{\"a\":2,\"b\":1}", "the same properties always give the same text")
        XCTAssertEqual(Properties(["text": String(repeating: "x", count: 17_000)]).json, "{\"_truncated\":true}")
        let missing: Int? = nil
        XCTAssertEqual((["a": 1, "b": missing] as Properties).json, "{\"a\":1}")
        XCTAssertEqual(Properties(["a": 1]).adding(["b": 2]).json, "{\"a\":1,\"b\":2}")
        var round: [Any] = []
        for _ in 0..<50 { round = [round] }
        XCTAssertTrue(Properties(["deep": round]).json.contains("null"), "cut off instead of running out of stack")
    }

    func testSamplingHash() {
        // Known values of 32-bit FNV-1a.
        XCTAssertEqual(unit(""), Double(0x811c_9dc5) / 4_294_967_295)
        XCTAssertEqual(unit("a"), Double(0xe40c_292c) / 4_294_967_295)
        XCTAssertEqual(unit("foobar"), Double(0xbf9c_f968) / 4_294_967_295)
    }

    func testModelNames() {
        XCTAssertEqual(ModelNames.name(of: "iPhone14,5"), "iPhone 13")
        XCTAssertEqual(ModelNames.name(of: "iPhone99,1"), "iPhone99,1")
    }

    func testServerAddress() {
        XCTAssertEqual(HTTP.host("https://insightflow.example.com/")?.absoluteString, "https://insightflow.example.com")
        XCTAssertEqual(HTTP.host(" insightflow.example.com ")?.absoluteString, "https://insightflow.example.com")
        XCTAssertEqual(HTTP.host("http://localhost:5190")?.absoluteString, "http://localhost:5190")
        XCTAssertNil(HTTP.host(""))
        XCTAssertNil(HTTP.host("ftp://example.com"))
    }
}
