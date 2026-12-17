import Foundation

/// The SDK's folder on the device. Nothing is created before there is something to keep.
final class Storage {
    enum Loaded<Value> {
        case value(Value)
        case missing
        /// It is there, but the phone has not been unlocked since it was switched on.
        case locked
    }

    let folder: URL
    private var isPrepared = false

    /// One folder per app and project: a Mac app without a sandbox shares the parent with others.
    init(app: String, project: String, root: URL? = nil) {
        let parent = root ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        let name = { (text: String) -> String in String(text.map { $0.isLetter || $0.isNumber || "-_.".contains($0) ? $0 : "_" }) }
        folder = parent.appendingPathComponent("InsightFlow").appendingPathComponent(name(app)).appendingPathComponent(name(project))
    }

    func path(_ name: String) -> URL {
        folder.appendingPathComponent(name)
    }

    /// Creates the folder: not part of backups, which would give a second phone the same visitor, and readable while the
    /// phone is locked, so that uploads in the background can finish.
    func prepare() {
        guard !isPrepared else { return }
        isPrepared = true
        var attributes: [FileAttributeKey: Any]?
        #if os(iOS)
        attributes = [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
        #endif
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: attributes)
        var url = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
    }

    func load<Value: Decodable>(_ type: Value.Type, from name: String) -> Loaded<Value> {
        do {
            let data = try Data(contentsOf: path(name))
            return (try? JSONDecoder().decode(type, from: data)).map { .value($0) } ?? .missing
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return .missing
        } catch {
            return .locked
        }
    }

    func save<Value: Encodable>(_ value: Value, as name: String) {
        prepare()
        try? JSONEncoder().encode(value).write(to: path(name), options: .atomic)
    }

    func remove(_ name: String) {
        try? FileManager.default.removeItem(at: path(name))
    }

    func removeAll() {
        try? FileManager.default.removeItem(at: folder)
        isPrepared = false
    }
}
