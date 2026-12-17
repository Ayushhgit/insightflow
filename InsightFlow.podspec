# For projects still on CocoaPods. Nothing is published; add it to the Podfile with
#   pod 'InsightFlow', :git => 'https://github.com/Ayushhgit/insightflow.git'
Pod::Spec.new do |s|
  s.name     = 'InsightFlow'
  s.version  = '0.1.0'
  s.summary  = 'Analytics for apps: visits, screens, taps, errors, heatmaps and session replay.'
  s.homepage = 'https://insightflow.psnlink.workers.dev'
  s.license  = { :type => 'MIT', :text => 'Released under the MIT License, https://opensource.org/license/mit' }
  s.author   = 'InsightFlow'
  s.source   = { :git => 'https://github.com/Ayushhgit/insightflow.git', :tag => "ios-#{s.version}" }

  s.swift_version             = '5.9'
  s.ios.deployment_target     = '13.0'
  s.osx.deployment_target     = '10.15'
  s.source_files              = 'sdks/ios/Sources/**/*.{swift,h,c}'
  s.public_header_files       = 'sdks/ios/Sources/CInsightFlow/include/*.h'
  s.resource_bundles          = { 'InsightFlow' => ['sdks/ios/Sources/InsightFlow/PrivacyInfo.xcprivacy'] }
  s.libraries                 = 'z'
end
