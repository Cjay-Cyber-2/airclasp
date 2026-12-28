Pod::Spec.new do |s|
  s.name = 'AirclaspRadio'
  s.version = '0.1.0'
  s.summary = 'Nearby payment transport for Airclasp'
  s.homepage = 'https://github.com/Cjay-Cyber-2/airclasp'
  s.author = 'Chijioke Joseph'
  s.license = 'MIT'
  s.source = { :git => s.homepage + '.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreBluetooth'
  s.source_files = '*.swift'
  s.resource_bundles = { 'AirclaspScanner' => ['../../../public/scanner/*'] }
end
