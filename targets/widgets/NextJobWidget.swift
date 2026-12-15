import WidgetKit
import SwiftUI

// The next job.
//
// Read at arm's length, in daylight, often through a windscreen. That shapes
// everything: the relative time is the hero because "09:00" makes you do
// arithmetic mid-morning and "in 25 min" does not, the type is large, and
// nothing decorative competes with the three facts that matter — when, who,
// where.
//
// "Next" is not "today". If nothing is left today the widget rolls forward and
// dates it: "tomorrow 08:00", "Mon 21 Dec". A blank widget at four in the
// afternoon is wasted space.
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
      .font(.clash(10))
      .tracking(1.0)
      .foregroundStyle(.secondary)
  }
}

/// The relative time. Changes only on a timeline reload, never per second, so
/// Clash's proportional digits cost nothing here.
private struct Hero: View {
  let value: String
  var size: CGFloat = 24
  var body: some View {
    Text(value)
      .font(.clash(size))
      .foregroundStyle(Color("WidgetAccent"))
      .minimumScaleFactor(0.6)
      .lineLimit(1)
  }
}

private struct NothingBooked: View {
  let snapshot: Snapshot
  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack(alignment: .top) {
        Image(systemName: "checkmark.circle.fill")
          .font(.system(size: 20))
          .foregroundStyle(Color("WidgetAccent"))
        Spacer(minLength: 4)
        Mark(height: 14)
      }
      Text(snapshot.emptyMessage)
        .font(.clash(16))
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
      HStack(alignment: .top) {
        Eyebrow(text: job.today ? "Next job" : "Next")
        Spacer(minLength: 4)
        Mark(height: 14)
      }
      Hero(value: job.relative, size: 25)
      // No Spacer here. It pushed the name to the bottom edge and left a hole
      // in the middle of a tile that is already short of room.
      Text(job.customer)
        .font(.clash(15))
        .lineLimit(1)
      // What the job actually is. The medium and large sizes always showed
      // this; the small one did not, which made it the one size that told you
      // where to go without telling you what for.
      if !job.title.isEmpty {
        Text(job.title)
          .font(.system(size: 11, weight: .medium))
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
      if !job.address.isEmpty {
        Text(job.address)
          .font(.system(size: 11))
          .foregroundStyle(.tertiary)
          .lineLimit(job.title.isEmpty ? 2 : 1)
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct NextJobMedium: View {
  let snapshot: Snapshot
  let job: NextJob

  var body: some View {
    // Full width, not a narrow column beside the detail. The hero used to sit
    // in a fixed 106pt frame, which "Tomorrow 10:00" does not fit in at any
    // legible size — it truncated to "tomorrow…", losing the one fact the
    // widget exists to carry.
    VStack(alignment: .leading, spacing: 5) {
      HStack(alignment: .firstTextBaseline) {
        Eyebrow(text: job.today ? "Next job" : "Next")
        Spacer()
        // Only when the hero is not already saying it.
        if !job.relativeIncludesTime {
          Text(job.time)
            .font(.ticking(12, weight: .semibold))
            .monospacedDigit()
            .foregroundStyle(.secondary)
        }
        Mark(height: 14)
      }

      Hero(value: job.relative, size: 28)

      Text(job.customer)
        .font(.clash(16))
        .lineLimit(1)

      if !job.title.isEmpty {
        Text(job.title)
          .font(.system(size: 12))
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }

      if !job.address.isEmpty {
        Label(job.address, systemImage: "location.fill")
          .font(.system(size: 11))
          .foregroundStyle(.tertiary)
          .lineLimit(1)
      }

      Spacer(minLength: 0)

      if snapshot.remainingToday > 1 {
        Text("then \(snapshot.remainingToday - 1) more today")
          .font(.system(size: 10.5, weight: .medium))
          .foregroundStyle(.tertiary)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

/// One line of the run behind the hero, on the large widget.
private struct UpcomingRow: View {
  let job: NextJob

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 10) {
      Text(job.time)
        .font(.ticking(13, weight: .semibold))
        .monospacedDigit()
        .foregroundStyle(Color("WidgetAccent"))
        .frame(width: 46, alignment: .leading)

      VStack(alignment: .leading, spacing: 1) {
        Text(job.customer)
          .font(.system(size: 13, weight: .semibold))
          .lineLimit(1)
        if !job.title.isEmpty {
          Text(job.title)
            .font(.system(size: 11))
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }
      }

      Spacer(minLength: 0)

      if !job.today {
        Text(job.relative)
          .font(.system(size: 10, weight: .medium))
          .foregroundStyle(.tertiary)
          .lineLimit(1)
      }
    }
  }
}

struct NextJobLarge: View {
  let snapshot: Snapshot
  let job: NextJob

  var body: some View {
    // The large widget used to show exactly what the medium one does, in
    // bigger type, with two thirds of the tile empty underneath. The run of
    // jobs behind the hero is the only thing this size can offer that the
    // medium cannot, so that is what fills it.
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline) {
        Eyebrow(text: job.today ? "Next job" : "Next")
        Spacer()
        if !job.relativeIncludesTime {
          Text(job.time)
            .font(.ticking(13, weight: .semibold))
            .monospacedDigit()
            .foregroundStyle(.secondary)
        }
        Mark(height: 17)
      }

      Text(job.relative)
        .font(.clash(36))
        .foregroundStyle(Color("WidgetAccent"))
        .minimumScaleFactor(0.5)
        .lineLimit(1)

      Divider()

      VStack(alignment: .leading, spacing: 7) {
        // Tap-to-call. "Running ten minutes behind" is the most common call an
        // engineer makes, and it is otherwise four taps into the app.
        if !job.phone.isEmpty {
          Link(destination: URL(string: "tel://\(job.phone.filter { !$0.isWhitespace })")!) {
            Label(job.customer, systemImage: "phone.fill")
              .font(.clash(18))
              .lineLimit(1)
          }
        } else {
          Text(job.customer)
            .font(.clash(18))
            .lineLimit(1)
        }

        if !job.title.isEmpty {
          Text(job.title)
            .font(.system(size: 13))
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }

        if !job.mapsQuery.isEmpty {
          let query = job.mapsQuery.addingPercentEncoding(
            withAllowedCharacters: .urlQueryAllowed) ?? ""
          Link(destination: URL(string: "maps://?q=\(query)")!) {
            Label(job.address.isEmpty ? job.mapsQuery : job.address,
                  systemImage: "location.fill")
              .font(.system(size: 12.5))
              .lineLimit(2)
          }
        }
      }

      if !snapshot.upcoming.isEmpty {
        Divider()
          .padding(.top, 2)
        Text("Then")
          .font(.clash(10))
          .tracking(1.0)
          .foregroundStyle(.secondary)

        VStack(alignment: .leading, spacing: 8) {
          ForEach(snapshot.upcoming.prefix(4), id: \.id) { next in
            UpcomingRow(job: next)
          }
        }
      }

      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

// MARK: - Lock Screen
//
// Accessory families render tinted and desaturated, so these carry no colour
// and no mark — a gradient droplet would arrive as an unrecognisable white
// blob. System fonts only: legibility through a tint filter is the entire job
// of a Lock Screen widget.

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
    VStack(spacing: 0) {
      Image(systemName: "wrench.adjustable.fill")
        .font(.system(size: 11, weight: .semibold))
      Text(label)
        .font(.system(size: 15, weight: .bold, design: .rounded))
        .monospacedDigit()
        .minimumScaleFactor(0.6)
        .lineLimit(1)
    }
  }

  /// What a circle this small can usefully say.
  ///
  /// It used to show a count of jobs left today, which read as a bare number
  /// beside a spanner — "3" of what? — and on a finished day it read "0",
  /// which is worse than blank: the widget is called Next job, and a zero in
  /// it suggests there is no next job even when tomorrow is booked.
  ///
  /// So it shows the one thing a glance wants: when. The clock time if that
  /// is today, the weekday if it is not, and a dash when there is genuinely
  /// nothing on.
  private var label: String {
    guard let job = snapshot.nextJob else { return "—" }
    if job.today { return job.time }
    // "tomorrow 08:00" and "Mon 21 Dec" both start with the word that matters.
    let first = job.relative.split(separator: " ").first.map(String.init) ?? job.time
    return first == "tomorrow" ? "Tmrw" : first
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
    .description("Where you're going next, and when.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge,
      .accessoryInline, .accessoryCircular, .accessoryRectangular,
    ])
  }
}
