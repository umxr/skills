import SwiftUI

@main
struct TidewellApp: App {
    @State private var session = Session()

    var body: some Scene {
        WindowGroup {
            HomeView()
                .environment(session)
                .task { await session.restore() }
        }
    }
}
