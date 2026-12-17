import Metal
import SwiftUI
import UIKit

final class Probe {
    let window: UIWindow
    var nav: UINavigationController { window.rootViewController as! UINavigationController }
    init(_ w: UIWindow) { window = w }

    func run() {
        let host = UIHostingController(rootView: ProductView())
        nav.pushViewController(host, animated: false)
        after(2) {
            log("ax elements=\(host.view.accessibilityElements?.count ?? -1)")
            self.lists(in: host.view)
        }
        after(5) { self.nav.pushViewController(UIHostingController(rootView: ListScreen()), animated: false) }
        after(7) {
            log("--- list screen")
            self.hostings(self.nav.topViewController!.view).forEach { self.lists(in: $0) }
            log("done"); exit(0)
        }
    }

    func hostings(_ v: UIView) -> [UIView] {
        (NSStringFromClass(type(of: v)).contains("HostingView") ? [v] : []) + v.subviews.flatMap(hostings)
    }

    /// Breadth-first search for the display list, then everything in it.
    func lists(in root: UIView) {
        let t = CACurrentMediaTime()
        var queue: [(Any, String, Int)] = [(root, "view", 0)]
        var next = 0
        var seen = Set<ObjectIdentifier>()
        var found = 0
        while next < queue.count, next < 20000, found < 2 {
            let (value, path, depth) = queue[next]
            next += 1
            let mirror = Mirror(reflecting: value)
            if mirror.displayStyle == .class, !seen.insert(ObjectIdentifier(value as AnyObject)).inserted { continue }
            if path.hasSuffix(".lastList") || (String(describing: type(of: value)) == "DisplayList" && depth > 0) {
                found += 1
                log("LIST at \(path) after \(next) nodes \((CACurrentMediaTime() - t) * 1000) ms")
                let t2 = CACurrentMediaTime()
                items(value, 0)
                log("LIST walked in \((CACurrentMediaTime() - t2) * 1000) ms")
                continue
            }
            guard depth < 9 else { continue }
            var m: Mirror? = mirror
            while let cur = m {
                for (i, c) in cur.children.prefix(60).enumerated() { queue.append((c.value, path + "." + (c.label ?? "[\(i)]"), depth + 1)) }
                m = cur.superclassMirror
            }
        }
        log("lists in \(type(of: root)) visited=\(next) found=\(found)")
    }

    func items(_ list: Any, _ d: Int) {
        guard d < 14, let items = Mirror(reflecting: list).children.first(where: { $0.label == "items" })?.value else { return log("no items in \(type(of: list))") }
        for item in Mirror(reflecting: items).children.prefix(30) {
            var frame = "", value: Any?
            for c in Mirror(reflecting: item.value).children {
                if c.label == "frame" { frame = "\(c.value)" }
                if c.label == "value" { value = c.value }
            }
            let pad = String(repeating: "  ", count: d)
            guard let value = value, let v = Mirror(reflecting: value).children.first else { log("\(pad)item \(frame) \(value.map { "\($0)" } ?? "?")"); continue }
            log("\(pad)item \(frame) \(v.label ?? "?")")
            if v.label == "effect" {
                for c in Mirror(reflecting: v.value).children {
                    if "\(type(of: c.value))" == "DisplayList" { self.items(c.value, d + 1) } else { log("\(pad)  effect \(c.label ?? "?") \(String(describing: c.value).prefix(160))") }
                }
            } else { shape(v.value, d + 1, v.label ?? "?", 0) }
        }
    }

    func shape(_ v: Any, _ d: Int, _ label: String, _ depth: Int) {
        let m = Mirror(reflecting: v)
        let text = String(describing: v).prefix(110).replacingOccurrences(of: "\n", with: " ")
        log(String(repeating: "  ", count: d + depth) + "| \(label): \(String(describing: type(of: v)).prefix(70)) [\(m.displayStyle.map { "\($0)" } ?? "-")] \(text)")
        guard depth < 8, label != "seed", label != "environment" else { return }
        var c: Mirror? = m
        while let cur = c { for (i, child) in cur.children.prefix(10).enumerated() { shape(child.value, d, child.label ?? "[\(i)]", depth + 1) }; c = cur.superclassMirror }
    }

