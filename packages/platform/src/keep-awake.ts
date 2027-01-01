// SPDX-License-Identifier: Apache-2.0
/** Keeps the screen on while a show or a timer runs (a phone dims after seconds). Returns the end. */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null | undefined
  let over = false
  // the browser drops the lock with the page out of sight; a refusal (low battery) is no error
  const ask = async () => {
    if (document.hidden) return
    const got = await navigator.wakeLock?.request('screen').catch(() => null)
    if (over) void got?.release()
    else lock = got
  }
  void ask()
  document.addEventListener('visibilitychange', ask)
  return () => {
    over = true
    document.removeEventListener('visibilitychange', ask)
    void lock?.release()
  }
}
