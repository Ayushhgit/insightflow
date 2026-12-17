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

    func testStacksAndSheets() {
        let navigation = UINavigationController(rootViewController: ShopViewController())
        show(navigation)
        navigation.pushViewController(OrderHistoryViewController(), animated: true)
        wait(1)
        navigation.popViewController(animated: true)
        wait(1)
        navigation.present(FilterViewController(), animated: true)
        wait(1)
        navigation.dismiss(animated: true)
        wait(1)
        navigation.present(UIAlertController(title: "Sold out", message: nil, preferredStyle: .alert), animated: false)
        wait(0.5)
        XCTAssertEqual(screens, ["Shop", "Order history", "Shop", "Filter", "Shop"])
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
        tabs.selectedIndex = 1
        wait(0.5)
        tabs.selectedIndex = 0
        wait(0.5)
        XCTAssertEqual(screens, ["Shop", "Order history", "Shop"])
    }

    func testSwiftUIInUIKit() {
        let navigation = UINavigationController(rootViewController: ShopViewController())
        show(navigation)
        navigation.pushViewController(UIHostingController(rootView: OfferView().insightFlowScreen("Today's offer")), animated: true)
        wait(1)
        navigation.popViewController(animated: true)
        wait(1)
        navigation.pushViewController(UIHostingController(rootView: OfferView()), animated: true)
        wait(1)
        XCTAssertEqual(screens, ["Shop", "Today's offer", "Shop", "Offer"])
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
        step?.wrappedValue = 2
        wait(0.5)
        sheet?.wrappedValue = true
        wait(1)
        sheet?.wrappedValue = false
        wait(1)
        XCTAssertEqual(screens, ["Step 1", "Step 2", "Help", "Step 2"])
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
        navigation.pushViewController(OrderViewController(), animated: true)
        wait(1)
        navigation.popViewController(animated: true)
        wait(1)
        XCTAssertEqual(screens, ["Shop", "Order", "Shop"])
    }
}
