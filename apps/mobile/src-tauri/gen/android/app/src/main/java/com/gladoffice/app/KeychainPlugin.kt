// SPDX-License-Identifier: Apache-2.0
package com.gladoffice.app

import android.app.Activity
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class EntryArgs {
  lateinit var name: String
  var secret: String? = null
}

/**
 * Remembered AI settings on Android (docs/spec/mobile.md). Each entry is encrypted with an
 * AES-GCM key that never leaves the Android Keystore; the app's private preferences hold only
 * the nonce and ciphertext. Rust (src/mobile.rs, src/keychain.rs) checks entry names and sizes
 * before it calls, and the page cannot call this plugin directly (no capability grants it).
 * Refusals carry the code "unavailable" and fixed text, never the secret.
 */
@TauriPlugin
class KeychainPlugin(private val activity: Activity) : Plugin(activity) {
  private val preferences
    get() = activity.applicationContext.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  private fun keyStore(): KeyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  private fun existingKey(): SecretKey? = keyStore().getKey(KEY_ALIAS, null) as SecretKey?

  private fun key(): SecretKey =
    existingKey()
      ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        .apply {
          init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
              )
              .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
              .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
              .setKeySize(256)
              .build()
          )
        }
        .generateKey()

  private fun refuse(invoke: Invoke) = invoke.reject("The keystore could not be used.", "unavailable")

  @Command
  fun read(invoke: Invoke) {
    val name = invoke.parseArgs(EntryArgs::class.java).name
    val result = JSObject()
    val stored = preferences.getString(name, null)
    if (stored == null) return invoke.resolve(result)
    try {
      val key = existingKey()
      val bytes = Base64.decode(stored, Base64.NO_WRAP)
      if (key == null || bytes.size <= NONCE_BYTES) {
        forgetUnreadable(name)
        return invoke.resolve(result)
      }
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, bytes, 0, NONCE_BYTES))
      val plain = cipher.doFinal(bytes, NONCE_BYTES, bytes.size - NONCE_BYTES)
      result.put("secret", String(plain, Charsets.UTF_8))
      invoke.resolve(result)
    } catch (_: AEADBadTagException) {
      forgetUnreadable(name)
      invoke.resolve(result)
    } catch (_: KeyPermanentlyInvalidatedException) {
      forgetUnreadable(name)
      invoke.resolve(result)
    } catch (_: IllegalArgumentException) {
      forgetUnreadable(name)
      invoke.resolve(result)
    } catch (_: Exception) {
      refuse(invoke)
    }
  }

  /**
   * An entry its key can no longer open (the Keystore was reset, or the preferences came
   * back from a backup without the key) holds nothing usable: it is removed and reads as none.
   */
  private fun forgetUnreadable(name: String) {
    preferences.edit().remove(name).commit()
  }

  @Command
  fun write(invoke: Invoke) {
    val args = invoke.parseArgs(EntryArgs::class.java)
    val secret = args.secret ?: return refuse(invoke)
    try {
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.ENCRYPT_MODE, key())
      val sealed = cipher.iv + cipher.doFinal(secret.toByteArray(Charsets.UTF_8))
      val text = Base64.encodeToString(sealed, Base64.NO_WRAP)
      if (preferences.edit().putString(args.name, text).commit()) invoke.resolve() else refuse(invoke)
    } catch (_: Exception) {
      refuse(invoke)
    }
  }

  @Command
  fun remove(invoke: Invoke) {
    val name = invoke.parseArgs(EntryArgs::class.java).name
    if (preferences.edit().remove(name).commit()) invoke.resolve() else refuse(invoke)
  }

  private companion object {
    const val KEYSTORE = "AndroidKeyStore"
    const val KEY_ALIAS = "gladoffice-settings"
    const val PREFERENCES = "gladoffice-keychain"
    const val TRANSFORMATION = "AES/GCM/NoPadding"
    const val NONCE_BYTES = 12
    const val TAG_BITS = 128
  }
}
