/// One event, encoded for the wire, with what the upload has to know about it.
struct Event: Equatable {
    let visitor: Visitor
    let session: String
    let ms: Int64
    let json: String
}
