import InsightFlow
import SwiftUI

/// SwiftUI: a screen names itself.
struct ProductView: View {
    let drink: Drink
    @State private var inCart = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Image(systemName: "cup.and.saucer.fill")
                    .font(.system(size: 90))
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity, minHeight: 200)
                    .background(LinearGradient(colors: [Color(drink.color), .orange], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .cornerRadius(20)
                Text(drink.name).font(.largeTitle.bold())
                Text(drink.price).font(.title2)
                Text("Slow dripped through a brass filter, with hot milk on the side.").foregroundColor(.secondary)
                Text("In cart: \(inCart)").accessibilityIdentifier("in-cart")
                Button { inCart += 1 } label: { Text("Add to cart").frame(maxWidth: .infinity) }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("add-to-cart")
                Button("Size guide") {}
                    .accessibilityIdentifier("size-guide")
            }
            .controlSize(.large)
            .padding(20)
        }
        .navigationTitle("Product")
        .navigationBarTitleDisplayMode(.inline)
        .insightFlowScreen("Product")
    }
}
