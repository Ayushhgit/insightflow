import CoreGraphics
import Foundation
import ImageIO

/// A drawn screen. Private parts are covered before anything else gets to see it.
final class ScreenPicture {
    /// Wide enough to read, small enough to send.
    static let maxWidth: CGFloat = 480
    private static let quality = 0.5

    /// Size of the window in points.
    let width, height: Int
    /// Draws in points, with the origin at the top left.
    let context: CGContext

    init?(size: CGSize) {
        guard size.width >= 1, size.height >= 1, size.width < 10_000, size.height < 10_000,
              let colors = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        let scale = min(1, ScreenPicture.maxWidth / size.width)
        let columns = Int((size.width * scale).rounded()), rows = Int((size.height * scale).rounded())
        guard columns > 0, rows > 0, let context = CGContext(
            data: nil, width: columns, height: rows, bitsPerComponent: 8, bytesPerRow: 0, space: colors,
            bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        ) else { return nil }
        context.translateBy(x: 0, y: CGFloat(rows))
        context.scaleBy(x: CGFloat(columns) / size.width, y: -CGFloat(rows) / size.height)
        self.context = context
        width = Int(size.width.rounded())
        height = Int(size.height.rounded())
    }

    /// Tells two pictures apart.
    var checksum: UInt {
        guard let pixels = context.data else { return 0 }
        return Gzip.checksum(UnsafeRawBufferPointer(start: pixels, count: context.bytesPerRow * context.height))
    }

    /// "data:image/jpeg;base64,...", ready for the recording.
    func encoded() -> String? {
        let data = NSMutableData()
        guard let image = context.makeImage(),
              let file = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(file, image, [kCGImageDestinationLossyCompressionQuality: ScreenPicture.quality] as CFDictionary)
        guard CGImageDestinationFinalize(file) else { return nil }
        return "data:image/jpeg;base64," + (data as Data).base64EncodedString()
    }
}
