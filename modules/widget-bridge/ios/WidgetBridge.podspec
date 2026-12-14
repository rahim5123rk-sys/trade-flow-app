# Without this file the module does not exist.
#
# Expo's autolinking looks for a podspec in each local module's top-level
# directories and skips any module that has none — silently, with no warning.
# The TypeScript side uses requireOptionalNativeModule, so a skipped module is
# not an error either: every widget call simply returns false and the whole
# feature does nothing. Both halves fail quietly, which is why this is the
# easiest thing in the stack to leave out and the hardest to notice.

Pod::Spec.new do |s|
  s.name           = 'WidgetBridge'
  s.version        = '1.0.0'
  s.summary        = 'Writes the widget snapshot and runs the tightness test Live Activity.'
  s.description    = 'Shares data with the GasPilot widget extension through the App Group.'
  s.author         = 'Blue Flame Services'
  s.homepage       = 'https://gaspilotapp.com'
  s.license        = { :type => 'Proprietary' }
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }

  s.source_files = '**/*.{h,m,mm,swift,hpp,cpp}'
end
