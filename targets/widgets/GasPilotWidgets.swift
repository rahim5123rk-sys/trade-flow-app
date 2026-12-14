import WidgetKit
import SwiftUI

// The extension's entry point.
//
// One bundle holding both widgets and the Live Activity: they share the
// snapshot, the accent colour and the App Group, and splitting them across
// targets would mean maintaining three copies of all of it.
@main
struct GasPilotWidgets: WidgetBundle {
  var body: some Widget {
    NextJobWidget()
    NewCertificateWidget()
    TightnessLiveActivity()
  }
}
