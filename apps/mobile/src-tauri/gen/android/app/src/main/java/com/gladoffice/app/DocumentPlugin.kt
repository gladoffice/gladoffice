// SPDX-License-Identifier: Apache-2.0
package com.gladoffice.app

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class CreateArgs {
  lateinit var name: String
}

@InvokeArg
class OpenArgs {
  lateinit var uri: String
  var write: Boolean = true
}

/**
 * Saving on Android (docs/spec/mobile.md, Saving): the system's document picker
 * (ACTION_CREATE_DOCUMENT) makes a document where the user chooses, and the app writes it
 * through a file descriptor Rust gets from `open`. Only documents Android lists among the
 * app's persisted permissions, that is ones the user picked, are opened. Rust (src/mobile.rs)
 * calls this plugin; the page cannot (no capability grants it). Refusals carry a code and
 * fixed text, never the document's address.
 */
@TauriPlugin
class DocumentPlugin(private val activity: Activity) : Plugin(activity) {
  private val resolver
    get() = activity.contentResolver

  /** Documents picked while the app runs, for providers that give no persistable grant. */
  private val picked = mutableSetOf<Uri>()

  @Command
  fun create(invoke: Invoke) {
    val name = invoke.parseArgs(CreateArgs::class.java).name
    val extension = name.substringAfterLast('.', "").lowercase()
    // The type Android knows for the extension, or none: a provider then never adds an
    // extension of its own to the name.
    val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: "application/octet-stream"
    val intent =
      Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        setType(type)
        putExtra(Intent.EXTRA_TITLE, name)
      }
    try {
      startActivityForResult(invoke, intent, "created")
    } catch (_: Exception) {
      invoke.reject("The document picker could not be opened.", "unavailable")
    }
  }

  @ActivityCallback
  fun created(invoke: Invoke, result: ActivityResult) {
    val uri = result.data?.data
    // closed without a choice
    if (result.resultCode != Activity.RESULT_OK || uri == null) return invoke.resolve(JSObject())
    try {
      val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      resolver.takePersistableUriPermission(uri, flags)
    } catch (_: SecurityException) {
      // a provider without persistable grants: the document can be written while the app runs
    }
    synchronized(picked) { picked.add(uri) }
    val answer = JSObject()
    answer.put("uri", uri.toString())
    answer.put("name", displayName(uri) ?: uri.lastPathSegment ?: "")
    invoke.resolve(answer)
  }

  private fun displayName(uri: Uri): String? =
    try {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getString(0) else null
      }
    } catch (_: Exception) {
      null
    }

  /**
   * Whether the user picked this document for the app: Android's own list of the app's
   * persisted grants, or a pick of this run. Never the app's own provider or another address.
   */
  private fun granted(uri: Uri): Boolean =
    resolver.persistedUriPermissions.any { it.uri == uri && it.isWritePermission } ||
      synchronized(picked) { uri in picked }

  /** Not on the main thread, where commands run: a cloud provider may download the document first. */
  @Command
  fun open(invoke: Invoke) {
    Thread { openDocument(invoke) }.start()
  }

  private fun openDocument(invoke: Invoke) {
    val args: OpenArgs
    val uri =
      try {
        args = invoke.parseArgs(OpenArgs::class.java)
        Uri.parse(args.uri)
      } catch (_: Exception) {
        return invoke.reject("GladOffice can only save to documents you chose for it.", "not-granted")
      }
    if (uri.scheme != "content" || !granted(uri))
      return invoke.reject("GladOffice can only save to documents you chose for it.", "not-granted")
    val descriptor = open(uri, args.write)
    if (descriptor == null) return invoke.reject("The document could not be opened.", "unavailable")
    val answer = JSObject()
    answer.put("fd", descriptor.detachFd())
    invoke.resolve(answer)
  }

  /** To write: "wt", or "w" where a provider cannot truncate; to read: what a cut save left. */
  private fun open(uri: Uri, write: Boolean): ParcelFileDescriptor? {
    for (mode in if (write) arrayOf("wt", "w") else arrayOf("r")) {
      try {
        resolver.openFileDescriptor(uri, mode)?.let { return it }
      } catch (_: Exception) {
        // try the next mode
      }
    }
    return null
  }
}
