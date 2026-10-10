// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace the React password field with a Svelte mount adapter.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { flushSync, mount, unmount } from 'svelte'
import PasswordInputUi from '../../web-svelte/PasswordInput.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { PasswordInputProps } from '../../web-svelte/protection-props'
import { useI18n } from '../i18n/locale'

/** Preserve the former callback contract while the field emits native DOM events. */
function keyboardEvent(event: KeyboardEvent): ReactKeyboardEvent<HTMLInputElement> {
  return {
    nativeEvent: event,
    currentTarget: event.currentTarget as HTMLInputElement,
    target: event.target!,
    bubbles: event.bubbles,
    cancelable: event.cancelable,
    get defaultPrevented() {
      return event.defaultPrevented
    },
    eventPhase: event.eventPhase,
    detail: event.detail,
    view: event.view as unknown as ReactKeyboardEvent<HTMLInputElement>['view'],
    isTrusted: event.isTrusted,
    timeStamp: event.timeStamp,
    type: event.type,
    altKey: event.altKey,
    charCode: event.charCode,
    ctrlKey: event.ctrlKey,
    code: event.code,
    key: event.key,
    keyCode: event.keyCode,
    locale: '',
    location: event.location,
    metaKey: event.metaKey,
    repeat: event.repeat,
    shiftKey: event.shiftKey,
    which: event.which,
    getModifierState: (key) => event.getModifierState(key),
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    isDefaultPrevented: () => event.defaultPrevented,
    isPropagationStopped: () => event.cancelBubble,
    persist: () => {},
  }
}
export function PasswordInput(
  incoming: Omit<PasswordInputProps, 'onKeyDown'> & {
    onKeyDown?(event: ReactKeyboardEvent<HTMLInputElement>): void
  },
) {
  const { lang } = useI18n()
  const target = useRef<HTMLSpanElement>(null)
  const current = useMemo(
    () => ({
      ...incoming,
      lang,
      onKeyDown: incoming.onKeyDown
        ? (event: KeyboardEvent) => incoming.onKeyDown!(keyboardEvent(event))
        : undefined,
    }),
    [incoming, lang],
  )
  const [props] = useState(() => createComponentProps(current))
  useEffect(() => {
    flushSync(() => Object.assign(props, current))
  }, [props, current])
  useEffect(() => {
    const component = flushSync(() => mount(PasswordInputUi, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <span style={{ display: 'contents' }} ref={target} />
}
