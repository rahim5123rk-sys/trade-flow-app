import WidgetKit
import SwiftUI

// The next job.
//
// Read at arm's length, in daylight, often through a windscreen. That shapes
// everything: the relative time is the hero because "09:00" makes you do
// arithmetic mid-morning and "in 25 min" does not, the type is large and
// tabular, and there is no decoration competing with the three facts that
// matter — when, who, where.
//
// Colour comes from the system container rather than a painted rectangle, so
// iOS 26's glass treatment, dark mode and the tinted home screen all work
// without being reimplemented here.

struct NextJobEntry: TimelineEntry {
  let date: Date
  let snapshot: Snapshot
}

struct NextJobProvider: TimelineProvider {
  func placeholder(in context: Context) -> NextJobEntry {
    NextJobEntry(date: Date(), snapshot: .placeholder)
  }

  func getSnapshot(in context: Context, completion: @escaping (NextJobEntry) -> Void) {
    completion(NextJobEntry(
      date: Date(),
      snapshot: context.isPreview ? .placeholder : Snapshot.load()
    ))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<NextJobEntry>) -> Void) {
    let entry = NextJobEntry(date: Date(), snapshot: Snapshot.load())
    // Refreshed every quarter of an hour. The relative label is computed by
    // the app when it writes, so this is how often "in 25 min" stops being a
    // lie — often enough to be useful, rare enough that iOS keeps granting it.
    let next = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date()
    completion(Timeline(entries: [entry], policy: .after(next)))
  }
}

// MARK: - Pieces

private struct Eyebrow: View {
  let text: String
  var body: some View {
    Text(text.uppercased())
      .font(.system(size: 10, weight: .bold, design: .rounded))
      .tracking(0.8)
      .foregroundStyle(.secondary)
  }
}

private struct Hero: View {
  let value: String
  var body: some View {
    Text(value)
      .font(.system(size: 22, weight: .bold, design: .rounded))
      .monospacedDigit()
      .foregroundStyle(Color("WidgetAccent"))
      .minimumScaleFactor(0.7)
      .lineLimit(1)
  }
}

private struct NothingBooked: View {
  let snapshot: Snapshot
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Image(systemName: "checkmark.circle.fill")
        .font(.system(size: 18))
        .foregroundStyle(Color("WidgetAccent"))
      Text(snapshot.emptyMessage)
        .font(.system(size: 15, weight: .semibold))
      Text(snapshot.emptyDetail)
        .font(.system(size: 12))
        .foregroundStyle(.secondary)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }
}

// MARK: - Sizes

struct NextJobSmall: View {
  let job: NextJob
  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      Eyebrow(text: job.today ? "Next job" : "Next")
      Hero(value: job.relative)
      Spacer(minLength: 2)
      Text(job.customer)
        .font(.system(size: 14, weight: .semibold))
        .lineLimit(1)
      if !job.address.isEmpty {
        Text(job.address)
          .font(.system(size: 11))
          .foregroundStyle(.secondary)
          .lineLimit(2)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }
}

struct NextJobMedium: View {
  let snapshot: Snapshot
  let job: NextJob

