import { Images, ImagePlus, Map as MapIcon, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { HashRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { NewShotDialog } from './components/NewShotDialog.tsx'
import { ShotDialog } from './components/ShotDialog.tsx'
import { pickFiles } from './lib/files.ts'
import { useLibrary } from './lib/store.ts'
import { LibraryScreen } from './screens/LibraryScreen.tsx'
import { MapScreen } from './screens/MapScreen.tsx'

export default function App() {
  const init = useLibrary((s) => s.init)
  useEffect(() => {
    void init()
  }, [init])

  return (
    <HashRouter>
      <div className="app">
        <Header />
        <main className="app__main">
          <Routes>
            <Route path="/" element={<MapScreen />} />
            <Route path="/library" element={<LibraryScreen />} />
          </Routes>
        </main>
        <DropTarget />
        <Notices />
        <ShotDialog />
        <NewShotDialog />
      </div>
    </HashRouter>
  )
}

function Header() {
  const total = useLibrary((s) => s.shots.length)
  return (
    <header className="header">
      <Link to="/" className="brand" aria-label="Minecraft the Map — home">
        <svg className="brand__mark" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2.5" y="2.5" width="19" height="19" rx="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M2.5 9.5h19M2.5 15.5h19M8.5 2.5v19M14.5 2.5v19" stroke="currentColor" strokeWidth="1" opacity=".35" />
          <rect x="12.5" y="7.5" width="4" height="4" fill="var(--accent)" />
        </svg>
        <span className="brand__name">
          Minecraft <em>the Map</em>
        </span>
      </Link>

      <nav className="nav" aria-label="Screens">
        <NavLink to="/" end className="nav__item">
          <MapIcon size={16} />
          Map
        </NavLink>
        <NavLink to="/library" className="nav__item">
          <Images size={16} />
          Library
          {total > 0 && <span className="nav__count">{total}</span>}
        </NavLink>
      </nav>

      <button type="button" className="button button--primary header__add" onClick={pickFiles}>
        <ImagePlus size={17} />
        <span>Add screenshots</span>
      </button>
    </header>
  )
}

/** Accepts screenshots dropped anywhere on the window, or pasted from the clipboard. */
function DropTarget() {
  const addFiles = useLibrary((s) => s.addFiles)
  const [active, setActive] = useState(false)
  const depth = useRef(0)

  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false

    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth.current++
      setActive(true)
    }
    const onOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault()
    }
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setActive(false)
    }
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      depth.current = 0
      setActive(false)
      addFiles(Array.from(event.dataTransfer?.files ?? []))
    }
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? [])
      if (files.length > 0) addFiles(files)
    }

    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('paste', onPaste)
    }
  }, [addFiles])

  if (!active) return null
  return (
    <div className="drop-overlay" aria-hidden="true">
      <div className="drop-overlay__card">
        <ImagePlus size={28} />
        <strong>Drop to add to your map</strong>
        <span>Coordinates are read on this device — nothing is uploaded.</span>
      </div>
    </div>
  )
}

/** Import progress and result messages, bottom-centre. */
function Notices() {
  const progress = useLibrary((s) => s.progress)
  const toasts = useLibrary((s) => s.toasts)
  const dismiss = useLibrary((s) => s.dismissToast)
  const { pathname } = useLocation()

  return (
    <div className="notices" role="status" aria-live="polite">
      {progress && (
        <div className="notice">
          <span className="spinner" aria-hidden="true" />
          <span>
            Reading coordinates… {Math.min(progress.done + 1, progress.total)} of {progress.total}
          </span>
          <span className="notice__bar" aria-hidden="true">
            <span style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </span>
        </div>
      )}
      {toasts.map((toast) => (
        <div key={toast.id} className={`notice notice--${toast.tone}`}>
          <span>{toast.text}</span>
          {toast.action && toast.action.to !== pathname && (
            <Link className="notice__action" to={toast.action.to} onClick={() => dismiss(toast.id)}>
              {toast.action.label}
            </Link>
          )}
          <button type="button" className="notice__close" onClick={() => dismiss(toast.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
