import { useLibrary } from './store.ts'

/** Opens the system file picker and imports whatever images are chosen. */
export function pickFiles(): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = true
  input.hidden = true
  input.addEventListener('change', () => {
    useLibrary.getState().addFiles(Array.from(input.files ?? []))
    input.remove()
  })
  input.addEventListener('cancel', () => input.remove())
  document.body.append(input)
  input.click()
}
