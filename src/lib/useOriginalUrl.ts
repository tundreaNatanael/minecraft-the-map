import { useEffect, useState } from 'react'
import { getOriginal } from './db.ts'

/** Object URL for a screenshot's full-size original, loaded from storage on demand. */
export function useOriginalUrl(id: string): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let alive = true
    let created: string | undefined
    void getOriginal(id).then((blob) => {
      if (!alive || !blob) return
      created = URL.createObjectURL(blob)
      setUrl(created)
    })
    return () => {
      alive = false
      if (created) URL.revokeObjectURL(created)
    }
  }, [id])
  return url
}
