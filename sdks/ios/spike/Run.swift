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
            self.shoot("product")
            log("--- views"); self.views(host.view, 0)
            log("--- layers"); self.layers(host.view.layer, 0)
            log("ax elements=\(host.view.accessibilityElements?.count ?? -1)")
            self.hitTests(host.view)
            self.texts(host.view.layer)
            self.reflect(host.view!, "hosting", limit: 60000)
        }
        after(6) { self.nav.pushViewController(UIHostingController(rootView: ListScreen()), animated: false) }
        after(8) {
            log("--- list"); self.views(self.nav.topViewController!.view, 0)
            self.texts(self.nav.topViewController!.view.layer)
            log("done"); exit(0)
        }
    }

    /// Every layer or view that may draw SwiftUI text, and where in it the text can be found.
    func texts(_ l: CALayer) {
        let owner: AnyObject = l.delegate is UIView ? l.delegate! as AnyObject : l
        let name = "\(type(of: owner))"
        if name.contains("Drawing") || name.contains("Graphics") || name.contains("Text") || name.contains("Image") {
            shape(owner, name)
            reflect(owner, name, limit: 6000)
            if owner !== l { reflect(l, "layer of " + name, limit: 6000) }
        }
        l.sublayers?.forEach { texts($0) }
    }

    var shaped = Set<String>()
    func shape(_ root: Any, _ name: String) {
        guard shaped.count < 4, shaped.insert(name).inserted else { return }
        var lines = 0
        func walk(_ v: Any, _ label: String, _ d: Int) {
            guard d < 9, lines < 160 else { return }
            lines += 1
            let m = Mirror(reflecting: v)
            let text = String(describing: v).prefix(60).replacingOccurrences(of: "\n", with: " ")
            log("shape " + String(repeating: " ", count: d) + "\(label): \(String(describing: type(of: v)).prefix(90)) [\(m.displayStyle.map { "\($0)" } ?? "-")] \(text)")
            var c: Mirror? = m
            while let cur = c { for (i, child) in cur.children.prefix(14).enumerated() { walk(child.value, child.label ?? "[\(i)]", d + 1) }; c = cur.superclassMirror }
        }
        walk(root, name, 0)
    }

    func reflect(_ root: Any, _ label: String, limit: Int) {
        let wanted = ["Add to cart", "Size guide", "In cart", "tap me", "Row number", "Gift wrap"]
        var queue: [(Any, String, Int)] = [(root, label, 0)]
        var next = 0, found = 0
        var seen = Set<ObjectIdentifier>()
        let t = CACurrentMediaTime()
        while next < queue.count, next < limit, found < 12 {
            let (value, path, depth) = queue[next]
            next += 1
            let mirror = Mirror(reflecting: value)
            if mirror.displayStyle == .class, !seen.insert(ObjectIdentifier(value as AnyObject)).inserted { continue }
            if let s = value as? NSAttributedString { found += 1; log("FOUND attributed \(path) = \(s.string)"); continue }
            if let s = value as? String { if wanted.contains(where: { s.contains($0) }) { found += 1; log("FOUND string \(path) = \(s)") }; continue }
            guard depth < 22 else { continue }
            var m: Mirror? = mirror
            while let cur = m {
                for (i, c) in cur.children.prefix(80).enumerated() { queue.append((c.value, path + "." + (c.label ?? "[\(i)]"), depth + 1)) }
                m = cur.superclassMirror
            }
        }
        log("reflect \(label) visited=\(next) found=\(found) \((CACurrentMediaTime() - t) * 1000) ms")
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
