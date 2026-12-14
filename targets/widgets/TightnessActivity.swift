import ActivityKit
import WidgetKit
import SwiftUI

// The tightness test, in the Dynamic Island.
//
// The whole point is that both hands are on a gauge. Starting the timer is the
// last thing the engineer touches; after that it lives here until the test is
// done, phone in a pocket or propped on the boiler.
//
// The countdown costs nothing to keep accurate: SwiftUI renders a timer from
// an end date and iOS ticks it without waking the app. So the app only has to
// say which stage is running and when it ends — which is why the state below
// carries an end date rather than a remaining count.

// TightnessAttributes lives in TightnessAttributes.swift, which is compiled
// into BOTH this extension and the app. See that file for why.

@available(iOS 16.2, *)
extension TightnessAttributes.ContentState {
  /// The range the countdown renders from.
  ///
  /// A ClosedRange traps when its upper bound is below its lower one, and this
  /// range comes across a bridge from JavaScript — so a stage that finished
  /// early, or a clock that moved, would take the Lock Screen down with it.
  /// Clamped rather than trusted.
  var timerRange: ClosedRange<Date> {
    startedAt...max(startedAt, endsAt)
  }
}

private struct Countdown: View {
  let state: TightnessAttributes.ContentState
  let size: CGFloat

  var body: some View {
    Text(timerInterval: state.timerRange, countsDown: true)
      .font(.system(size: size, weight: .bold, design: .rounded))
      .monospacedDigit()
      .foregroundStyle(Color("WidgetAccent"))
      .lineLimit(1)
  }
}

/// The bar, with no label of its own — the countdown beside it is the label.
private struct Bar: View {
  let state: TightnessAttributes.ContentState

  var body: some View {
    ProgressView(timerInterval: state.timerRange, countsDown: true) {
      EmptyView()
    } currentValueLabel: {
      EmptyView()
    }
    .progressViewStyle(.linear)
    .tint(Color("WidgetAccent"))
  }
}

struct TightnessLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: TightnessAttributes.self) { context in
      // ── Lock Screen and Notification Centre ──
      VStack(alignment: .leading, spacing: 8) {
        HStack(alignment: .firstTextBaseline) {
          Text(context.state.label.uppercased())
            .font(.system(size: 11, weight: .bold, design: .rounded))
            .tracking(0.8)
            .foregroundStyle(.secondary)
          Spacer()
          if context.state.stepCount > 1 {
            Text("\(context.state.step) of \(context.state.stepCount)")
              .font(.system(size: 11, weight: .medium))
              .foregroundStyle(.tertiary)
          }
        }

        HStack(alignment: .firstTextBaseline, spacing: 10) {
          Countdown(state: context.state, size: 38)
          Text(context.state.detail)
            .font(.system(size: 13))
            .foregroundStyle(.secondary)
          Spacer()
        }

        Bar(state: context.state)
      }
      .padding(16)
      .activityBackgroundTint(nil)
      .activitySystemActionForegroundColor(Color("WidgetAccent"))

    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Label(context.state.label, systemImage: "gauge.with.dots.needle.33percent")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Color("WidgetAccent"))
        }
        DynamicIslandExpandedRegion(.trailing) {
          Countdown(state: context.state, size: 20)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            Bar(state: context.state)
            Text(context.state.detail)
              .font(.system(size: 12))
              .foregroundStyle(.secondary)
          }
        }
      } compactLeading: {
        Image(systemName: "gauge.with.dots.needle.33percent")
          .foregroundStyle(Color("WidgetAccent"))
      } compactTrailing: {
        Text(timerInterval: context.state.timerRange, countsDown: true)
          .font(.system(size: 13, weight: .semibold, design: .rounded))
          .monospacedDigit()
          .frame(width: 44)
          .foregroundStyle(Color("WidgetAccent"))
      } minimal: {
        ProgressView(timerInterval: context.state.timerRange, countsDown: true) {
          EmptyView()
        } currentValueLabel: {
          EmptyView()
        }
        .progressViewStyle(.circular)
        .tint(Color("WidgetAccent"))
      }
      .keylineTint(Color("WidgetAccent"))
    }
  }
}
