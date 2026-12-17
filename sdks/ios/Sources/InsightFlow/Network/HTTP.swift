import Foundation

/// What came back from an upload.
enum Reply {
    case answer(status: Int, body: Data)
    /// No network, no server, or no answer in time.
    case nothing
}

/// Posts to the server. Anything with this shape can stand in for it in tests.
typealias Post = (_ body: Data, _ reply: @escaping (Reply) -> Void) -> Void

enum HTTP {
    static func post(to host: URL) -> Post {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.urlCache = nil
        configuration.timeoutIntervalForRequest = 15
        configuration.timeoutIntervalForResource = 60
        let session = URLSession(configuration: configuration)
        let url = host.appendingPathComponent("i")
        return { body, reply in
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.setValue("text/plain", forHTTPHeaderField: "Content-Type")
            session.uploadTask(with: request, from: body) { data, response, _ in
                if let response = response as? HTTPURLResponse {
                    reply(.answer(status: response.statusCode, body: data ?? Data()))
                } else {
                    reply(.nothing)
                }
            }.resume()
        }
    }

    /// "https://example.com" from what a developer may have typed; nil when there is no host in it.
    static func host(_ text: String) -> URL? {
        var address = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while address.hasSuffix("/") { address.removeLast() }
        if !address.contains("://") { address = "https://" + address }
        guard let url = URL(string: address), url.host?.isEmpty == false, ["http", "https"].contains(url.scheme ?? "") else { return nil }
        return url
    }
}
