import Foundation

/// Writes the events and frames of a recording, see docs/replay-format.md. A screen is one picture in a fixed document;
/// node 5 is the picture.
enum Replay {
    /// The first picture of a screen.
    static func snapshot(url: String, width: Int, height: Int, image: String, ms: Int64) -> [String] {
        var href = ""
        JSON.quote(url, to: &href)
        let style = "display:block;width:\(width)px;height:\(height)px"
        return [
            "{\"type\":1,\"timestamp\":\(ms),\"data\":{\"v\":1,\"href\":\(href),\"width\":\(width),\"height\":\(height)}}",
            "{\"type\":2,\"timestamp\":\(ms),\"data\":{\"scroll\":[0,0],\"node\":{\"id\":1,\"t\":9,\"c\":["
                + "{\"id\":2,\"t\":1,\"g\":\"html\",\"a\":{},\"c\":["
                + "{\"id\":3,\"t\":1,\"g\":\"head\",\"a\":{},\"c\":[]},"
                + "{\"id\":4,\"t\":1,\"g\":\"body\",\"a\":{\"style\":\"margin:0;background:#000\"},\"c\":["
                + "{\"id\":5,\"t\":1,\"g\":\"img\",\"a\":{\"src\":\"\(image)\",\"style\":\"\(style)\"},\"c\":[]}]}]}]}}}",
        ]
    }

    /// The next picture of the same screen.
    static func swap(image: String, ms: Int64) -> String {
        "{\"type\":3,\"timestamp\":\(ms),\"data\":{\"r\":[],\"a\":[],\"t\":[],\"at\":[{\"id\":5,\"k\":\"src\",\"v\":\"\(image)\"}]}}"
    }

    static func tap(x: Int, y: Int, ms: Int64) -> String {
        "{\"type\":5,\"timestamp\":\(ms),\"data\":{\"id\":5,\"x\":\(x),\"y\":\(y)}}"
    }

    static func drag(_ points: [DragPoint], ms: Int64) -> String {
        let list = points.map { "[\($0.x),\($0.y),\($0.after)]" }.joined(separator: ",")
        return "{\"type\":4,\"timestamp\":\(ms),\"data\":{\"p\":[\(list)]}}"
    }

    /// `[u32 number][u32 length][payload]`, big-endian. The high bit of the number marks a payload that is not compressed.
    static func frame(_ number: UInt32, events: [String]) -> Data {
        let json = Data("[\(events.joined(separator: ","))]".utf8)
        let packed = Gzip.compress(json)
        let payload = packed ?? json
        var frame = Data(capacity: payload.count + 8)
        for value in [packed == nil ? number | 0x8000_0000 : number, UInt32(payload.count)] {
            withUnsafeBytes(of: value.bigEndian) { frame.append(contentsOf: $0) }
        }
        frame.append(payload)
        return frame
    }
}

/// Where a finger was, `after` milliseconds from the start of the drag.
struct DragPoint: Equatable {
    let x, y, after: Int
}
