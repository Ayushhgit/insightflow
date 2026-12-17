import Foundation
import Network

/// Receives uploads, for checks that need no dashboard.
final class SmallServer {
    private let listener: NWListener
    private let queue = DispatchQueue(label: "server")
    private var received: [[String: Any]] = []
    private var isDown = false

    init(port: NWEndpoint.Port = .any) throws {
        listener = try NWListener(using: .tcp, on: port)
        listener.newConnectionHandler = { [weak self] connection in
            guard let self = self else { return }
            connection.start(queue: self.queue)
            self.read(from: connection, Data())
        }
        let ready = DispatchSemaphore(value: 0)
        listener.stateUpdateHandler = { if case .ready = $0 { ready.signal() } }
        listener.start(queue: queue)
        _ = ready.wait(timeout: .now() + 10)
    }

    deinit {
        listener.cancel()
    }

    var address: String { "http://localhost:\(listener.port?.rawValue ?? 0)" }

    /// Everything that arrived so far, oldest first.
    var events: [[String: Any]] {
        queue.sync { received.flatMap { $0["e"] as? [[String: Any]] ?? [] } }
    }

    /// Answers 503 to everything, as a server in trouble would.
    func setDown(_ isDown: Bool) {
        queue.sync { self.isDown = isDown }
    }

    private func read(from connection: NWConnection, _ before: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 1 << 20) { [weak self] data, _, isComplete, error in
            guard let self = self else { return }
            var request = before + (data ?? Data())
            if let end = request.range(of: Data("\r\n\r\n".utf8)), let length = SmallServer.length(request[..<end.lowerBound]), request.count >= end.upperBound + length {
                let status = self.take(request[end.upperBound..<(end.upperBound + length)])
                let body = "{\"ok\":1,\"accepted\":1,\"config\":{}}"
                let answer = "HTTP/1.1 \(status)\r\nContent-Type: application/json\r\nContent-Length: \(body.utf8.count)\r\n\r\n\(body)"
                connection.send(content: Data(answer.utf8), completion: .contentProcessed { _ in })
                request = Data(request[(end.upperBound + length)...])
            }
            if isComplete || error != nil { connection.cancel() } else { self.read(from: connection, request) }
        }
    }

    private static func length(_ head: Data) -> Int? {
        let lines = String(decoding: head, as: UTF8.self).lowercased().components(separatedBy: "\r\n")
        return lines.first { $0.hasPrefix("content-length:") }.flatMap { Int($0.dropFirst(15).trimmingCharacters(in: .whitespaces)) }
    }

    private func take(_ body: Data) -> String {
        if isDown { return "503 Service Unavailable" }
        let head = body.prefix { $0 != 10 }
        if let upload = (try? JSONSerialization.jsonObject(with: Data(head))) as? [String: Any] { received.append(upload) }
        return "200 OK"
    }
}
