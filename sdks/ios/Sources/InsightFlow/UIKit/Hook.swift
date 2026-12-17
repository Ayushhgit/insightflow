#if os(iOS)
import ObjectiveC

/// Puts code around a method of a system or app class. Whoever did the same before is called from here, and whoever does it
/// later calls this, so the order in which SDKs start does not matter.
enum Hook {
    private final class Original {
        var implementation: IMP

        init(_ implementation: IMP) {
            self.implementation = implementation
        }
    }

    /// `make` returns the new implementation. It gets a function that returns the one to pass the call on to. Does nothing
    /// when the class has no such method.
    static func wrap(_ type: AnyClass, _ selector: Selector, _ make: (_ original: @escaping () -> IMP) -> IMP) {
        guard let method = class_getInstanceMethod(type, selector) else { return }
        let original = Original(method_getImplementation(method))
        let added = make { original.implementation }
        // An inherited method gets an override in this class, which leaves the superclass alone.
        if !class_addMethod(type, selector, added, method_getTypeEncoding(method)) {
            original.implementation = method_setImplementation(method, added)
        }
    }
}
#endif
