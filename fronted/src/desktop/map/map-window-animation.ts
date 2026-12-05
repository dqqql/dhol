export function animateMapWindow(element: HTMLElement, from?: DOMRect) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const to = element.getBoundingClientRect()
  return element.animate(from ? [
    { transformOrigin: 'top left', transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})` },
    { transformOrigin: 'top left', transform: 'none' },
  ] : [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.92)' }], {
    duration: from ? 280 : 180, easing: 'cubic-bezier(.22, 1, .36, 1)',
  })
}
