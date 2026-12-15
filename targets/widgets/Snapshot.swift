import Foundation

// Reading what the app left for us.
//
// The app writes this blob into the shared App Group container whenever it
// refreshes. The widget never calls the network: it wakes without a session
// and with seconds of budget, so the shared file is the entire data path.
//
// Decoding is deliberately forgiving, and that takes writing out by hand:
// Swift's synthesized Decodable ignores property defaults and throws on a
// missing key, so a single renamed field in a later app version would make the
// whole snapshot unreadable and every widget read "Nothing booked". The
// decodeIfPresent below is what actually delivers the forgiveness.

let appGroup = "group.com.reezy95.gaspilot"
let snapshotKey = "widget.snapshot.v1"

struct NextJob: Codable {
  var id: String = ""
  var time: String = ""
  var relative: String = ""
  var today: Bool = true
  var customer: String = ""
  var phone: String = ""
  var address: String = ""
  var mapsQuery: String = ""
  var title: String = ""
  /// Whether `relative` already contains `time`. See the TypeScript side.
  var relativeIncludesTime: Bool = false

  init(
    id: String = "", time: String = "", relative: String = "", today: Bool = true,
    customer: String = "", phone: String = "", address: String = "",
    mapsQuery: String = "", title: String = "",
    relativeIncludesTime: Bool = false
  ) {
    self.id = id
    self.time = time
    self.relative = relative
    self.today = today
    self.customer = customer
    self.phone = phone
    self.address = address
    self.mapsQuery = mapsQuery
    self.title = title
    self.relativeIncludesTime = relativeIncludesTime
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decodeIfPresent(String.self, forKey: .id) ?? ""
    time = try c.decodeIfPresent(String.self, forKey: .time) ?? ""
    relative = try c.decodeIfPresent(String.self, forKey: .relative) ?? ""
    today = try c.decodeIfPresent(Bool.self, forKey: .today) ?? true
    customer = try c.decodeIfPresent(String.self, forKey: .customer) ?? ""
    phone = try c.decodeIfPresent(String.self, forKey: .phone) ?? ""
    address = try c.decodeIfPresent(String.self, forKey: .address) ?? ""
    mapsQuery = try c.decodeIfPresent(String.self, forKey: .mapsQuery) ?? ""
    title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
    relativeIncludesTime =
      try c.decodeIfPresent(Bool.self, forKey: .relativeIncludesTime) ?? false
  }
}

struct Snapshot: Codable {
  var version: Int = 1
  var generatedAt: Double = 0
  var nextJob: NextJob?
  /// The run behind the hero. Only the large family has room for it.
  var upcoming: [NextJob] = []
  var remainingToday: Int = 0
  var emptyReason: String?

  init(
    version: Int = 1, generatedAt: Double = 0, nextJob: NextJob? = nil,
    upcoming: [NextJob] = [], remainingToday: Int = 0, emptyReason: String? = nil
  ) {
    self.version = version
    self.generatedAt = generatedAt
    self.nextJob = nextJob
    self.upcoming = upcoming
    self.remainingToday = remainingToday
    self.emptyReason = emptyReason
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    version = try c.decodeIfPresent(Int.self, forKey: .version) ?? 1
    generatedAt = try c.decodeIfPresent(Double.self, forKey: .generatedAt) ?? 0
    nextJob = try c.decodeIfPresent(NextJob.self, forKey: .nextJob)
    upcoming = try c.decodeIfPresent([NextJob].self, forKey: .upcoming) ?? []
    remainingToday = try c.decodeIfPresent(Int.self, forKey: .remainingToday) ?? 0
    emptyReason = try c.decodeIfPresent(String.self, forKey: .emptyReason)
  }

  /// Shown before the app has ever written, and if decoding fails.
  static let placeholder = Snapshot(
    version: 1,
    generatedAt: 0,
    nextJob: NextJob(
      id: "preview",
      time: "09:00",
      relative: "in 25 min",
      today: true,
      customer: "Mrs Patel",
      phone: "07700900123",
      address: "8 Mill Lane, Leeds, LS1 4AB",
      mapsQuery: "8 Mill Lane, Leeds, LS1 4AB",
      title: "Annual boiler service",
      relativeIncludesTime: false
    ),
    upcoming: [
      NextJob(id: "p2", time: "11:30", relative: "11:30", today: true,
              customer: "Mr Okafor", address: "2 Elm Road, Leeds",
              title: "Landlord gas safety"),
      NextJob(id: "p3", time: "14:00", relative: "14:00", today: true,
              customer: "Ms Whitfield", address: "14 Carr Lane, Leeds",
              title: "Boiler service"),
    ],
    remainingToday: 3,
    emptyReason: nil
  )

  static func load() -> Snapshot {
    guard
      let defaults = UserDefaults(suiteName: appGroup),
      let raw = defaults.string(forKey: snapshotKey),
      let data = raw.data(using: .utf8),
      let decoded = try? JSONDecoder().decode(Snapshot.self, from: data)
    else {
      // Never written, or written by a newer app than this widget
      // understands. An empty snapshot renders the "nothing booked" state,
      // which is honest, rather than a blank rectangle.
      return Snapshot(version: 1, generatedAt: 0, nextJob: nil, upcoming: [],
                      remainingToday: 0, emptyReason: "none_scheduled")
    }
    return decoded
  }

  /// What the empty state should say, in the engineer's terms.
  var emptyMessage: String {
    emptyReason == "day_done" ? "That's the day done" : "Nothing booked"
  }

  var emptyDetail: String {
    emptyReason == "day_done" ? "Nothing else today" : "Tap to open your diary"
  }
}
