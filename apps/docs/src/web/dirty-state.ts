// SPDX-License-Identifier: Apache-2.0

/** Hide transient hydration reports until the first serializer is ready. */
export function createDocsDirtyState(publish: (dirty: boolean) => void) {
  let dirty = false
  let interacted = false
  let ready = false
  const publishSettled = () => {
    if (ready && (!dirty || interacted)) publish(dirty)
  }
  return {
    get dirty() {
      return dirty
    },
    interact() {
      interacted = true
    },
    report(value: boolean) {
      dirty = value
      publishSettled()
    },
    ready() {
      if (ready) return
      ready = true
      publishSettled()
    },
  }
}
