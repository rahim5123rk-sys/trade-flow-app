import WidgetKit
import SwiftUI

// Start a certificate.
//
// Pure launcher — no data, no App Group read, no timeline worth refreshing.
// That is deliberate: it was the one widget that could be built without any of
// the snapshot plumbing, and it is the action an engineer performs most.
//
// Opens the certificate menu rather than one particular form. The adaptive
// version that guessed your usual form was tempting and wrong for the same
// reason the Quick Actions row is not reordered: a home screen is operated by
// thumb position and muscle memory, and a button that does something different
// depending on last week's work is a button you stop trusting.

struct NewCertificateEntry: TimelineEntry {
  let date: Date
}

struct NewCertificateProvider: TimelineProvider {
  func placeholder(in context: Context) -> NewCertificateEntry {
    NewCertificateEntry(date: Date())
  }

  func getSnapshot(in context: Context, completion: @escaping (NewCertificateEntry) -> Void) {
    completion(NewCertificateEntry(date: Date()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<NewCertificateEntry>) -> Void) {
    // Nothing changes, so never ask to be woken again.
    completion(Timeline(entries: [NewCertificateEntry(date: Date())], policy: .never))
  }
}

private struct Action: View {
  let title: String
  let systemImage: String
  let url: String
  var body: some View {
    Link(destination: URL(string: url)!) {
      VStack(spacing: 5) {
        Image(systemName: systemImage)
          .font(.system(size: 19, weight: .semibold))
          .foregroundStyle(Color("WidgetAccent"))
        Text(title)
          .font(.clash(11))
          .multilineTextAlignment(.center)
          .lineLimit(2)
          .minimumScaleFactor(0.8)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(.fill.quaternary, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
  }
}

struct NewCertificateWidgetView: View {
  @Environment(\.widgetFamily) var family
  let entry: NewCertificateEntry

  var body: some View {
    Group {
      if family == .systemMedium {
        // Four targets, still uncluttered. The things an engineer starts from
        // nothing, in the order they happen on a job.
        HStack(spacing: 8) {
          Action(title: "Certificate", systemImage: "shield.checkered",
                 url: "gaspilot://forms")
          Action(title: "Job", systemImage: "calendar.badge.plus",
                 url: "gaspilot://jobs/create")
          Action(title: "Invoice", systemImage: "doc.text",
                 url: "gaspilot://invoice")
          Action(title: "Quote", systemImage: "doc.plaintext",
                 url: "gaspilot://quote")
        }
      } else {
        VStack(spacing: 8) {
          Image(systemName: "shield.checkered")
            .font(.system(size: 30, weight: .semibold))
            .foregroundStyle(Color("WidgetAccent"))
          Text("New certificate")
            .font(.clash(15))
            .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay(alignment: .topTrailing) { Mark(height: 14) }
      }
    }
    .containerBackground(.fill.tertiary, for: .widget)
    // Only the small size links as a whole; the medium one has its own
    // per-button links, and a widgetURL would swallow them.
    .widgetURL(family == .systemMedium ? nil : URL(string: "gaspilot://forms"))
  }
}

struct NewCertificateWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "NewCertificateWidget", provider: NewCertificateProvider()) { entry in
      NewCertificateWidgetView(entry: entry)
    }
    .configurationDisplayName("Start something")
    .description("Jump straight into a new certificate, job, invoice or quote.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}
