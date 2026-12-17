import InsightFlow
import SwiftUI

/// The smallest app there is: SwiftUI only, with the project key and the address of the server in Info.plist.
@main
struct ShopApp: App {
    init() {
        InsightFlow.start()
    }

    var body: some Scene {
        WindowGroup {
            NavigationView {
                NavigationLink("Filter coffee") {
                    Text("₹180").insightFlowScreen("Product")
                }
                .insightFlowScreen("Home")
            }
            .navigationViewStyle(.stack)
        }
    }
}
