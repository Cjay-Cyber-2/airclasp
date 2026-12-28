import CoreBluetooth
import ExpoModulesCore

private let service = CBUUID(string: "A17C1A50-5C1E-4B1D-9D6F-6F0A7C3E1B10")
private let toPayee = CBUUID(string: "A17C1A51-5C1E-4B1D-9D6F-6F0A7C3E1B10")
private let toPayer = CBUUID(string: "A17C1A52-5C1E-4B1D-9D6F-6F0A7C3E1B10")

public final class AirclaspRadioModule: Module {
  private let radio = Radio()
  public func definition() -> ModuleDefinition {
    Name("AirclaspRadio")
    Events("onPeer", "onOpen", "onPacket", "onClose", "onProblem")
    Constant("scannerPage") {
      Bundle.main.url(forResource: "AirclaspScanner", withExtension: "bundle")
        .flatMap { Bundle(url: $0) }?.url(forResource: "index", withExtension: "html")?.absoluteString ?? ""
    }
    AsyncFunction("power") { (promise: Promise) in
      self.radio.emit = { [weak self] event, body in self?.sendEvent(event, body) }
      self.radio.prepare(promise)
    }.runOnQueue(.main)
    AsyncFunction("listen") { (name: String, suffix: String) in
      self.radio.listen(name, suffix)
    }.runOnQueue(.main)
    AsyncFunction("stopListening") { self.radio.stop() }.runOnQueue(.main)
    AsyncFunction("find") { self.radio.find() }.runOnQueue(.main)
    AsyncFunction("stopFinding") { self.radio.client?.stopScan() }.runOnQueue(.main)
    AsyncFunction("connect") { (id: String, promise: Promise) in
      self.radio.connect(id, promise)
    }.runOnQueue(.main)
    AsyncFunction("send") { (link: String, hex: String) in
      self.radio.send(link, hex)
    }.runOnQueue(.main)
    AsyncFunction("close") { (link: String) in self.radio.close(link) }.runOnQueue(.main)
    OnDestroy { [radio = self.radio] in
      DispatchQueue.main.async { radio.shutdown() }
    }
  }
}

// Writes are confirmed one at a time. The host resumes indications only when
// CoreBluetooth signals that it has space. No payment or hand data is decoded here.
private final class Pipe {
  let id = UUID().uuidString
  var queue: [Data] = []
  var writing = false
  var closing = false
  var opened = false
  var peer: CBPeripheral?
  var subscriber: CBCentral?
  var write: CBCharacteristic?
}

private final class Radio: NSObject, CBCentralManagerDelegate, CBPeripheralManagerDelegate, CBPeripheralDelegate {
  var emit: (String, [String: Any]) -> Void = { _, _ in }
  var client: CBCentralManager?
  private var host: CBPeripheralManager?
  private var pending: [Promise] = []
  private var peers: [String: CBPeripheral] = [:]
  private var pipes: [String: Pipe] = [:]
  private var outgoing: Pipe?
  private var subscribers: [UUID: Pipe] = [:]
  private var indication: CBMutableCharacteristic?
  private var label: String?
  private var hosted: CBMutableService?

  func prepare(_ promise: Promise) {
    pending.append(promise)
    if client == nil {
      client = CBCentralManager(delegate: self, queue: .main)
      host = CBPeripheralManager(delegate: self, queue: .main)
    }
    powerChanged()
  }

