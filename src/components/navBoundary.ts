/** Mark when the whole strip has passed above the viewport, including after scroll restoration. */
export function observeNavBoundary(element: HTMLSpanElement | null) {
  if (!element) return
  if (typeof IntersectionObserver === 'undefined') {
    element.setAttribute('data-past', '')
    return
  }

  const observer = new IntersectionObserver(([entry]) => {
    element.toggleAttribute('data-past', !entry.isIntersecting && entry.boundingClientRect.bottom <= 0)
  })
  observer.observe(element)
  return () => observer.disconnect()
}
