const $ = id => document.getElementById(id)
const dialog = /** @type {HTMLDialogElement} */ ($('creator'))
const form = /** @type {HTMLFormElement} */ ($('create-form'))
const kinds = /** @type {HTMLSelectElement} */ ($('create-kind'))
const fields = $('create-fields')
const status = $('create-status')
const submit = /** @type {HTMLButtonElement} */ ($('create-submit'))
const retry = $('create-retry')
const hide = /** @type {HTMLButtonElement} */ ($('create-hide'))
const close = /** @type {HTMLButtonElement} */ ($('create-close'))
const drafts = new Map()
let project
let schema
let request = 0
let submitting = false
let send
let tr

function message(text, error) {
  status.textContent = text
  status.classList.toggle('create-error', error)
}

function sendForm(type) {
  const kind = kinds.value
  const values = {}
  for (const field of schema?.fields || []) {
    const draft = drafts.get(kind)
    if (field.visible && !field.unavailable && draft?.has(field.id)) values[field.id] = draft.get(field.id)
  }
  submitting = type === 'form-submit'
  hide.disabled = close.disabled = submitting
  kinds.disabled = submitting || kinds.options.length < 2
  fields.inert = submitting
  submit.disabled = true
  retry.hidden = true
  message(submitting ? tr('正在创建…', 'Creating…') : tr('加载中…', 'Loading…'), false)
  try {
    send(type, { project: project.id, kind, request: ++request, values })
  } catch (error) {
    receiveForm({ request, error: String(error) })
  }
}

function loadKind() {
  schema = null
  fields.replaceChildren()
  $('create-hint').textContent = ''
  dialog.querySelector('.create-scroll').scrollTop = 0
  sendForm('form-load')
}

function initialValue(field) {
  const value = field.initial
  if (value == null) return ''
  if (field.kind === 'float') return String(value / 100000)
  if (field.kind === 'date' && typeof value === 'number') {
    const day = new Date(value * 1000)
    return new Date(day.getTime() - day.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  }
  if (Array.isArray(value) && field.kind === 'links') return value.join(', ')
  return value
}

function editor(field, value) {
  const owner = schema
  const { kind, choices } = field
  const many = kind === 'choices' || kind === 'members'
  const multiline = ['lines', 'markdown', 'links'].includes(kind)
  const input = document.createElement(choices.length ? 'select' : multiline ? 'textarea' : 'input')
  if (input instanceof HTMLSelectElement) {
    input.multiple = many
    if (many) input.size = Math.min(5, choices.length)
    else input.add(new Option(tr('请选择', 'Select…'), ''))
    const selected = new Set(Array.isArray(value) ? value : [value])
    for (const option of choices) input.add(new Option(option.name, option.id, false, selected.has(option.id)))
  } else {
    if (input instanceof HTMLInputElement) {
      if (kind === 'date') input.type = 'date'
      if (kind === 'integer' || kind === 'float') {
        input.type = 'number'
        input.step = kind === 'integer' ? '1' : '0.00001'
      }
    } else {
      input.rows = kind === 'markdown' ? 6 : 3
    }
    if (kind === 'title') input.maxLength = 1024
    if (kind === 'markdown') input.placeholder = tr('支持 Markdown', 'Markdown supported')
    if (kind === 'link' || kind === 'links') input.placeholder = tr('工作项编号或链接', 'Issue key or URL')
    input.value = value
  }
  input.required = field.required
  input.name = field.id
  input.oninput = () => {
    if (owner !== schema) return
    input.setCustomValidity('')
    const entered = input instanceof HTMLSelectElement && many ? Array.from(input.selectedOptions, option => option.value) : input.value
    drafts.get(schema.kind).set(field.id, entered)
    if (!schema.formID) message('', false)
  }
  input.onchange = () => {
    if (owner === schema && schema.formID && !input.validity.badInput && !submitting) sendForm('form-compute')
  }
  return input
}

function render() {
  const draft = drafts.get(schema.kind)
  const focused = document.activeElement?.getAttribute('name')
  const offset = dialog.querySelector('.create-scroll').scrollTop
  fields.replaceChildren()
  let blocked = false
  for (const field of schema.fields) {
    if (!field.visible) {
      draft.delete(field.id)
      continue
    }
    const label = document.createElement('label')
    const title = document.createElement('span')
    title.textContent = field.name + (field.required ? ' *' : '')
    label.append(title)
    const value = draft.has(field.id) ? draft.get(field.id) : initialValue(field)
    if (field.unavailable) {
      const note = document.createElement('small')
      note.textContent = field.kind === 'unsupported' ? tr('暂不支持此字段', 'Unsupported field') : tr('没有可用选项', 'No options available')
      if (field.required && (field.initial == null || field.initial === '' || field.initial.length === 0)) {
        note.className = 'create-error'
        blocked = true
      }
      label.append(note)
    } else {
      const input = editor(field, value)
      if (input instanceof HTMLSelectElement && input.multiple) title.textContent += tr(' · 按住 Ctrl 或 ⌘ 多选', ' · Ctrl or ⌘ for multiple')
      if (['lines', 'markdown', 'links', 'title', 'choices', 'members'].includes(field.kind)) label.className = 'wide'
      label.append(input)
    }
    fields.append(label)
  }
  dialog.querySelector('.create-scroll').scrollTop = offset
  const previous = focused && form.elements.namedItem(focused)
  if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
  message(blocked ? tr('有必填项无法填写，请检查表单。', 'A required field is unavailable.') : '', blocked)
  submit.disabled = blocked
}

kinds.onchange = loadKind
retry.onclick = loadKind
hide.onclick = close.onclick = () => dialog.close()
dialog.oncancel = e => { if (submitting) e.preventDefault() }
form.onsubmit = e => {
  e.preventDefault()
  if (submitting || submit.disabled || !schema) return
  for (const input of fields.querySelectorAll('[required]')) {
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement || input instanceof HTMLSelectElement)) continue
    if (input.value.trim()) continue
    input.setCustomValidity(tr('请填写此项', 'This field is required'))
    input.reportValidity()
    return
  }
  sendForm('form-submit')
}

