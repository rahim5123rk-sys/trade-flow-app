import ActivityKit
import Foundation

// The shape of a tightness test activity.
//
// DUPLICATED ON PURPOSE, and the duplicate must stay identical.
//
// The app starts and updates the activity; the widget extension renders it.
// They are separate targets and cannot see each other's types, so each
// compiles its own copy of this struct. ActivityKit matches them by type name
// and shape — which means a field added to one copy and not the other does not
// fail to build. It fails at runtime, silently, by the Island simply never
// appearing.
//
// tests/tightnessAttributes.test.ts compares the two files field by field and
// fails if they drift.
//
// There is deliberately nothing here identifying the job. A Live Activity
// renders on a locked phone, in front of whoever is stood next to it, and only
// one tightness test can be running at a time — so "Tightness test" and a
// countdown is the whole of what needs saying.

// ActivityAttributes arrived in iOS 16.1 and the app itself builds against
// 15.1, so the availability has to be stated here rather than only at the call
// sites in WidgetBridgeModule.
@available(iOS 16.1, *)
struct TightnessAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    var stage: String
    var label: String
    var detail: String
    var startedAt: Date
    var endsAt: Date
    var step: Int
    var stepCount: Int
  }
}
