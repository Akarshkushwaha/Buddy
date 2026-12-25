import { type ReactNode, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * Draws into the bubble's own small window. It belongs to this page, so it needs no process of its own, and Buddy's window
 * never has to change its size, which would make him jump.
 */
export function BubbleWindow({ children }: { children: ReactNode }) {
  const [root, setRoot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    const child = window.open('about:blank', 'bubble')
    if (!child) return
    const page = child.document
    page.title = 'Buddy says'
    for (const style of document.querySelectorAll('style, link[rel=stylesheet]')) page.head.append(page.importNode(style, true))
    page.body.style.background = 'transparent'
    const host = page.createElement('div')
    page.body.replaceChildren(host)

    // The light of the hour is set on this page and has to reach the other one.
    const copyLight = () => {
      for (const { name, value } of document.documentElement.attributes) page.documentElement.setAttribute(name, value)
      page.documentElement.style.colorScheme = 'normal'
    }
    copyLight()
    const observer = new MutationObserver(copyLight)
    observer.observe(document.documentElement, { attributes: true })
    setRoot(host)
    return () => observer.disconnect()
  }, [])

  return root && createPortal(children, root)
}
