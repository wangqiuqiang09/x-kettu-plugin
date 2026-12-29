'use strict'
function createNavigation(host, tr, show) {
  const back = document.querySelector('#back')
  const forward = document.querySelector('#forward')
  back.title = back.ariaLabel = tr('后退', 'Back')
  forward.title = forward.ariaLabel = tr('前进', 'Forward')
  const [visited, next] = (host?.params.trail || '').split(':')
  let past = visited ? visited.split(',') : []
  let future = next ? next.split(',') : []
  let previousPage = false
  let nextPage = false
  const current = () => past[past.length - 1]
  function update() {
    back.disabled = past.length < 2 && !previousPage
    forward.disabled = !future.length && !nextPage
  }
  function state() {
    return { trail: past.join(',') + ':' + future.join(','), nextPage }
  }
  function move(direction) {
    if (direction === 'back' && past.length > 1) future.push(past.pop())
    else if (direction === 'forward' && future.length) past.push(future.pop())
    else {
      host?.postMessage({ type: 'travel', direction, ...state() })
      return
    }
    show(current())
    update()
  }
  back.onclick = () => move('back')
  forward.onclick = () => move('forward')
  document.addEventListener('keydown', (event) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.target instanceof Element && event.target.matches('input, textarea'))) return
    const button = event.key === 'ArrowLeft' ? back : event.key === 'ArrowRight' ? forward : null
    if (!button || button.disabled) return
    event.preventDefault()
    button.click()
  })
  update()
  return {
    state,
    links(links) {
      previousPage = links.back
      nextPage = links.forward
      update()
    },
    start(ids) {
      past = past.filter((id) => ids.includes(id))
      future = future.filter((id) => ids.includes(id))
      if (!past.length) past.push(ids[0])
      show(current())
      update()
    },
    visit(id) {
      if (current() === id) return
      past = [...past.slice(-13), id]
      future = []
      nextPage = false
      show(id)
      update()
    },
  }
}
