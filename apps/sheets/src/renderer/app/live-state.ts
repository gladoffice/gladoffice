// SPDX-License-Identifier: Apache-2.0
import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react'

/** State that is also read from outside its render: the assistant is registered once and keeps the
 *  first render's functions, and two of its ops may run before the next render. */
export function useLiveState<S extends object>(
  initial: S,
): [S, Dispatch<SetStateAction<S>>, RefObject<S>] {
  const [state, setState] = useState(initial)
  const live = useRef(initial)
  const set = useCallback((next: SetStateAction<S>) => {
    live.current = typeof next === 'function' ? next(live.current) : next
    setState(live.current)
  }, [])
  return [state, set, live]
}
