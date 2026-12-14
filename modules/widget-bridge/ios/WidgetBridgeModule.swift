import ExpoModulesCore
import WidgetKit
import ActivityKit

// The only thing the app and the widget share.
//
// A widget cannot read the app's storage, call Supabase, or hold a session, so
// everything it shows has to be handed to it through the App Group container.
// This writes that blob and tells WidgetKit to redraw.
//
// Kept deliberately dumb: it takes a string and stores it. All the decisions —
// which job is next, how to word the countdown — are made in TypeScript where
// they are tested, not here where they are not.

private let appGroup = "group.com.reezy95.gaspilot"

public class WidgetBridgeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WidgetBridge")

    // Writing is cheap but reloading timelines is rate-limited by iOS, so the
    // caller decides when a write is worth a redraw.
    Function("setSnapshot") { (key: String, value: String, reload: Bool) -> Bool in
      guard let defaults = UserDefaults(suiteName: appGroup) else { return false }
      defaults.set(value, forKey: key)
      if reload, #available(iOS 14.0, *) {
        WidgetCenter.shared.reloadAllTimelines()
      }
      return true
    }

    Function("clearSnapshot") { (key: String) -> Bool in
      guard let defaults = UserDefaults(suiteName: appGroup) else { return false }
      defaults.removeObject(forKey: key)
      if #available(iOS 14.0, *) { WidgetCenter.shared.reloadAllTimelines() }
      return true
    }

    // ── Live Activity ──
    //
    // Returns the activity id so the caller can advance or end a specific one.
    // Throwing rather than returning nil: starting an activity fails for
    // reasons worth surfacing, chiefly the engineer having turned them off.

    AsyncFunction("startTightnessActivity") { (
      stage: String, label: String, detail: String,
      startedAt: Double, endsAt: Double, step: Int, stepCount: Int
    ) -> String in
      guard #available(iOS 16.2, *) else {
        throw Exception(name: "Unsupported", description: "Live Activities need iOS 16.2 or later.")
      }
      guard ActivityAuthorizationInfo().areActivitiesEnabled else {
        throw Exception(
          name: "Disabled",
          description: "Live Activities are turned off for GasPilot in Settings."
        )
      }

      let state = TightnessAttributes.ContentState(
        stage: stage, label: label, detail: detail,
        startedAt: Date(timeIntervalSince1970: startedAt / 1000),
        endsAt: Date(timeIntervalSince1970: endsAt / 1000),
        step: step, stepCount: stepCount
      )

      let activity = try Activity.request(
        attributes: TightnessAttributes(),
        content: .init(state: state, staleDate: Date(timeIntervalSince1970: endsAt / 1000)),
        pushType: nil
      )
      return activity.id
    }

    AsyncFunction("updateTightnessActivity") { (
      id: String, stage: String, label: String, detail: String,
      startedAt: Double, endsAt: Double, step: Int, stepCount: Int
    ) -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      guard let activity = Activity<TightnessAttributes>.activities.first(where: { $0.id == id })
      else { return false }

      let state = TightnessAttributes.ContentState(
        stage: stage, label: label, detail: detail,
        startedAt: Date(timeIntervalSince1970: startedAt / 1000),
        endsAt: Date(timeIntervalSince1970: endsAt / 1000),
        step: step, stepCount: stepCount
      )
      await activity.update(.init(state: state,
                                  staleDate: Date(timeIntervalSince1970: endsAt / 1000)))
      return true
    }

    // Finishing is not the same as cancelling.
    //
    // When the two minutes are up the engineer may well have the phone in a
    // pocket, so the activity has to still be there when they look — with the
    // final wording, not a stalled countdown. iOS removes it itself after the
    // dismissal window, which no JS timer could be trusted to do from the
    // background.
    AsyncFunction("completeTightnessActivity") { (
      id: String, label: String, detail: String, dismissAfter: Double
    ) -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      guard let activity = Activity<TightnessAttributes>.activities.first(where: { $0.id == id })
      else { return false }

      let now = Date()
      let final = TightnessAttributes.ContentState(
        stage: activity.content.state.stage,
        label: label,
        detail: detail,
        // Both in the past, so the countdown renders a settled 0:00 rather
        // than ticking into negatives.
        startedAt: activity.content.state.startedAt,
        endsAt: now,
        step: activity.content.state.step,
        stepCount: activity.content.state.stepCount
      )
      await activity.end(
        .init(state: final, staleDate: nil),
        dismissalPolicy: .after(now.addingTimeInterval(dismissAfter))
      )
      return true
    }

    AsyncFunction("endTightnessActivity") { (id: String) -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      guard let activity = Activity<TightnessAttributes>.activities.first(where: { $0.id == id })
      else { return false }
      // The cancel path — the test was abandoned or reset, so there is nothing
      // to leave on the Lock Screen. A finished test goes through
      // completeTightnessActivity above instead.
      await activity.end(nil, dismissalPolicy: .immediate)
      return true
    }

    // Ending everything matters on sign-out, and after a crash mid-test.
    AsyncFunction("endAllTightnessActivities") { () -> Int in
      guard #available(iOS 16.2, *) else { return 0 }
      var ended = 0
      for activity in Activity<TightnessAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
        ended += 1
      }
      return ended
    }
  }
}
