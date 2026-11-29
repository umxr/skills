import Foundation
import Observation

@MainActor
@Observable
final class Session {
    private(set) var station: Station?
    private(set) var isRestored = false

    /// Loads the saved station and its next tides. Usually ~300 ms, slower on a bad connection.
    func restore() async {
        defer { isRestored = true }
        let name = UserDefaults.standard.string(forKey: "station") ?? "Whitby"
        do {
            station = try await TideService.shared.station(named: name)
        } catch {
            station = nil
        }
    }
}

struct Station: Equatable {
    let name: String
    let nextHigh: Date
    let nextLow: Date
}

actor TideService {
    static let shared = TideService()

    func station(named name: String) async throws -> Station {
        try await Task.sleep(for: .milliseconds(300))
        return Station(
            name: name,
            nextHigh: .now.addingTimeInterval(3 * 3600),
            nextLow: .now.addingTimeInterval(9 * 3600)
        )
    }
}
