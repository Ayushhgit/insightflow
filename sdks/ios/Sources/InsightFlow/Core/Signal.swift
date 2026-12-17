/// Something that happened in the app.
enum Signal {
    case foreground(cold: Bool)
    /// The first frame is on the glass, or the app takes input again: the opening is complete.
    case opened(startMs: Int?)
    case link(Link)
    case background
    case window(width: Int, height: Int)
    case screen(Screen)
    case tap(Tap)
    case track(name: String, Properties)
    case identify(user: String, Properties)
    case error(ErrorReport)
    case reset

    /// Calls the app makes itself. They are kept while the SDK waits for consent; what it would have noticed by itself is not.
    var isCall: Bool {
        switch self {
        case .track, .identify, .error, .reset: return true
        default: return false
        }
    }

    var screen: Screen? {
        if case .screen(let screen) = self { return screen }
        return nil
    }
}

/// A link that opened the app, and the page or app it was on.
struct Link: Equatable {
    let url: String
    var referrer: String?
}

struct Tap: Equatable {
    /// In the window.
    let x, y: Double
    /// Inside the element, 0...1.
    let ex, ey: Double
    /// "Button", "Cell", ...
    let type: String
    /// The developer's own name for the element.
    let id: String?
    /// What it says; nil when that is private.
    let label: String?
}

struct ErrorReport: Equatable {
    let message: String
    let source: String
    let stack: String
    /// It ended the process.
    var fatal = false
    /// What the app added; never uses the names above.
    var properties = Properties.none

    static let reservedNames: Set<String> = ["message", "source", "stack", "fatal"]
}
