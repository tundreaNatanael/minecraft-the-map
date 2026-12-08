import { EyeOff, Sprout } from 'lucide-react'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { biomeTiles } from '../lib/biomes/tiles.ts'
import { VERSIONS, parseSeed } from '../lib/biomes/world.ts'
import { useLibrary } from '../lib/store.ts'

/** The button on the map that holds the world's seed, and the form behind it. */
export function SeedControl() {
  const world = useLibrary((s) => s.world)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  useSyncExternalStore(biomeTiles.subscribe, biomeTiles.getVersion)

  const seed = world.seed.trim()
  const showing = seed !== '' && world.visible

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const close = () => {
    setOpen(false)
    buttonRef.current?.focus()
  }

  return (
    <div className="seed" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`seed__button${showing ? ' is-active' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {showing && biomeTiles.busy ? <span className="spinner" /> : <Sprout size={15} />}
        {seed === '' ? (
          'Biomes'
        ) : (
          <>
            <span className="seed__label">Seed</span>
            <span className="seed__value">{seed}</span>
            {!world.visible && <EyeOff size={14} aria-label="Biomes hidden" />}
          </>
        )}
      </button>
      {open && <SeedForm onClose={close} />}
    </div>
  )
}

function SeedForm({ onClose }: { onClose: () => void }) {
  const world = useLibrary((s) => s.world)
  const setWorld = useLibrary((s) => s.setWorld)
  const [seed, setSeed] = useState(world.seed)
  const [version, setVersion] = useState(world.version)
  const [largeBiomes, setLargeBiomes] = useState(world.largeBiomes)
  const id = useId()

  const typed = seed.trim()
  const number = parseSeed(typed)
  const hashed = number !== null && String(number) !== typed.replace(/^\+/, '')
  const hadSeed = world.seed.trim() !== ''

  return (
    <form
      className="seed__panel"
      role="dialog"
      aria-label="World seed"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
      }}
      onSubmit={(event) => {
        event.preventDefault()
        setWorld({ seed: typed, version, largeBiomes, visible: true })
        onClose()
      }}
    >
      <div className="field">
        <label className="field__label" htmlFor={`${id}-seed`}>
          World seed
        </label>
        <input
          id={`${id}-seed`}
          className="input seed__input"
          value={seed}
          onChange={(event) => setSeed(event.target.value)}
          placeholder="-4172144997902289642"
          autoComplete="off"
          spellCheck={false}
          autoFocus
        />
        <p className="seed__hint">
          {hashed ? (
            <>
              Text seeds become a number, as in the game: <code>{String(number)}</code>
            </>
          ) : (
            <>
              Type <code>/seed</code> in the game's chat to find it.
            </>
          )}
        </p>
      </div>

      <div className="field">
        <label className="field__label" htmlFor={`${id}-version`}>
          Version the world was created in
        </label>
        <select
          id={`${id}-version`}
          className="input"
          value={version}
          onChange={(event) => setVersion(event.target.value)}
        >
          {VERSIONS.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </div>

      <label className="seed__check">
        <input type="checkbox" checked={largeBiomes} onChange={(event) => setLargeBiomes(event.target.checked)} />
        Large Biomes world
      </label>

      {biomeTiles.failure && <p className="field__error">{biomeTiles.failure}</p>}

      <div className="seed__actions">
        {hadSeed && world.visible && (
          <button
            type="button"
            className="button button--small button--quiet"
            onClick={() => {
              setWorld({ visible: false })
              onClose()
            }}
          >
            Hide biomes
          </button>
        )}
        <button type="submit" className="button button--small button--primary" disabled={typed === '' && !hadSeed}>
          {typed === '' && hadSeed ? 'Remove seed' : 'Show biomes'}
        </button>
      </div>
    </form>
  )
}
