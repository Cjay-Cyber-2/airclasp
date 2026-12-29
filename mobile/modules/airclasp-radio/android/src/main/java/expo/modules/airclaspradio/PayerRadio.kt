package expo.modules.airclaspradio

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Handler
import android.os.ParcelUuid
import android.os.SystemClock

/** Android often drops the first try, so a payer never sees one. Only running out of tries is an error. */
private const val TRIES = 4
/** Phones that hear each other join in under a second. Waiting longer on a stuck try only wastes time. */
private const val REACH_LIMIT_MS = 4_000L
private const val SETUP_LIMIT_MS = 5_000L
private const val SIZE_LIMIT_MS = 1_500L
/** Many phones refuse to connect while they scan, or straight after. */
private const val QUIET_MS = 250L
/** Long enough to hear the other phone again, in case its address changed. */
private const val LOOK_LIMIT_MS = 1_500L
private const val SCAN_WINDOW_MS = 31_000L
private const val SCAN_STARTS = 5
private const val WANTED_MTU = 517
private const val SUFFIX_LENGTH = 4

/** The phone that pays: looks for people being paid and connects to the one chosen. */
@Suppress("DEPRECATION")
@SuppressLint("MissingPermission")
internal class PayerRadio(
  private val context: Context, private val manager: BluetoothManager,
  private val main: Handler, private val events: RadioEvents,
) {
  /** One wish to reach one phone, in a few tries. A late callback from an old try is ignored. */
  private inner class Attempt(val link: String, var address: String) {
    val label = labels[address]
    var gatt: BluetoothGatt? = null
    private var tries = 0
    /** Goes up whenever a try begins or ends, so its late callbacks no longer count. */
    var turn = 0
    var reached = false
    var looking = false
    var packetSize = 20
    var toPayee: BluetoothGattCharacteristic? = null
    var open = false
    val outbox = Outbox(main, transmit = { packet ->
      toPayee!!.value = packet
      gatt?.writeCharacteristic(toPayee) == true
    }, finish = { end() })

    fun dialSoon() {
      looking = false
      pauseScan()
      main.postDelayed({ if (current === this) dial() }, QUIET_MS)
    }

    private fun dial() {
      tries++
      val mine = ++turn
      reached = false
      packetSize = 20
      gatt = manager.adapter.getRemoteDevice(address)
        .connectGatt(context, false, callback(this, mine), BluetoothDevice.TRANSPORT_LE)
      giveUpAfter(REACH_LIMIT_MS, mine) { !reached }
    }

    fun giveUpAfter(limit: Long, mine: Int, stuck: () -> Boolean) {
      main.postDelayed({ if (current === this && turn == mine && !open && stuck()) again() }, limit)
    }

    fun again() {
      turn++
      hangUp()
      // Once it has worked, a lost connection is the end: the payment above it starts over.
      if (open || tries >= TRIES || manager.adapter?.isEnabled != true) return end()
      if (tries == 1 && label != null) look() else dialSoon()
    }

    /** Hears the other phone again first, because phones change their address now and then. */
    fun look() {
      looking = true
      resumeScan()
      main.postDelayed({ if (current === this && looking) dialSoon() }, LOOK_LIMIT_MS)
    }

    private fun hangUp() {
      gatt?.disconnect()
      gatt?.close()
      gatt = null
    }

    fun end() {
      if (current !== this) return
      current = null
      hangUp()
      events.closed(link)
      if (wanted) resumeScan()
    }
  }

  private var current: Attempt? = null
  private var count = 0
  private var wanted = false
  private var scanning = false
  private val starts = ArrayDeque<Long>()
  private val labels = mutableMapOf<String, String>()

  fun startScan() {
    // The scanner is missing while Bluetooth is off.
    manager.adapter?.bluetoothLeScanner ?: throw RadioException("Turn on Bluetooth and try again")
    wanted = true
    if (current == null) resumeScan()
  }

  fun stopScan() {
    wanted = false
    pauseScan()
  }

  private fun resumeScan() {
    val scanner = manager.adapter?.bluetoothLeScanner ?: return
    if (scanning) return
    // Android quietly ignores an app that starts more than five searches in 30 seconds.
    val now = SystemClock.elapsedRealtime()
    starts.removeAll { now - it > SCAN_WINDOW_MS }
    if (starts.size >= SCAN_STARTS) {
      main.postDelayed({ if (wanted && current == null) resumeScan() }, starts.first() + SCAN_WINDOW_MS + 1 - now)
      return
    }
    starts.addLast(now)
    scanner.startScan(
      listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE)).build()),
      ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scan)
    scanning = true
  }

  private fun pauseScan() {
    if (scanning) manager.adapter?.bluetoothLeScanner?.stopScan(scan)
    scanning = false
  }

  /** Returns the link name at once. `opened` or `closed` follows. */
  fun connect(peer: String): String {
    current?.end()
    val attempt = Attempt("$peer#${++count}", peer)
    current = attempt
    // With the search already over, what we know about the other phone may be old.
    if (scanning || attempt.label == null) attempt.dialSoon() else attempt.look()
    return attempt.link
  }

  /** Bluetooth went off, which ends every scan and connection without telling them. */
  fun powerLost() {
    scanning = false
    current?.end()
    if (wanted) events.problem(POWER_LOST)
  }

  fun send(link: String, packet: ByteArray) {
    current?.takeIf { it.link == link && it.open }?.outbox?.add(packet)
  }

  fun close(link: String) {
    val attempt = current?.takeIf { it.link == link } ?: return
    if (attempt.open) attempt.outbox.closeWhenEmpty() else attempt.end()
  }

  fun shutDown() {
    stopScan()
    current?.end()
  }

  private val scan = object : ScanCallback() {
    override fun onScanResult(type: Int, result: ScanResult) {
      val label = result.scanRecord?.getManufacturerSpecificData(COMPANY)?.toString(Charsets.UTF_8) ?: return
      if (label.length <= SUFFIX_LENGTH) return
      val address = result.device.address
      main.post {
        labels[address] = label
        current?.takeIf { it.looking && it.label == label }?.let {
          it.address = address
          it.dialSoon()
        }
        events.peer(address, label.drop(SUFFIX_LENGTH), label.take(SUFFIX_LENGTH))
      }
    }

    override fun onScanFailed(errorCode: Int) {
      main.post {
        scanning = false
        events.problem("Bluetooth could not look around (code $errorCode)")
      }
    }
  }

  // connect, then larger packets, then find the service, then turn replies on
  private fun callback(attempt: Attempt, turn: Int) = object : BluetoothGattCallback() {
    private fun step(action: () -> Boolean) {
      main.post { if (current === attempt && attempt.turn == turn && !action()) attempt.again() }
    }

    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, state: Int) = step {
      val joined = status == BluetoothGatt.GATT_SUCCESS && state == BluetoothProfile.STATE_CONNECTED
      if (joined) {
        attempt.reached = true
        attempt.giveUpAfter(SETUP_LIMIT_MS, turn) { true }
        gatt.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH)
        // Some phones never answer this when the other side has already agreed a size.
        if (!gatt.requestMtu(WANTED_MTU)) discover(gatt)
        else main.postDelayed({ step { discover(gatt) } }, SIZE_LIMIT_MS)
      }
      joined
    }

    private var asked = false
    private fun discover(gatt: BluetoothGatt): Boolean {
      if (asked) return true
      asked = true
      return gatt.discoverServices()
    }

    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) = step {
      if (status == BluetoothGatt.GATT_SUCCESS) attempt.packetSize = minOf(mtu - 3, MAX_PACKET)
      discover(gatt)
    }

    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) = step {
      val service = gatt.getService(SERVICE)
      val replies = service?.getCharacteristic(TO_PAYER)
      val setting = replies?.getDescriptor(NOTIFY_SETTING)
      attempt.toPayee = service?.getCharacteristic(TO_PAYEE)
      if (attempt.toPayee == null || replies == null || setting == null) false
      else {
        setting.value = BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
        gatt.setCharacteristicNotification(replies, true) && gatt.writeDescriptor(setting)
      }
    }

    override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) = step {
      if (status == BluetoothGatt.GATT_SUCCESS) {
        attempt.open = true
        events.opened(attempt.link, attempt.packetSize)
      }
      attempt.open
    }

    override fun onCharacteristicWrite(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) = step {
      if (status == BluetoothGatt.GATT_SUCCESS) attempt.outbox.sent()
      status == BluetoothGatt.GATT_SUCCESS
    }

    @Deprecated("Called on every Android version this app supports")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
      // Copied here because the system reuses the object for the next packet.
      val packet = characteristic.value.copyOf()
      step {
        events.packet(attempt.link, packet)
        true
      }
    }
  }
}
