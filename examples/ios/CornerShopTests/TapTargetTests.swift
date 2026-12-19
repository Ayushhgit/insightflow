@testable import InsightFlow
import SwiftUI
import UIKit
import XCTest

final class TapTargetTests: WindowTestCase {
    private func middle(_ view: UIView) -> CGPoint {
        CGPoint(x: frame(of: view).midX, y: frame(of: view).midY)
    }

    /// The first view of a kind inside another.
    private func find<Kind: UIView>(_ kind: Kind.Type, in view: UIView, where matches: (Kind) -> Bool = { _ in true }) -> Kind? {
        if let found = view as? Kind, matches(found) { return found }
        for child in view.subviews {
            if let found = find(kind, in: child, where: matches) { return found }
        }
        return nil
    }

    // MARK: UIKit

    func testControls() throws {
        let box = UIView(frame: window.bounds)
        let pay = UIButton(type: .system), settings = UIButton(type: .system), size = UISegmentedControl(items: ["Small", "Large"]), coupon = UITextField()
        pay.setTitle("Pay now", for: .normal)
        pay.accessibilityIdentifier = "pay"
        settings.setImage(UIImage(systemName: "gear"), for: .normal)
        settings.accessibilityLabel = "Settings"
        coupon.placeholder = "Coupon code"
        coupon.text = "SECRET123"
        for (i, view) in [pay, settings, size, coupon].enumerated() {
            view.frame = CGRect(x: 20, y: 100 + 60 * CGFloat(i), width: 240, height: 44)
            box.addSubview(view)
        }
        show(view: box)

        var tap = try target(middle(pay))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["Button", "pay", "Pay now"])
        XCTAssertEqual(tap.frame, frame(of: pay))
        tap = try target(middle(settings))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["Button", nil, "Settings"])
        tap = try target(CGPoint(x: frame(of: size).maxX - 40, y: frame(of: size).midY))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["SegmentedControl", nil, "Large"])
        tap = try target(middle(coupon))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["TextField", nil, "Coupon code"])
    }

    func testGesturesAndPlainViews() throws {
        let box = UIView(frame: window.bounds), card = UIView(frame: CGRect(x: 20, y: 100, width: 300, height: 100))
        box.addGestureRecognizer(UITapGestureRecognizer()) // closes the keyboard, say
        card.addGestureRecognizer(UITapGestureRecognizer())
        card.accessibilityIdentifier = "card"
        let title = UILabel(frame: CGRect(x: 0, y: 0, width: 300, height: 50)), price = UILabel(frame: CGRect(x: 0, y: 50, width: 300, height: 50))
        title.text = "Filter coffee"
        price.text = "₹180"
        card.addSubview(title)
        card.addSubview(price)
        box.addSubview(card)
        show(view: box)
        let tap = try target(middle(price))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["View", "card", "₹180"])
        let beside = try target(CGPoint(x: 100, y: 500))
        XCTAssertEqual([beside.type, beside.id, beside.label], ["View", nil, nil])
    }

    func testPrivateViews() throws {
        let box = UIView(frame: window.bounds)
        let masked = UIButton(type: .system), blocked = UIView(frame: CGRect(x: 20, y: 200, width: 240, height: 60)), inner = UIButton(type: .system)
        masked.frame = CGRect(x: 20, y: 100, width: 240, height: 44)
        inner.frame = blocked.bounds
        for button in [masked, inner] {
            button.setTitle("Account 4921", for: .normal)
            button.accessibilityIdentifier = "account"
        }
        masked.insightFlowMasked = true
        blocked.insightFlowBlocked = true
        blocked.addSubview(inner)
        box.addSubview(masked)
        box.addSubview(blocked)
        show(view: box)
        var tap = try target(middle(masked))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["Button", "account", nil])
        tap = try target(middle(inner))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["View", nil, nil])
    }

    private final class Drinks: UITableViewController {
        override func viewDidLoad() {
            super.viewDidLoad()
            title = "Drinks"
            tableView.register(UITableViewCell.self, forCellReuseIdentifier: "cell")
        }

        override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { 3 }

        override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
            let cell = tableView.dequeueReusableCell(withIdentifier: "cell", for: indexPath)
            var content = UIListContentConfiguration.valueCell()
            content.text = "Drink \(indexPath.row)"
            content.secondaryText = "₹180"
            cell.contentConfiguration = content
            return cell
        }
    }

    func testRowsAndBars() throws {
        let tabs = UITabBarController(), navigation = UINavigationController(rootViewController: UIViewController()), drinks = Drinks()
        navigation.topViewController?.title = "Home"
        navigation.tabBarItem = UITabBarItem(title: "Shop", image: UIImage(systemName: "cart"), tag: 0)
        let other = UIViewController()
        other.tabBarItem = UITabBarItem(title: "Profile", image: UIImage(systemName: "person"), tag: 1)
        tabs.viewControllers = [navigation, other]
        drinks.navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Edit", style: .plain, target: nil, action: nil)
        show(tabs)
        navigation.pushViewController(drinks, animated: false)
        wait(0.6)

        let cell = try XCTUnwrap(drinks.tableView.cellForRow(at: IndexPath(row: 1, section: 0)))
        var tap = try target(middle(cell))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["Cell", nil, "Drink 1 ₹180"])
        XCTAssertEqual(tap.frame, frame(of: cell))

        let edit = try XCTUnwrap(find(UILabel.self, in: navigation.navigationBar) { $0.text == "Edit" })
        tap = try target(middle(edit))
        XCTAssertEqual([tap.type, tap.label], ["Button", "Edit"])
        tap = try target(CGPoint(x: 28, y: middle(edit).y))
        XCTAssertEqual(tap.type, "Button")
        XCTAssertTrue(["Back", "Home"].contains(tap.label), "\(tap)")

        let profile = try XCTUnwrap(find(UILabel.self, in: tabs.tabBar) { $0.text == "Profile" })
        tap = try target(middle(profile))
        XCTAssertEqual(tap.label, "Profile")
        XCTAssertEqual(tap.type, "Tab")
    }

    func testAlerts() throws {
        show(view: UIView(frame: window.bounds))
        let alert = UIAlertController(title: "Delete?", message: nil, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Delete", style: .destructive))
        alert.addAction(UIAlertAction(title: "Keep", style: .cancel))
        window.rootViewController?.present(alert, animated: false)
        wait(0.8)
        let keep = try XCTUnwrap(find(UILabel.self, in: alert.view) { $0.text == "Keep" })
        XCTAssertEqual(try target(middle(keep)).label, "Keep")
    }

    // MARK: SwiftUI

    private struct Shop: View {
        @State private var coupon = "SECRET123"

        var body: some View {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Filter coffee").font(.largeTitle)
                    Button { } label: { Text("Add to cart").frame(maxWidth: .infinity, minHeight: 40) }.buttonStyle(.borderedProminent)
                    Button { } label: { HStack { Image(systemName: "ruler"); Text("Size guide") } }
                    Button { } label: {
                        VStack { Text("Masala chai"); Text("₹120") }.padding(30).background(Color.orange).cornerRadius(12)
                    }
                    TextField("Coupon code", text: $coupon)
                    Text("Balance 4921").insightFlowMask()
                    Color.green.frame(height: 1500)
                    Button("Contact us") {}.buttonStyle(.bordered)
                }
                .padding(20)
            }
        }
    }

    /// Goes down the left side of the window and collects what taps there would say.
    private func labels(x: CGFloat) throws -> [String] {
        var labels: [String] = []
        for y in stride(from: window.safeAreaInsets.top + 4, to: window.bounds.height - 60, by: 8) {
            let label = try target(CGPoint(x: x, y: y)).label ?? ""
            if !label.isEmpty, label != labels.last { labels.append(label) }
        }
        return labels
    }

    /// Temporary: how SwiftUI builds a scroll view on this version of iOS.
    private func describe(_ host: UIView, at point: CGPoint) {
        var view = window.hitTest(point, with: nil)
        while let current = view {
            let offset = (current as? UIScrollView).map { " offset \($0.contentOffset)" } ?? ""
            print("InsightFlow probe: view \(NSStringFromClass(type(of: current))) \(current.convert(current.bounds, to: window))\(offset)")
            view = current.superview
        }
        func part(_ value: Any?, _ name: String) -> Any? {
            guard let value = value else { return nil }
            var mirror: Mirror? = Mirror(reflecting: value)
            if mirror?.displayStyle == .optional, let some = mirror?.children.first?.value { mirror = Mirror(reflecting: some) }
            while let current = mirror {
                if let child = current.children.first(where: { $0.label == name }) { return child.value }
                mirror = current.superclassMirror
            }
            return nil
        }
        var list: Any?
        let owners: [Any?] = [part(part(host, "_base"), "viewGraph"), part(host, "_base"), host]
        for owner in owners where list == nil { list = part(part(part(owner, "renderer"), "renderer"), "lastList") }
        guard let items = part(list, "items") else { return print("InsightFlow probe: no list") }
        for item in Mirror(reflecting: items).children {
            guard let value = part(item.value, "value"), let kind = Mirror(reflecting: value).children.first else { continue }
            var line = "InsightFlow probe: item \(String(describing: part(item.value, "frame"))) \(kind.label ?? "?")"
            if kind.label == "effect", let effect = Mirror(reflecting: kind.value).children.first?.value,
               let payload = Mirror(reflecting: effect).children.first {
                let inner = payload.value as? UIView
                line += " \(payload.label ?? "?") of type \(type(of: payload.value)), a view: \(inner != nil), in the window: \(inner?.window != nil)"
                line += ", at \(String(describing: inner?.convert(CGPoint.zero, to: window))) in \(inner?.superview.map { NSStringFromClass(type(of: $0)) } ?? "-")"
            }
            print(line)
        }
    }

    func testWhatSwiftUIDrew() throws {
        let host = UIHostingController(rootView: Shop())
        show(host)
        describe(host.view, at: CGPoint(x: 60, y: window.safeAreaInsets.top + 100))
        XCTAssertEqual(host.view.accessibilityElements?.count ?? 0, 0, "nothing to read there without VoiceOver")
        let start = Date()
        let found = try labels(x: 60)
        for label in ["Filter coffee", "Add to cart", "Size guide", "Masala chai ₹120", "Coupon code"] { XCTAssertTrue(found.contains(label), "\(label) in \(found)") }
        XCTAssertFalse(found.joined().contains("4921"), "\(found)")
        XCTAssertFalse(found.joined().contains("SECRET"), "\(found)")
        print("InsightFlow: \(Int(Date().timeIntervalSince(start) * 1000)) ms for \(Int(window.bounds.height / 8)) labels on this machine")

        let scroll = try XCTUnwrap(find(UIScrollView.self, in: host.view))
        scroll.setContentOffset(CGPoint(x: 0, y: scroll.contentSize.height - scroll.bounds.height + scroll.adjustedContentInset.bottom), animated: false)
        wait(0.6)
        XCTAssertEqual(try labels(x: 60), ["Contact us"], "after scrolling")
    }

    func testAButtonOfSwiftUIIsMoreThanItsText() throws {
        show(UIHostingController(rootView: Button { } label: { Text("Buy").padding(50).background(Color.yellow) }))
        let middle = CGPoint(x: window.bounds.midX, y: window.bounds.midY)
        var tap = try target(CGPoint(x: middle.x + 40, y: middle.y + 40))
        XCTAssertEqual([tap.type, tap.id, tap.label], ["View", nil, "Buy"])
        XCTAssertTrue(tap.frame.width > 100 && tap.frame.width < 200, "\(tap.frame)")
        tap = try target(CGPoint(x: middle.x, y: middle.y + 300))
        XCTAssertNil(tap.label)
    }

    func testRowsOfASwiftUIList() throws {
        let list = NavigationView {
            List(0..<5) { i in
                NavigationLink { Text("Detail") } label: { HStack { Text("Drink \(i)"); Spacer(); Text("₹180") } }
            }
            .navigationBarTitle("Drinks", displayMode: .inline)
        }
        .navigationViewStyle(.stack)
        show(UIHostingController(rootView: list))
        let cells = try XCTUnwrap(find(UIScrollView.self, in: window) { $0 is UICollectionView || $0 is UITableView })
        let cell = try XCTUnwrap(cells.subviews.filter { $0 is UICollectionViewCell || $0 is UITableViewCell }.sorted { $0.frame.minY < $1.frame.minY }.dropFirst().first)
        let tap = try target(middle(cell))
        XCTAssertEqual([tap.type, tap.label], ["Cell", "Drink 1 ₹180"])
    }
}
