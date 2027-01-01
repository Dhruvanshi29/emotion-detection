import { useState } from 'react'

const PREFIX = 'draft:'

// Session storage, not local: it survives a reload or a wrong turn, but not
// closing the tab, so private words are not left behind on a shared computer.
function read<T>(key: string, empty: T): T {
  try {
    const saved = sessionStorage.getItem(PREFIX + key)
    return saved === null ? empty : (JSON.parse(saved) as T)
  } catch {
    return empty
  }
}

export function writeDraft<T>(key: string, value: T | null) {
  try {
    if (value === null) sessionStorage.removeItem(PREFIX + key)
    else sessionStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage is full or blocked: the page still works, just without a safety net.
  }
}

/**
 * Like useState, but unsent words come back after leaving the page. `null` clears them.
 * Start the key with the user id: after an expired session, only they get it back.
 */
export function useDraft<T>(key: string, empty: T): [T, (value: T | null) => void] {
  const [held, setHeld] = useState(() => ({ key, value: read(key, empty) }))
  const current = held.key === key ? held : { key, value: read(key, empty) }
  if (current !== held) setHeld(current)
  return [
    current.value,
    (value) => {
      writeDraft(key, value)
      setHeld({ key, value: value ?? empty })
    },
  ]
}

export function clearDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key)
  } catch {
    // Nothing was stored.
  }
}
