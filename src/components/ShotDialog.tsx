import { Check, Copy, MapPin, RefreshCw, Trash2, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatBytes, formatDateTime, teleportText } from '../lib/format.ts'
import { useLibrary } from '../lib/store.ts'
import { dimensionOf, needsReview, type Coords, type Shot } from '../lib/types.ts'
import { useOriginalUrl } from '../lib/useOriginalUrl.ts'
import { DimensionSwitch } from './DimensionSwitch.tsx'

/** Full-size view of one screenshot, with its coordinates and actions. */
export function ShotDialog() {
  const openId = useLibrary((s) => s.openShotId)
  const shot = useLibrary((s) => s.shots.find((x) => x.id === s.openShotId))
  const openShot = useLibrary((s) => s.openShot)
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (shot && !dialog.open) {
      dialog.showModal()
      // Start on the dialog itself, not inside the name field.
      dialog.focus()
    }
    if (!shot && dialog.open) dialog.close()
  }, [shot])

  return (
    <dialog
      ref={ref}
      className="shot"
      tabIndex={-1}
      aria-label={shot ? shot.name : 'Screenshot'}
      onClose={() => openShot(null)}
      onClick={(event) => {
        if (event.target === event.currentTarget) openShot(null)
      }}
    >
      {shot && <ShotDetails key={openId} shot={shot} onClose={() => openShot(null)} />}
    </dialog>
  )
}

const asText = (value: number | undefined) => (value === undefined ? '' : String(Number(value.toFixed(3))))
const asNumber = (text: string) => {
  const cleaned = text.trim().replace(',', '.').replace('−', '-')
  return cleaned === '' || !Number.isFinite(Number(cleaned)) ? undefined : Number(cleaned)
}

