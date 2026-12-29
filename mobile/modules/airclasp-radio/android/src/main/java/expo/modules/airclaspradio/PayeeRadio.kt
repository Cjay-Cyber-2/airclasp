package expo.modules.airclaspradio

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothGattServer
import android.bluetooth.BluetoothGattServerCallback
import android.bluetooth.BluetoothGattService
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.content.Context
import android.os.Handler
import android.os.ParcelUuid

internal const val COMPANY = 0xFFFF
private const val MAX_LABEL = 27
private const val DEFAULT_MTU = 23
internal const val MAX_PACKET = 512

/** The phone being paid: visible to payers nearby, and host of the connection. */
@Suppress("DEPRECATION")
@SuppressLint("MissingPermission")
internal class PayeeRadio(
  private val context: Context, private val manager: BluetoothManager,
  private val main: Handler, private val events: RadioEvents,
) {
  private class Client(val device: BluetoothDevice) {
    var mtu = DEFAULT_MTU
    var outbox: Outbox? = null
  }

  private var server: BluetoothGattServer? = null
  private var toPayer: BluetoothGattCharacteristic? = null
  private var listening = false
  private var label = ByteArray(0)
  private val clients = mutableMapOf<String, Client>()

  fun start(name: String, suffix: String) {
    if (manager.adapter?.isEnabled != true) throw RadioException("Turn on Bluetooth and try again")
    label = label(name, suffix)
    listening = true
    if (server != null) {
      if (clients.isNotEmpty()) return advertise()
      // A server left over from an earlier payment may have died with Bluetooth, so begin with a new one.
      server?.close()
      server = null
    }
    // Advertising starts from onServiceAdded, so nobody can connect to a half-built service.
    val created = manager.openGattServer(context, callback) ?: throw RadioException("This phone could not open Bluetooth")
    server = created
    val service = BluetoothGattService(SERVICE, BluetoothGattService.SERVICE_TYPE_PRIMARY)
    service.addCharacteristic(BluetoothGattCharacteristic(
      TO_PAYEE, BluetoothGattCharacteristic.PROPERTY_WRITE, BluetoothGattCharacteristic.PERMISSION_WRITE))
    toPayer = BluetoothGattCharacteristic(
      TO_PAYER, BluetoothGattCharacteristic.PROPERTY_INDICATE, BluetoothGattCharacteristic.PERMISSION_READ).apply {
      addDescriptor(BluetoothGattDescriptor(
        NOTIFY_SETTING, BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE))
    }
    service.addCharacteristic(toPayer)
    created.addService(service)
  }

  private fun advertise() {
    val advertiser = manager.adapter?.bluetoothLeAdvertiser
      ?: return events.problem("This phone cannot be found by others over Bluetooth")
    advertiser.stopAdvertising(advertising)
    advertiser.startAdvertising(
      AdvertiseSettings.Builder()
        .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
        .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
        .setConnectable(true).build(),
      AdvertiseData.Builder().addServiceUuid(ParcelUuid(SERVICE)).build(),
      AdvertiseData.Builder().addManufacturerData(COMPANY, label).build(),
      advertising)
  }

  /** The end of the account and as much of the name as fits, cut between characters. */
  private fun label(name: String, suffix: String): ByteArray {
    var shown = name
    while ((suffix + shown).toByteArray().size > MAX_LABEL) shown = shown.dropLast(1)
    return (suffix + shown).toByteArray()
  }

  fun stop() {
    listening = false
    manager.adapter?.bluetoothLeAdvertiser?.stopAdvertising(advertising)
  }

  fun send(link: String, packet: ByteArray): Boolean {
    val client = clients[link] ?: return false
    client.outbox?.add(packet)
    return true
  }

  fun close(link: String): Boolean {
    val client = clients[link] ?: return false
    client.outbox?.closeWhenEmpty() ?: drop(link)
    return true
  }

  fun shutDown() {
    stop()
    clients.keys.toList().forEach(::drop)
    server?.close()
    server = null
  }

  /** Bluetooth went off, which closes the server and every connection without telling them. */
  fun powerLost() {
    clients.keys.toList().forEach(::drop)
    server?.close()
    server = null
    if (listening) events.problem(POWER_LOST)
  }

  private fun drop(link: String) {
    val client = clients.remove(link) ?: return
    server?.cancelConnection(client.device)
    if (client.outbox != null) events.closed(link)
  }

  private val advertising = object : AdvertiseCallback() {
    override fun onStartFailure(errorCode: Int) {
      if (errorCode != ADVERTISE_FAILED_ALREADY_STARTED) {
        main.post { events.problem("Bluetooth could not start (code $errorCode)") }
      }
    }
  }

  private val callback = object : BluetoothGattServerCallback() {
    override fun onServiceAdded(status: Int, service: BluetoothGattService) {
      main.post {
        if (status != BluetoothGatt.GATT_SUCCESS) events.problem("Bluetooth could not start (code $status)")
        else if (listening) advertise()
      }
    }

    override fun onConnectionStateChange(device: BluetoothDevice, status: Int, state: Int) {
      main.post {
        if (state == BluetoothProfile.STATE_CONNECTED) clients.getOrPut(device.address) { Client(device) }
        else drop(device.address)
      }
    }

    override fun onMtuChanged(device: BluetoothDevice, mtu: Int) {
      main.post { clients.getOrPut(device.address) { Client(device) }.mtu = mtu }
    }

    /** A payer is ready to talk once it turns our replies on. */
    override fun onDescriptorWriteRequest(
      device: BluetoothDevice, requestId: Int, descriptor: BluetoothGattDescriptor,
      preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray,
    ) {
      main.post {
        if (responseNeeded) server?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, null)
        val link = device.address
        val client = clients.getOrPut(link) { Client(device) }
        if (!value.contentEquals(BluetoothGattDescriptor.ENABLE_INDICATION_VALUE) || client.outbox != null) return@post
        if (!listening) return@post drop(link)
        client.outbox = Outbox(main, transmit = { packet ->
          toPayer!!.value = packet
          server?.notifyCharacteristicChanged(device, toPayer, true) == true
        }, finish = { if (clients[link] === client) drop(link) })
        events.opened(link, minOf(client.mtu - 3, MAX_PACKET))
      }
    }

    override fun onCharacteristicWriteRequest(
      device: BluetoothDevice, requestId: Int, characteristic: BluetoothGattCharacteristic,
      preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray,
    ) {
      main.post {
        // Packets always fit in one write, so a split write is not from an Airclasp phone.
        val known = clients[device.address]?.outbox != null && !preparedWrite && offset == 0
        if (responseNeeded) {
          server?.sendResponse(device, requestId, if (known) BluetoothGatt.GATT_SUCCESS else BluetoothGatt.GATT_FAILURE, 0, null)
        }
        if (known) events.packet(device.address, value) else drop(device.address)
      }
    }

    override fun onNotificationSent(device: BluetoothDevice, status: Int) {
      main.post {
        if (status == BluetoothGatt.GATT_SUCCESS) clients[device.address]?.outbox?.sent() else drop(device.address)
      }
    }
  }
}
