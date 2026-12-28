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

private const val CONNECT_LIMIT_MS = 10_000L
private const val WANTED_MTU = 517
private const val SUFFIX_LENGTH = 4

/** The phone that pays: looks for people being paid and connects to the one chosen. */
@Suppress("DEPRECATION")
@SuppressLint("MissingPermission")
internal class PayerRadio(
  private val context: Context, private val manager: BluetoothManager,
  private val main: Handler, private val events: RadioEvents,
) {
  /** One attempt to reach one phone. A late callback from an old attempt is ignored. */
  private inner class Attempt(val link: String) {
    lateinit var gatt: BluetoothGatt
    var packetSize = 20
    var toPayee: BluetoothGattCharacteristic? = null
    var open = false
    val outbox = Outbox(main, transmit = { packet ->
      toPayee!!.value = packet
      gatt.writeCharacteristic(toPayee)
    }, finish = { end() })

    fun end() {
      if (current !== this) return
      current = null
      gatt.disconnect()
      gatt.close()
      events.closed(link)
    }
  }

  private var current: Attempt? = null
  private var count = 0
  private var scanning = false

  fun startScan() {
    // The scanner is missing while Bluetooth is off.
    val scanner = manager.adapter?.bluetoothLeScanner ?: throw RadioException("Turn on Bluetooth and try again")
    if (scanning) return
    scanner.startScan(
      listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE)).build()),
      ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scan)
    scanning = true
  }

  fun stopScan() {
    if (scanning) manager.adapter?.bluetoothLeScanner?.stopScan(scan)
    scanning = false
  }

  /** Returns the link name at once. `opened` or `closed` follows. */
  fun connect(peer: String): String {
    current?.end()
    val attempt = Attempt("$peer#${++count}")
    current = attempt
    attempt.gatt = manager.adapter.getRemoteDevice(peer)
      .connectGatt(context, false, callback(attempt), BluetoothDevice.TRANSPORT_LE)
    main.postDelayed({ if (!attempt.open) attempt.end() }, CONNECT_LIMIT_MS)
    return attempt.link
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
      val label = result.scanRecord?.getManufacturerSpecificData(COMPANY)?.toString(Charsets.UTF_8)
        ?: result.scanRecord?.deviceName?.takeIf { it.startsWith("AC") }?.drop(2)
        ?: return
      if (label.length <= SUFFIX_LENGTH) return
      main.post { events.peer(result.device.address, label.drop(SUFFIX_LENGTH), label.take(SUFFIX_LENGTH)) }
    }

    override fun onScanFailed(errorCode: Int) {
      main.post {
        scanning = false
        events.problem("Bluetooth could not look around (code $errorCode)")
      }
    }
  }

  // connect, then larger packets, then find the service, then turn replies on
  private fun callback(attempt: Attempt) = object : BluetoothGattCallback() {
    private fun step(action: () -> Boolean) {
      main.post { if (current === attempt && !action()) attempt.end() }
    }

    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, state: Int) = step {
      status == BluetoothGatt.GATT_SUCCESS && state == BluetoothProfile.STATE_CONNECTED && gatt.requestMtu(WANTED_MTU)
    }

    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) = step {
      if (status == BluetoothGatt.GATT_SUCCESS) attempt.packetSize = minOf(mtu - 3, MAX_PACKET)
      gatt.discoverServices()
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