  private func powerChanged() {
    guard let a = client?.state, let b = host?.state else { return }
    if a == .unknown || b == .unknown { return }
    let on = a == .poweredOn && b == .poweredOn
    if !on {
      if label != nil || !pipes.isEmpty || client?.isScanning == true { problem("Bluetooth disconnected") }
      stop()
      if let p = outgoing { finish(p) }
    }
    for request in pending {
      if a == .unauthorized || b == .unauthorized {
        request.reject("DENIED", "Allow Bluetooth in Settings for Airclasp.")
      } else { request.resolve(on) }
    }
    pending.removeAll()
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) { powerChanged() }
  func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) { powerChanged() }
  private func problem(_ reason: String) { emit("onProblem", ["reason": reason]) }
  private func opened(_ p: Pipe, _ size: Int) {
    guard !p.opened, size >= 20 else { finish(p); return }
    p.opened = true
    emit("onOpen", ["link": p.id, "packetSize": min(512, size)])
  }
  private func packet(_ p: Pipe, _ data: Data) {
    guard p.opened, !p.closing, !data.isEmpty, data.count <= 512 else { return }
    emit("onPacket", ["link": p.id, "hex": data.map { String(format: "%02x", $0) }.joined()])
  }

  // CoreBluetooth can advertise a local name but cannot set manufacturer data.
  // Keep the suffix first in case iOS shortens a long display name.
  func listen(_ name: String, _ suffix: String) {
    stop()
    guard let host, host.state == .poweredOn else { problem("Turn on Bluetooth"); return }
    var short = name
    while short.utf8.count > 16 { short.removeLast() }
    label = "AC" + suffix + (short.isEmpty ? "Payee" : short)
    let s = CBMutableService(type: service, primary: true)
    let notify = CBMutableCharacteristic(type: toPayer, properties: [.indicate], value: nil, permissions: [])
    s.characteristics = [CBMutableCharacteristic(type: toPayee, properties: [.write], value: nil, permissions: [.writeable]), notify]
    indication = notify
    hosted = s
    host.add(s)
  }

  func peripheralManager(_ manager: CBPeripheralManager, didAdd s: CBService, error: Error?) {
    guard s === hosted, let label else { return }
    guard error == nil else { problem("Could not start the Bluetooth service"); return }
    manager.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [service], CBAdvertisementDataLocalNameKey: label])
  }
  func peripheralManagerDidStartAdvertising(_ manager: CBPeripheralManager, error: Error?) {
    if error != nil { problem("Could not advertise this request") }
  }
  func peripheralManager(_ manager: CBPeripheralManager, central: CBCentral, didSubscribeTo c: CBCharacteristic) {
    guard c === indication, label != nil, subscribers[central.identifier] == nil else { return }
    let p = Pipe()
    p.subscriber = central
    subscribers[central.identifier] = p
    pipes[p.id] = p
    opened(p, central.maximumUpdateValueLength)
  }
  func peripheralManager(_ manager: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom c: CBCharacteristic) {
    if c === indication, let p = subscribers[central.identifier] { finish(p) }
  }
  func peripheralManager(_ manager: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
    guard let r = requests.first else { return }
    guard requests.count == 1, r.offset == 0, r.characteristic.uuid == toPayee,
          let p = subscribers[r.central.identifier], let bytes = r.value, bytes.count <= 512 else {
      manager.respond(to: r, withResult: .unlikelyError); return
    }
    manager.respond(to: r, withResult: .success)
    packet(p, bytes)
  }
  func peripheralManagerIsReady(toUpdateSubscribers manager: CBPeripheralManager) {
    for p in Array(subscribers.values) { flush(p) }
  }
  func stop() {
    label = nil
    if host?.state == .poweredOn {
      host?.stopAdvertising()
      host?.removeAllServices()
    }
    indication = nil
    hosted = nil
    for p in Array(subscribers.values) { finish(p) }
  }

  func find() {
    peers.removeAll()
    guard let client, client.state == .poweredOn else { problem("Turn on Bluetooth"); return }
    client.scanForPeripherals(withServices: [service], options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
  }
  func centralManager(_ manager: CBCentralManager, didDiscover device: CBPeripheral,
                      advertisementData data: [String: Any], rssi RSSI: NSNumber) {
    var text: String?
    if let bytes = data[CBAdvertisementDataManufacturerDataKey] as? Data, bytes.starts(with: [0xff, 0xff]) {
      text = String(data: bytes.dropFirst(2), encoding: .utf8)
    } else if let name = data[CBAdvertisementDataLocalNameKey] as? String, name.hasPrefix("AC") {
      text = String(name.dropFirst(2))
    }
    guard let text, text.count > 4 else { return }
    let id = device.identifier.uuidString
    peers[id] = device
    emit("onPeer", ["id": id, "name": String(text.dropFirst(4)), "suffix": String(text.prefix(4))])
  }
  func connect(_ id: String, _ promise: Promise) {
    guard let device = peers[id], let client, client.state == .poweredOn, outgoing == nil else {
      promise.reject("UNAVAILABLE", "Wait for the previous connection to close and try again."); return
    }
    let p = Pipe()
    p.peer = device
    outgoing = p
    pipes[p.id] = p
    promise.resolve(p.id)
    client.connect(device)
    DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self, weak p] in
      if let p, !p.opened { self?.finish(p) }
    }
  }
  func centralManager(_ central: CBCentralManager, didConnect device: CBPeripheral) {
    guard device === outgoing?.peer else { central.cancelPeripheralConnection(device); return }
    device.delegate = self
    device.discoverServices([service])
  }
  func centralManager(_ central: CBCentralManager, didFailToConnect device: CBPeripheral, error: Error?) {
    if let p = outgoing, p.peer === device { finish(p) }
  }
  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral device: CBPeripheral, error: Error?) {
    if let p = outgoing, p.peer === device { finish(p) }
  }
  func peripheral(_ device: CBPeripheral, didDiscoverServices error: Error?) {
    guard let p = outgoing, p.peer === device else { return }
    guard error == nil, let s = device.services?.first(where: { $0.uuid == service }) else { finish(p); return }
    device.discoverCharacteristics([toPayee, toPayer], for: s)
  }
  func peripheral(_ device: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
    guard let p = outgoing, p.peer === device else { return }
    guard error == nil, let write = s.characteristics?.first(where: { $0.uuid == toPayee }),
          let reply = s.characteristics?.first(where: { $0.uuid == toPayer }) else { finish(p); return }
    p.write = write
    device.setNotifyValue(true, for: reply)
  }
  func peripheral(_ device: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) {
    guard let p = outgoing, p.peer === device else { return }
    guard error == nil, c.isNotifying else { finish(p); return }
    opened(p, device.maximumWriteValueLength(for: .withoutResponse))
  }
  func peripheral(_ device: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
    guard let p = outgoing, p.peer === device, c.uuid == toPayer else { return }
    guard error == nil, let data = c.value else { finish(p); return }
    packet(p, data)
  }
  func peripheral(_ device: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) {
    guard let p = outgoing, p.peer === device else { return }
    if error != nil { finish(p); return }
    p.writing = false
    flush(p)
  }

  func send(_ id: String, _ hex: String) {
    guard let p = pipes[id], !p.closing, hex.count <= 1024, hex.count % 2 == 0, hex.utf8.count == hex.count else { return }
    var data = Data()
    var i = hex.startIndex
    while i < hex.endIndex {
      let end = hex.index(i, offsetBy: 2)
      guard let byte = UInt8(hex[i..<end], radix: 16) else { finish(p); return }
      data.append(byte)
      i = end
    }
    p.queue.append(data)
    flush(p)
  }
  private func flush(_ p: Pipe) {
    if p.writing { return }
    while let data = p.queue.first {
      if let device = p.peer, let c = p.write {
        p.writing = true
        p.queue.removeFirst()
        device.writeValue(data, for: c, type: .withResponse)
        return
      }
      guard let c = indication, let recipient = p.subscriber, let host,
            host.updateValue(data, for: c, onSubscribedCentrals: [recipient]) else { return }
      p.queue.removeFirst()
    }
    if p.closing { finish(p) }
  }
  func close(_ id: String) {
    guard let p = pipes[id], !p.closing else { return }
    p.closing = true
    flush(p)
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self, weak p] in
      if let p { self?.finish(p) }
    }
  }
  private func finish(_ p: Pipe) {
    guard pipes.removeValue(forKey: p.id) != nil else { return }
    if let peer = p.peer {
      outgoing = nil
      peer.delegate = nil
      if client?.state == .poweredOn { client?.cancelPeripheralConnection(peer) }
    }
    if let sub = p.subscriber { subscribers.removeValue(forKey: sub.identifier) }
    emit("onClose", ["link": p.id])
  }
  func shutdown() {
    stop()
    if client?.state == .poweredOn { client?.stopScan() }
    if let p = outgoing { finish(p) }
    for request in pending { request.resolve(false) }
    pending.removeAll()
    emit = { _, _ in }
  }
}
