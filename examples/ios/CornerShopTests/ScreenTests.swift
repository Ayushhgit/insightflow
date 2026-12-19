@testable import InsightFlow
import SwiftUI
import UIKit
import XCTest

final class ScreenTests: WindowTestCase {
    private static var isWatching = false
    private var screens: [String] = []

    override func setUpWithError() throws {
        try super.setUpWithError()
        if !ScreenTests.isWatching {
            ScreenTests.isWatching = true
            ScreenWatcher.shared.start(namesControllers: true)
        }
        wait(0.2)
        ScreenWatcher.shared.report = { [unowned self] in self.screens.append($0.name) }
    }

    override func tearDown() {
        ScreenWatcher.shared.report = { _ in }
        super.tearDown()
    }

    private final class ShopViewController: UIViewController {}
    private final class OrderHistoryViewController: UIViewController {}
    private final class FilterViewController: UIViewController {}
    private final class ContainerViewController: UIViewController {}
    private struct OfferView: View { var body: some View { Text("Offer") } }

    /// Waits until these screens were reported, and no more: a transition takes its time, more so on a busy machine.
    private func expect(_ expected: [String], file: StaticString = #filePath, line: UInt = #line) {
        let end = Date(timeIntervalSinceNow: 20)
        while screens != expected, Date() < end { wait(0.05) }
        wait(0.3)
        XCTAssertEqual(screens, expected, file: file, line: line)
    }

    func testStacksAndSheets() {
        let navigation = UINavigationController(rootViewController: ShopViewController())
        show(navigation)
        expect(["Shop"])
        navigation.pushViewController(OrderHistoryViewController(), animated: true)
        expect(["Shop", "Order history"])
        navigation.popViewController(animated: true)
        expect(["Shop", "Order history", "Shop"])
        navigation.present(FilterViewController(), animated: true)
        expect(["Shop", "Order history", "Shop", "Filter"])
        navigation.dismiss(animated: true)
        expect(["Shop", "Order history", "Shop", "Filter", "Shop"])
        navigation.present(UIAlertController(title: "Sold out", message: nil, preferredStyle: .alert), animated: false)
        wait(0.5)
        expect(["Shop", "Order history", "Shop", "Filter", "Shop"])
    }

    func testTabsAndContainers() {
        let container = ContainerViewController(), inner = OrderHistoryViewController(), tabs = UITabBarController()
        container.addChild(inner)
        inner.view.frame = container.view.bounds
        inner.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.view.addSubview(inner.view)
        inner.didMove(toParent: container)
        tabs.viewControllers = [UINavigationController(rootViewController: ShopViewController()), container]
        show(tabs)
        expect(["Shop"])
        tabs.selectedIndex = 1
        expect(["Shop", "Order history"])
        tabs.selectedIndex = 0
        expect(["Shop", "Order history", "Shop"])
    }

    func testSwiftUIInUIKit() {
        let navigation = UINavigationController(rootViewController: ShopViewController())
        show(navigation)
        expect(["Shop"])
        navigation.pushViewController(UIHostingController(rootView: OfferView().insightFlowScreen("Today's offer")), animated: true)
        expect(["Shop", "Today's offer"])
        navigation.popViewController(animated: true)
        expect(["Shop", "Today's offer", "Shop"])
        navigation.pushViewController(UIHostingController(rootView: OfferView()), animated: true)
        expect(["Shop", "Today's offer", "Shop", "Offer"])
    }

    private struct Tour: View {
        @State var isShowingSheet = false
        @State var step = 1
        let go: (Binding<Bool>, Binding<Int>) -> Void

        var body: some View {
            Text("Step \(step)")
                .insightFlowScreen("Step \(step)")
                .sheet(isPresented: $isShowingSheet) { Text("Help").insightFlowScreen("Help") }
                .onAppear { go($isShowingSheet, $step) }
        }
    }

    func testScreensOfSwiftUI() {
        var sheet: Binding<Bool>?, step: Binding<Int>?
        show(UIHostingController(rootView: Tour { sheet = $0; step = $1 }))
        expect(["Step 1"])
        step?.wrappedValue = 2
        expect(["Step 1", "Step 2"])
        sheet?.wrappedValue = true
        expect(["Step 1", "Step 2", "Help"])
        sheet?.wrappedValue = false
        expect(["Step 1", "Step 2", "Help", "Step 2"])
    }

    func testNamesGivenByHand() {
        final class OrderViewController: UIViewController {
            override func viewDidAppear(_ animated: Bool) {
                super.viewDidAppear(animated)
                InsightFlow.screen("Order", ["paid": true])
            }
        }
        let navigation = UINavigationController(rootViewController: ShopViewController())
        show(navigation)
        expect(["Shop"])
        navigation.pushViewController(OrderViewController(), animated: true)
        expect(["Shop", "Order"])
        navigation.popViewController(animated: true)
        expect(["Shop", "Order", "Shop"])
    }
}
