import SwiftUI

struct HomeView: View {
    @Environment(Session.self) private var session

    var body: some View {
        ZStack {
            Color("Sand").ignoresSafeArea()

            VStack(alignment: .leading, spacing: 24) {
                HStack(spacing: 10) {
                    Image("BrandMark")
                        .resizable()
                        .scaledToFit()
                        .frame(height: 28)
                    Text("Tidewell")
                        .font(.title2.weight(.semibold))
                    Spacer()
                }

                if let station = session.station {
                    TideCard(station: station)
                } else if session.isRestored {
                    ContentUnavailableView("No station", systemImage: "water.waves")
                } else {
                    ProgressView()
                        .frame(maxWidth: .infinity)
                }

                Spacer()
            }
            .padding(20)
        }
    }
}

private struct TideCard: View {
    let station: Station

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(station.name)
                .font(.headline)
            LabeledContent("High tide", value: station.nextHigh.formatted(date: .omitted, time: .shortened))
            LabeledContent("Low tide", value: station.nextLow.formatted(date: .omitted, time: .shortened))
        }
        .padding(16)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 16))
    }
}