function ShotDetails({ shot, onClose }: { shot: Shot; onClose: () => void }) {
  const thumb = useLibrary((s) => s.thumbs[shot.id])
  const updateShot = useLibrary((s) => s.updateShot)
  const removeShot = useLibrary((s) => s.removeShot)
  const rescan = useLibrary((s) => s.rescan)
  const focusOnMap = useLibrary((s) => s.focusOnMap)
  const navigate = useNavigate()
  const original = useOriginalUrl(shot.id)

  const [name, setName] = useState(shot.name)
  const [description, setDescription] = useState(shot.description ?? '')
  const [fields, setFields] = useState({ x: asText(shot.coords?.x), y: asText(shot.coords?.y), z: asText(shot.coords?.z) })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [copied, setCopied] = useState(false)

  // A fresh reading (after "Read again") replaces whatever is in the fields.
  const stamp = `${shot.status}:${shot.coords?.x}:${shot.coords?.y}:${shot.coords?.z}`
  const [seenStamp, setSeenStamp] = useState(stamp)
  if (stamp !== seenStamp) {
    setSeenStamp(stamp)
    setFields({ x: asText(shot.coords?.x), y: asText(shot.coords?.y), z: asText(shot.coords?.z) })
  }

  const typed = { x: asNumber(fields.x), y: asNumber(fields.y), z: asNumber(fields.z) }
  const complete = typed.x !== undefined && typed.y !== undefined && typed.z !== undefined
  const blank = fields.x.trim() === '' && fields.y.trim() === '' && fields.z.trim() === ''
  const changed =
    fields.x !== asText(shot.coords?.x) || fields.y !== asText(shot.coords?.y) || fields.z !== asText(shot.coords?.z)
  const scanning = shot.status === 'scanning'

  const saveCoords = () => {
    if (!complete) return
    updateShot(shot.id, {
      coords: typed as Coords,
      dimension: dimensionOf(shot),
      source: 'manual',
      verified: true,
    })
  }
  const clearCoords = () => {
    updateShot(shot.id, { coords: undefined, dimension: undefined, source: undefined, verified: undefined })
  }

  const copy = async () => {
    if (!shot.coords) return
    try {
      await navigator.clipboard.writeText(teleportText(shot.coords))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <div className="shot__layout">
      <div className="shot__image">
        <img src={original ?? thumb} alt={`Screenshot: ${shot.name}`} />
      </div>

      <div className="shot__panel">
        <div className="shot__top">
          <input
            className="shot__name"
            value={name}
            aria-label="Title"
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => {
              const next = name.trim() || shot.name
              setName(next)
              if (next !== shot.name) updateShot(shot.id, { name: next })
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <textarea
          className="textarea shot__description"
          rows={3}
          maxLength={500}
          placeholder="Add a description"
          aria-label="Description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          onBlur={() => {
            const next = description.trim()
            setDescription(next)
            if (next !== (shot.description ?? '')) updateShot(shot.id, { description: next || undefined })
          }}
        />

        <section className="shot__section">
          <h3>Coordinates</h3>
          <Status shot={shot} onConfirm={() => updateShot(shot.id, { verified: true })} />

          <form
            className="coord-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (blank && shot.coords) clearCoords()
              else saveCoords()
            }}
          >
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={axis} className="coord-field">
                <span>{axis.toUpperCase()}</span>
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="—"
                  disabled={scanning}
                  value={fields[axis]}
                  onChange={(event) => setFields({ ...fields, [axis]: event.target.value })}
                />
              </label>
            ))}
            {changed && (
              <div className="coord-form__actions">
                {!blank && !complete && <span className="hint">Enter X, Y and Z as numbers.</span>}
                <button
                  type="button"
                  className="button button--small button--quiet"
                  onClick={() => setFields({ x: asText(shot.coords?.x), y: asText(shot.coords?.y), z: asText(shot.coords?.z) })}
                >
                  Cancel
                </button>
                <button type="submit" className="button button--small button--primary" disabled={!(complete || (blank && shot.coords))}>
                  {blank && shot.coords ? 'Remove coordinates' : 'Save'}
                </button>
              </div>
            )}
          </form>

          {shot.coords && (
            <DimensionSwitch value={dimensionOf(shot)} onChange={(dimension) => updateShot(shot.id, { dimension })} />
          )}
        </section>

        <section className="shot__section shot__actions">
          {shot.coords && (
            <>
              <button
                type="button"
                className="button button--primary"
                onClick={() => {
                  focusOnMap(shot.id)
                  navigate('/')
                }}
              >
                <MapPin size={16} /> Show on map
              </button>
              <button type="button" className="button" onClick={copy}>
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? 'Copied' : 'Copy X Y Z'}
              </button>
            </>
          )}
          <button type="button" className="button" disabled={scanning} onClick={() => void rescan(shot.id)}>
            <RefreshCw size={16} className={scanning ? 'spin' : undefined} /> Read again
          </button>
        </section>

        <dl className="shot__facts">
          <div>
            <dt>File</dt>
            <dd>{shot.fileName}</dd>
          </div>
          <div>
            <dt>Taken</dt>
            <dd>{formatDateTime(shot.takenAt)}</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>
              {shot.width} × {shot.height} · {formatBytes(shot.bytes)}
            </dd>
          </div>
        </dl>

        <div className="shot__danger">
          {confirmDelete ? (
            <>
              <span>Delete this screenshot from the library?</span>
              <button type="button" className="button button--small" onClick={() => setConfirmDelete(false)}>
                Keep
              </button>
              <button type="button" className="button button--small button--danger" onClick={() => void removeShot(shot.id)}>
                Delete
              </button>
            </>
          ) : (
            <button type="button" className="button button--small button--quiet" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={15} /> Delete
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Status({ shot, onConfirm }: { shot: Shot; onConfirm: () => void }) {
  if (shot.status === 'scanning') {
    return (
      <p className="status">
        <span className="spinner" aria-hidden="true" /> Reading coordinates from the screenshot…
      </p>
    )
  }
  if (!shot.coords) {
    return <p className="status">None found in this screenshot. Type them in to place it on the map.</p>
  }
  if (needsReview(shot)) {
    return (
      <div className="status status--warn">
        <TriangleAlert size={16} aria-hidden="true" />
        <p>
          Read from the screenshot, but the reading could not be double-checked. Compare it with the image and correct it
          if needed.
        </p>
        <button type="button" className="button button--small" onClick={onConfirm}>
          Looks right
        </button>
      </div>
    )
  }
  return (
    <p className="status status--ok">
      <Check size={15} aria-hidden="true" />
      {shot.source === 'manual' ? 'Entered by hand.' : 'Read from the screenshot and double-checked.'}
    </p>
  )
}
