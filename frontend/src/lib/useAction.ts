import { useCallback, useState } from 'react'
import { errorMessage } from './api'

/** Run something the person asked for and keep a readable error if it fails. */
export function useAction() {
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async (action: () => Promise<unknown>, fallback: string): Promise<boolean> => {
    setError(null)
    try {
      await action()
      return true
    } catch (e) {
      setError(errorMessage(e, fallback))
      return false
    }
  }, [])
  return { error, run }
}