    func after(_ s: Double, _ f: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f) }

    func details() {
        let d = UIDevice.current
        log("battery before \(d.batteryLevel)")
        d.isBatteryMonitoringEnabled = true
        log("battery after \(d.batteryLevel) \(d.batteryState.rawValue)")
        log("model \(d.model) \(ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] ?? "-") system \(d.systemVersion) os \(ProcessInfo.processInfo.operatingSystemVersionString)")
        log("receipt \(Bundle.main.appStoreReceiptURL?.lastPathComponent ?? "nil") profile \(Bundle.main.path(forResource: "embedded", ofType: "mobileprovision") ?? "nil")")
        let t = CACurrentMediaTime()
        log("gpu \(MTLCreateSystemDefaultDevice()?.name ?? "nil") \((CACurrentMediaTime() - t) * 1000) ms")
        log("gamut \(window.traitCollection.displayGamut.rawValue) scale \(window.screen.scale) screen \(window.screen.bounds) safe \(window.safeAreaInsets)")
        log("languages \(Locale.preferredLanguages) locale \(Locale.current.identifier) tz \(TimeZone.current.identifier) mem \(ProcessInfo.processInfo.physicalMemory)")
        log("body font \(UIFont.preferredFont(forTextStyle: .body).pointSize)")
        log("swift_demangle \(dlsym(UnsafeMutableRawPointer(bitPattern: -2), "swift_demangle") != nil)")
    }

    func context(_ size: CGSize) -> (CGContext, CGFloat) {
        let scale = min(1, 480 / size.width)
        let w = Int(size.width * scale), h = Int(size.height * scale)
        let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                          bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
        c.translateBy(x: 0, y: CGFloat(h))
        c.scaleBy(x: scale, y: -scale)
        return (c, scale)
    }

    func shoot(_ name: String) { draw([window], name) }
    func shootAll(_ name: String) { draw(window.windowScene!.windows.filter { !$0.isHidden }, name) }

    func draw(_ ws: [UIWindow], _ name: String) {
        let (c, _) = context(window.bounds.size)
        let t = CACurrentMediaTime()
        UIGraphicsPushContext(c)
        var ok: [Bool] = []
        for w in ws { ok.append(w.drawHierarchy(in: w.frame, afterScreenUpdates: false)) }
        UIGraphicsPopContext()
        let ms = (CACurrentMediaTime() - t) * 1000
        let jpeg = UIImage(cgImage: c.makeImage()!).jpegData(compressionQuality: 0.5)!
        try? jpeg.write(to: documents.appendingPathComponent("\(name).jpg"))
        log("shot \(name) ok=\(ok) \(ms) ms jpeg=\(jpeg.count)")
    }

    func timing() {
        for (name, after) in [("push-context", false), ("push-context-after-updates", true)] {
            var ms: [Double] = []
            for _ in 0..<8 {
                let (c, _) = context(window.bounds.size)
                let t = CACurrentMediaTime()
                UIGraphicsPushContext(c)
                window.drawHierarchy(in: window.bounds, afterScreenUpdates: after)
                UIGraphicsPopContext()
                ms.append((CACurrentMediaTime() - t) * 1000)
            }
            log("timing \(name) \(ms.map { String(format: "%.1f", $0) })")
        }
        var ms: [Double] = []
        for _ in 0..<8 {
            let (c, _) = context(window.bounds.size)
            let t = CACurrentMediaTime()
            window.layer.render(in: c)
            ms.append((CACurrentMediaTime() - t) * 1000)
        }
        log("timing layer.render \(ms.map { String(format: "%.1f", $0) })")
    }

    func windows(_ name: String) {
        for w in UIApplication.shared.windows { log("window(\(name)) app \(type(of: w)) level=\(w.windowLevel.rawValue) hidden=\(w.isHidden) frame=\(w.frame) root=\(w.rootViewController.map { "\(type(of: $0))" } ?? "nil")") }
        for w in window.windowScene!.windows { log("window(\(name)) scene \(type(of: w))") }
        views(window, 0, limit: 9)
    }

    func views(_ v: UIView, _ d: Int, limit: Int = 24) {
        guard d < limit else { return }
        log(String(repeating: " ", count: d) + "\(type(of: v)) \(v.frame) gestures=\((v.gestureRecognizers ?? []).map { "\(type(of: $0))" })")
        v.subviews.forEach { views($0, d + 1, limit: limit) }
    }

    func layers(_ l: CALayer, _ d: Int) {
        guard d < 24 else { return }
        log(String(repeating: " ", count: d) + "\(type(of: l)) \(l.frame) contents=\(l.contents.map { "\(type(of: $0))" } ?? "nil") delegate=\(l.delegate.map { "\(type(of: $0))" } ?? "nil") name=\(l.name ?? "-")")
        l.sublayers?.forEach { layers($0, d + 1) }
    }

    func ax(_ n: NSObject, _ d: Int, _ budget: inout Int) {
        guard budget > 0, d < 20 else { return }
        budget -= 1
        let pad = String(repeating: " ", count: d)
        let els = n.accessibilityElements
        let count = n.accessibilityElementCount()
        log("\(pad)\(type(of: n)) el=\(n.isAccessibilityElement) label=\(n.accessibilityLabel ?? "nil") value=\(n.accessibilityValue ?? "nil") id=\((n as? UIAccessibilityIdentification)?.accessibilityIdentifier ?? "nil") traits=\(n.accessibilityTraits.rawValue) frame=\(n.accessibilityFrame) elements=\(els.map { "\($0.count)" } ?? "nil") count=\(count == NSNotFound ? -1 : count)")
        if let els = els, !els.isEmpty { for e in els { if let o = e as? NSObject { ax(o, d + 1, &budget) } } }
        else if count != NSNotFound, count > 0 { for i in 0..<min(count, 50) { if let o = n.accessibilityElement(at: i) as? NSObject { ax(o, d + 1, &budget) } } }
        else if let v = n as? UIView { for s in v.subviews { ax(s, d + 1, &budget) } }
    }

    func hitTests(_ v: UIView) {
        for y in stride(from: 100, to: 700, by: 60) {
            let p = CGPoint(x: 80, y: y)
            let hit = window.hitTest(p, with: nil)
            log("hitTest \(p) -> \(hit.map { "\(type(of: $0))" } ?? "nil")")
        }
        if #available(iOS 17.0, *) { log("automationElements \(v.automationElements?.count ?? -1)") }
    }
}
