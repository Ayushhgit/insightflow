import Foundation

/// Replay frames that wait for their upload: one file each, so that they survive a crash and take no memory.
final class FrameStore {
    /// Offline for long, recording pauses here; events go on.
    static let maxBytes = 4 * 1024 * 1024

    struct Frame: Equatable {
        let session: String
        let number: UInt32
        let bytes: Int

        /// Sorts like the recording, and tells the size without asking the file system.
        fileprivate var name: String {
            "\(session)~\(String(format: "%010u", number))~\(bytes)"
        }

        fileprivate init?(name: String) {
            let parts = name.split(separator: "~")
            guard parts.count == 3, let number = UInt32(parts[1]), let bytes = Int(parts[2]) else { return nil }
            self.init(session: String(parts[0]), number: number, bytes: bytes)
        }

        init(session: String, number: UInt32, bytes: Int) {
            self.session = session
            self.number = number
            self.bytes = bytes
        }
    }

    private let storage: Storage
    private var folder: URL { storage.path("frames") }
    private var isPrepared = false
    private(set) var frames: [Frame] = []
    private var total = 0

    init(storage: Storage) {
        self.storage = storage
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        frames = names.sorted().compactMap(Frame.init(name:))
        total = frames.reduce(0) { $0 + $1.bytes }
    }

    var isFull: Bool { total >= FrameStore.maxBytes }

    func add(_ data: Data, session: String, number: UInt32) -> Bool {
        guard total + data.count <= FrameStore.maxBytes else { return false }
        if !isPrepared {
            isPrepared = true
            storage.prepare()
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        }
        let frame = Frame(session: session, number: number, bytes: data.count)
        do {
            try data.write(to: folder.appendingPathComponent(frame.name))
        } catch {
            return false
        }
        frames.append(frame)
        total += data.count
        return true
    }

    /// The content of a frame; nil when it was not written completely.
    func data(of frame: Frame) -> Data? {
        let data = try? Data(contentsOf: folder.appendingPathComponent(frame.name))
        return data?.count == frame.bytes ? data : nil
    }

    func remove(_ sent: [Frame]) {
        for frame in sent {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(frame.name))
            guard let i = frames.firstIndex(of: frame) else { continue }
            frames.remove(at: i)
            total -= frame.bytes
        }
    }

    func removeAll() {
        remove(frames)
    }
}
