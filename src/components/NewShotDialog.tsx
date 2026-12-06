import { useEffect, useMemo, useRef, useState } from 'react'
import { formatBlock, plural } from '../lib/format.ts'
import { useLibrary } from '../lib/store.ts'
import { dimensionLabel, dimensionOf, type Shot } from '../lib/types.ts'
import { useOriginalUrl } from '../lib/useOriginalUrl.ts'

/**
 * Opens for every newly added screenshot, one at a time, and stays until it
 * has a title (or the user decides not to add it after all).
 */
export function NewShotDialog() {
  const shots = useLibrary((s) => s.shots)
  const pending = useMemo(
    () => shots.filter((s) => s.pendingDetails).sort((a, b) => a.addedAt - b.addedAt),
    [shots],
  )
  const shot = pending[0]
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (shot && !dialog.open) dialog.showModal()
    if (!shot && dialog.open) dialog.close()
  }, [shot])

  return (
    <dialog
      ref={ref}
      className="new-shot"
      aria-labelledby="new-shot-heading"
      // A title is required, so Escape must not dismiss the dialog…
      {...{ closedby: 'none' }}
      onCancel={(event) => event.preventDefault()}
      // …and where the browser closes it anyway, bring it straight back.
      onClose={(event) => {
        if (useLibrary.getState().shots.some((s) => s.pendingDetails)) event.currentTarget.showModal()
      }}
    >
      {shot && <NewShotForm key={shot.id} shot={shot} waiting={pending.length - 1} />}
    </dialog>
  )
}

function NewShotForm({ shot, waiting }: { shot: Shot; waiting: number }) {
  const thumb = useLibrary((s) => s.thumbs[shot.id])
  const updateShot = useLibrary((s) => s.updateShot)
  const removeShot = useLibrary((s) => s.removeShot)
  const original = useOriginalUrl(shot.id)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [touched, setTouched] = useState(false)
  const valid = title.trim().length > 0

  return (
    <form
      className="new-shot__form"
      onSubmit={(event) => {
        event.preventDefault()
        setTouched(true)
        if (!valid) return
        updateShot(shot.id, {
          name: title.trim(),
          description: description.trim() || undefined,
          pendingDetails: undefined,
        })
      }}
    >
      <div className="new-shot__image">
        <img src={original ?? thumb} alt="The screenshot you just added" />
      </div>

      <div className="new-shot__body">
        <div className="new-shot__head">
          <h2 id="new-shot-heading">New screenshot</h2>
          {waiting > 0 && <span className="new-shot__waiting">{plural(waiting, 'more')} after this</span>}
        </div>

        <Reading shot={shot} />

        <label className="field">
          <span className="field__label">Title</span>
          <input
            className="input"
            autoFocus
            maxLength={80}
            placeholder="What is this place?"
            autoComplete="off"
            value={title}
            aria-invalid={touched && !valid}
            aria-describedby={touched && !valid ? 'new-shot-title-error' : undefined}
            onChange={(event) => setTitle(event.target.value)}
          />
          {touched && !valid && (
            <span className="field__error" id="new-shot-title-error">
              Give the screenshot a title to save it.
            </span>
          )}
        </label>

        <label className="field">
          <span className="field__label">
            Description <span className="field__optional">optional</span>
          </span>
          <textarea
            className="textarea"
            rows={3}
            maxLength={500}
            placeholder="Anything worth remembering about it"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>

        <div className="new-shot__actions">
          <button type="button" className="button button--quiet" onClick={() => void removeShot(shot.id)}>
            Don’t add
          </button>
          <button type="submit" className="button button--primary">
            {waiting > 0 ? 'Save and next' : 'Save'}
          </button>
        </div>
      </div>
    </form>
  )
}

/** What the coordinate reader made of this screenshot. */
function Reading({ shot }: { shot: Shot }) {
  if (shot.status === 'scanning') {
    return (
      <p className="reading">
        <span className="spinner" aria-hidden="true" /> Reading coordinates…
      </p>
    )
  }
  if (!shot.coords) {
    return <p className="reading">No coordinates found. It will be kept in the library, and you can add them later.</p>
  }
  return (
    <p className="reading reading--found">
      <span className="dimension-dot" data-dimension={dimensionOf(shot)} />
      <span className="reading__coords">
        {formatBlock(shot.coords.x)}, {formatBlock(shot.coords.y)}, {formatBlock(shot.coords.z)}
      </span>
      <span>{dimensionLabel(dimensionOf(shot))}</span>
    </p>
  )
}
