import SwiftUI
import WidgetKit

// The look: Clash Display and the droplet.
//
// Two rules decide where each font goes, and they are not stylistic.
//
// Clash Display Semibold has PROPORTIONAL digits — nine different widths, from
// 372 units for "1" to 719 for "4", and no tnum feature to fix it. That is
// invisible on a heading and awful on a clock: a countdown re-rendered every
// second would visibly jump as the digits change. So anything that ticks stays
// on the system rounded face with .monospacedDigit(), and Clash takes the text
// and the figures that only change when the timeline reloads.
//
// The mark is deliberately absent from the accessory (Lock Screen) families.
// Those render as flat tinted shapes, so a gradient droplet arrives as an
// unrecognisable white blob — worse than no logo at all.

extension Font {
  /// Clash Display Semibold. Registered via UIAppFonts in this target's
  /// Info.plist — the app registering it does nothing for the extension.
  static func clash(_ size: CGFloat) -> Font {
    .custom("ClashDisplay-Semibold", size: size)
  }

  /// For anything that ticks. Tabular by construction.
  static func ticking(_ size: CGFloat, weight: Font.Weight = .bold) -> Font {
    .system(size: size, weight: weight, design: .rounded)
  }
}

/// The droplet, for the corner of a widget.
struct Mark: View {
  var height: CGFloat = 16
  var opacity: Double = 0.9

  var body: some View {
    Image("Wordmark")
      .resizable()
      .scaledToFit()
      .frame(height: height)
      .opacity(opacity)
      .accessibilityHidden(true)
  }
}
