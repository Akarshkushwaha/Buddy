import { useEffect, useState } from 'react'

/** The width of the window in CSS pixels. */
export function useWidth(): number {
  const [width, setWidth] = useState(innerWidth)
  useEffect(() => {
    const onResize = () => setWidth(innerWidth)
    addEventListener('resize', onResize)
    return () => removeEventListener('resize', onResize)
  }, [])
  return width
}