export function openCreator(current, post, translate) {
  tr = translate
  send = post
  $('create-heading').textContent = tr('新建工作项', 'New work item') + ' · ' + current.name
  $('kind-label').textContent = tr('工作项类型', 'Issue type')
  close.setAttribute('aria-label', tr('关闭', 'Close'))
  hide.textContent = tr('收起', 'Hide')
  retry.textContent = tr('重新加载', 'Reload')
  submit.textContent = tr('创建', 'Create')
  dialog.showModal()
  if (project?.id === current.id) return
  project = current
  loadKind()
}

export function resetCreator() {
  request++
  project = schema = null
  submitting = false
  drafts.clear()
  dialog.close()
  fields.replaceChildren()
  kinds.replaceChildren()
}

export function receiveForm(data) {
  if (!project || request !== data.request) return
  const wasSubmitting = submitting
  submitting = hide.disabled = close.disabled = fields.inert = false
  if (data.created) {
    resetCreator()
    return true
  }
  if (data.error) {
    if (data.expired) {
      drafts.clear()
      fields.replaceChildren()
      kinds.replaceChildren()
      schema = null
    }
    kinds.disabled = data.uncertain || kinds.options.length < 2
    retry.hidden = data.uncertain || data.expired
    submit.disabled = data.uncertain || !schema || !wasSubmitting
    message(data.uncertain ? tr('创建结果未知，请刷新看板核实。', 'Result unknown. Refresh and check the board.') : data.error, true)
    return
  }
  if (data.form) {
    schema = data.form
    if (!drafts.has(schema.kind)) drafts.set(schema.kind, new Map())
    kinds.replaceChildren()
    for (const type of schema.kinds) kinds.add(new Option(type.name, type.id, false, type.id === schema.kind))
    $('create-hint').textContent = schema.formID ? '' : tr('兼容模式 · 依据详情字段展示，创建范围和必填项由 ONES 最终校验。', 'Compatibility mode · Based on detail fields. ONES checks required fields and permissions.')
  } else schema = { ...schema, fields: data.fields }
  kinds.disabled = kinds.options.length < 2
  render()
}
