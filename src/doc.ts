import '@fontsource-variable/archivo/standard.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/controls.css'
import './styles/about.css'
import './styles/doc.css'
import { withdraw } from './pro/pro'
import { countVisit } from './visit'

/** The withdrawal form. Sent from here because the page's own rules forbid forms that go anywhere by themselves. */
const form = document.querySelector<HTMLFormElement>('form.withdraw')
// That page holds a buyer's name, order and email address: Google is not let in there.
if (!form) countVisit()
form?.addEventListener('submit', async (event) => {
  event.preventDefault()
  const said = form.querySelector<HTMLElement>('[role=status]')!
  const button = form.querySelector('button')!
  const field = (name: string) => String(new FormData(form).get(name)).trim()
  const body = { name: field('name'), order: field('order'), email: field('email') }
  button.disabled = true
  said.textContent = 'Sending…'
  const status = await withdraw(body).then((r) => r.status, () => 0)
  button.disabled = false
  if (status === 200) {
    form.replaceChildren(said)
    said.textContent = `We have your withdrawal. A confirmation is on its way to ${body.email}.`
  } else if (status === 400) said.textContent = 'Please check the three fields. Name and order can’t contain links.'
  else if (status === 429) said.textContent = 'Too many tries. Wait a minute, then send it again.'
  else said.textContent = 'It did not go through. Try again, or write to the address above. That counts just the same.'
})
