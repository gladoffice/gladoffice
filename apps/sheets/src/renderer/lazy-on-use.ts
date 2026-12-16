// SPDX-License-Identifier: Apache-2.0
import { createElement, useEffect, useState, type ComponentType } from 'react'

/**
 * A React component loaded on first use (docs/spec/editors.md, Sheets chrome, First open).
 * Unlike `React.lazy`, a failed load renders nothing and is tried again when the part next
 * mounts: a rejected `React.lazy` throws past its `Suspense` and unmounts the controller,
 * whose cleanup disposes the open workbook.
 */
export function lazyOnUse<P extends object>(
  load: () => Promise<ComponentType<P>>,
): ComponentType<P> {
  let loaded: ComponentType<P> | undefined
  let pending: Promise<ComponentType<P>> | undefined
  const fetchPart = () =>
    (pending ??= load().then(
      (component) => (loaded = component),
      (error: unknown) => {
        pending = undefined
        throw error
      },
    ))
  return function OnUse(props: P) {
    const [component, setComponent] = useState(() => loaded)
    useEffect(() => {
      if (component) return
      let live = true
      fetchPart().then(
        (part) => {
          if (live) setComponent(() => part)
        },
        () => {
          /* nothing shown; the next mount tries again */
        },
      )
      return () => {
        live = false
      }
    }, [component])
    return component ? createElement(component, props) : null
  }
}