  var body: some View {
    HStack(alignment: .top, spacing: 14) {
      VStack(alignment: .leading, spacing: 2) {
        Eyebrow(text: job.today ? "Next job" : "Next")
        Hero(value: job.relative)
        Text(job.time)
          .font(.system(size: 12, weight: .medium))
          .monospacedDigit()
          .foregroundStyle(.secondary)
      }
      .frame(width: 96, alignment: .leading)

      VStack(alignment: .leading, spacing: 3) {
        Text(job.customer)
          .font(.system(size: 15, weight: .semibold))
          .lineLimit(1)
        Text(job.title)
          .font(.system(size: 12))
          .foregroundStyle(.secondary)
          .lineLimit(1)
        if !job.address.isEmpty {
          Label(job.address, systemImage: "location.fill")
            .font(.system(size: 11))
            .foregroundStyle(.secondary)
            .lineLimit(2)
        }
        Spacer(minLength: 0)
        if snapshot.remainingToday > 1 {
          Text("then \(snapshot.remainingToday - 1) more today")
            .font(.system(size: 10, weight: .medium))
            .foregroundStyle(.tertiary)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .frame(maxHeight: .infinity, alignment: .top)
  }
}

struct NextJobLarge: View {
  let snapshot: Snapshot
  let job: NextJob

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline) {
        Eyebrow(text: job.today ? "Next job" : "Next job")
        Spacer()
        Text(job.time)
          .font(.system(size: 13, weight: .semibold))
          .monospacedDigit()
          .foregroundStyle(.secondary)
      }

      Text(job.relative)
        .font(.system(size: 34, weight: .bold, design: .rounded))
        .monospacedDigit()
        .foregroundStyle(Color("WidgetAccent"))
        .minimumScaleFactor(0.6)
        .lineLimit(1)

      Divider()

      VStack(alignment: .leading, spacing: 6) {
        // Tap-to-call. "Running ten minutes behind" is the most common call an
        // engineer makes, and it is otherwise four taps into the app.
        if !job.phone.isEmpty {
          Link(destination: URL(string: "tel://\(job.phone.filter { !$0.isWhitespace })")!) {
            Label(job.customer, systemImage: "phone.fill")
              .font(.system(size: 16, weight: .semibold))
              .lineLimit(1)
          }
        } else {
          Text(job.customer)
            .font(.system(size: 16, weight: .semibold))
            .lineLimit(1)
        }

        Text(job.title)
          .font(.system(size: 13))
          .foregroundStyle(.secondary)
          .lineLimit(2)

        if !job.mapsQuery.isEmpty {
          let query = job.mapsQuery.addingPercentEncoding(
            withAllowedCharacters: .urlQueryAllowed) ?? ""
          Link(destination: URL(string: "maps://?q=\(query)")!) {
            Label(job.address.isEmpty ? job.mapsQuery : job.address,
                  systemImage: "location.fill")
              .font(.system(size: 13))
              .lineLimit(2)
          }
        }
      }

      Spacer(minLength: 0)

      if snapshot.remainingToday > 1 {
        Text("then \(snapshot.remainingToday - 1) more today")
          .font(.system(size: 11, weight: .medium))
          .foregroundStyle(.tertiary)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }
}

// MARK: - Lock Screen
//
// Accessory families render tinted and desaturated, so these carry no colour
// and lean on shape and legibility instead.

struct NextJobInline: View {
  let snapshot: Snapshot
  var body: some View {
    if let job = snapshot.nextJob {
      Text("\(job.time) · \(job.customer)")
    } else {
      Text(snapshot.emptyMessage)
    }
  }
}

struct NextJobCircular: View {
  let snapshot: Snapshot
  var body: some View {
    Gauge(value: Double(min(snapshot.remainingToday, 8)), in: 0...8) {
      Image(systemName: "wrench.adjustable.fill")
    } currentValueLabel: {
      Text("\(snapshot.remainingToday)")
        .font(.system(size: 16, weight: .bold, design: .rounded))
    }
    .gaugeStyle(.accessoryCircular)
  }
}

struct NextJobRectangular: View {
  let snapshot: Snapshot
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      if let job = snapshot.nextJob {
        Text(job.relative)
          .font(.system(size: 13, weight: .bold, design: .rounded))
          .widgetAccentable()
        Text(job.customer).font(.system(size: 12)).lineLimit(1)
        if !job.address.isEmpty {
          Text(job.address).font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1)
        }
      } else {
        Text(snapshot.emptyMessage).font(.system(size: 13, weight: .semibold))
        Text(snapshot.emptyDetail).font(.system(size: 11)).foregroundStyle(.secondary)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

// MARK: - Entry

struct NextJobWidgetView: View {
  @Environment(\.widgetFamily) var family
  let entry: NextJobEntry

  var body: some View {
    Group {
      switch family {
      case .accessoryInline:      NextJobInline(snapshot: entry.snapshot)
      case .accessoryCircular:    NextJobCircular(snapshot: entry.snapshot)
      case .accessoryRectangular: NextJobRectangular(snapshot: entry.snapshot)
      default:
        if let job = entry.snapshot.nextJob {
          switch family {
          case .systemSmall:  NextJobSmall(job: job)
          case .systemLarge:  NextJobLarge(snapshot: entry.snapshot, job: job)
          default:            NextJobMedium(snapshot: entry.snapshot, job: job)
          }
        } else {
          NothingBooked(snapshot: entry.snapshot)
        }
      }
    }
    // The system container, not a painted rectangle: this is what gives the
    // glass treatment, dark mode and the tinted home screen for free.
    .containerBackground(.fill.tertiary, for: .widget)
    .widgetURL(URL(string: entry.snapshot.nextJob.map {
      "gaspilot://jobs/\($0.id)"
    } ?? "gaspilot://calendar"))
  }
}

struct NextJobWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "NextJobWidget", provider: NextJobProvider()) { entry in
      NextJobWidgetView(entry: entry)
    }
    .configurationDisplayName("Next job")
    .description("Where you're going next, and when to leave.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge,
      .accessoryInline, .accessoryCircular, .accessoryRectangular,
    ])
  }
}
