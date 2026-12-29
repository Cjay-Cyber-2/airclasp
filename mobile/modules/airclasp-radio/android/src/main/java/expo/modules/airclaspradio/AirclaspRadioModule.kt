package expo.modules.airclaspradio

import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

/** Both phones look for exactly these, so nothing else is mistaken for Airclasp. */
internal val SERVICE: UUID = UUID.fromString("a17c1a50-5c1e-4b1d-9d6f-6f0a7c3e1b10")
internal val TO_PAYEE: UUID = UUID.fromString("a17c1a51-5c1e-4b1d-9d6f-6f0a7c3e1b10")
internal val TO_PAYER: UUID = UUID.fromString("a17c1a52-5c1e-4b1d-9d6f-6f0a7c3e1b10")
internal val NOTIFY_SETTING: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

private const val TURN_ON = 4021
internal const val POWER_LOST = "Bluetooth was switched off. Press Try again and allow it"

internal class RadioException(message: String) : CodedException(message)

/** What the two halves of the radio tell the app. Always called on the main thread. */
internal interface RadioEvents {
  fun peer(id: String, name: String, suffix: String)
  fun opened(link: String, packetSize: Int)
  fun packet(link: String, bytes: ByteArray)
  fun closed(link: String)
  fun problem(reason: String)
}

/**
 * Carries opaque packets between two phones over Bluetooth LE. The person being paid
 * advertises and hosts the service. The payer scans and connects. It knows nothing about
 * payments: encryption, framing and every rule live in TypeScript.
 */
@SuppressLint("MissingPermission")
class AirclaspRadioModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private val events = object : RadioEvents {
    override fun peer(id: String, name: String, suffix: String) =
      sendEvent("onPeer", mapOf("id" to id, "name" to name, "suffix" to suffix))
    override fun opened(link: String, packetSize: Int) =
      sendEvent("onOpen", mapOf("link" to link, "packetSize" to packetSize))
    override fun packet(link: String, bytes: ByteArray) =
      sendEvent("onPacket", mapOf("link" to link, "hex" to bytes.toHex()))
    override fun closed(link: String) = sendEvent("onClose", mapOf("link" to link))
    override fun problem(reason: String) = sendEvent("onProblem", mapOf("reason" to reason))
  }
  private val context: Context
    get() = appContext.reactContext ?: throw RadioException("The app is not ready")
  private val manager: BluetoothManager
    get() = context.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
  private val payee by lazy { PayeeRadio(context, manager, main, events) }
  private val payer by lazy { PayerRadio(context, manager, main, events) }

  private val switched = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR) != BluetoothAdapter.STATE_OFF) return
      payee.powerLost()
      payer.powerLost()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AirclaspRadio")
    Events("onPeer", "onOpen", "onPacket", "onClose", "onProblem")

    // Android lets no app switch Bluetooth on by itself, so this shows its own one-tap question.
    AsyncFunction("power") { promise: Promise -> run(promise, resolve = false) { power(promise) } }
    OnActivityResult { _, result ->
      if (result.requestCode == TURN_ON) answerPower(result.resultCode == Activity.RESULT_OK)
    }

    AsyncFunction("listen") { name: String, suffix: String, promise: Promise ->
      run(promise) { payee.start(name, suffix) }
    }
    AsyncFunction("stopListening") { promise: Promise -> run(promise) { payee.stop() } }
    AsyncFunction("find") { promise: Promise -> run(promise) { payer.startScan() } }
    AsyncFunction("stopFinding") { promise: Promise -> run(promise) { payer.stopScan() } }
    AsyncFunction("connect") { peer: String, promise: Promise -> run(promise) { payer.connect(peer) } }
    AsyncFunction("send") { link: String, hex: String, promise: Promise ->
      run(promise) { if (!payee.send(link, hex.fromHex())) payer.send(link, hex.fromHex()) }
    }
    AsyncFunction("close") { link: String, promise: Promise ->
      run(promise) { if (!payee.close(link)) payer.close(link) }
    }

    // Only this app's own window changes, so the person's brightness setting is never touched.
    AsyncFunction("screen") { awake: Boolean, bright: Boolean, promise: Promise ->
      run(promise) {
        appContext.currentActivity?.window?.apply {
          if (awake) addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          else clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          attributes = attributes.apply {
            screenBrightness = if (bright) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL
              else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
          }
        }
        null
      }
    }

    OnCreate { context.registerReceiver(switched, IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED)) }
    OnDestroy {
      runCatching { context.unregisterReceiver(switched) }
      main.post {
        payee.shutDown()
        payer.shutDown()
      }
    }
  }

  private val asking = mutableListOf<Promise>()

  private fun power(promise: Promise) {
    val adapter = manager.adapter ?: throw RadioException("This phone has no Bluetooth")
    if (adapter.isEnabled) return promise.resolve(true)
    asking += promise
    if (asking.size > 1) return
    val activity = appContext.currentActivity ?: return answerPower(false)
    activity.startActivityForResult(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), TURN_ON)
  }

  private fun answerPower(on: Boolean) {
    asking.forEach { it.resolve(on) }
    asking.clear()
  }

  /** Bluetooth callbacks and app calls all land on one thread, so no state is shared across threads. */
  private fun run(promise: Promise, resolve: Boolean = true, action: () -> Any?) {
    main.post {
      try {
        val result = action()
        if (resolve) promise.resolve(if (result is String) result else null)
      } catch (error: CodedException) {
        promise.reject(error)
      } catch (error: Exception) {
        promise.reject(RadioException(error.message ?: "Bluetooth failed"))
      }
    }
  }
}

internal fun ByteArray.toHex() = joinToString("") { "%02x".format(it) }
internal fun String.fromHex() = chunked(2).map { it.toInt(16).toByte() }.toByteArray()

/** Packets go out strictly one after another, and a link closes only once they have left. */
internal class Outbox(private val main: Handler, private val transmit: (ByteArray) -> Boolean, private val finish: () -> Unit) {
  private val waiting = ArrayDeque<ByteArray>()
  private var sending = false
  private var closing = false

  fun add(packet: ByteArray) {
    if (closing) return
    waiting.addLast(packet)
    next()
  }

  fun sent() {
    sending = false
    next()
  }

  fun closeWhenEmpty() {
    if (closing) return
    closing = true
    main.postDelayed({ finish() }, CLOSE_LIMIT_MS)
    next()
  }

  private fun next() {
    if (sending) return
    val packet = waiting.removeFirstOrNull()
    if (packet == null) {
      if (closing) finish()
      return
    }
    sending = true
    if (!transmit(packet)) finish()
  }

  private companion object {
    const val CLOSE_LIMIT_MS = 1_500L
  }
}
