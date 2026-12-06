import { ImagePlus, Search, TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { pickFiles } from '../lib/files.ts'
import { formatBlock, formatDate, plural } from '../lib/format.ts'
import { useLibrary } from '../lib/store.ts'
import { dimensionLabel, dimensionOf, needsReview, type Shot } from '../lib/types.ts'

type Filter = 'all' | 'located' | 'unlocated' | 'review'
type Sort = 'newest' | 'oldest' | 'name'

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'located', label: 'On the map' },
  { id: 'unlocated', label: 'No coordinates' },
  { id: 'review', label: 'To check' },
]

const matches: Record<Filter, (shot: Shot) => boolean> = {
  all: () => true,
  located: (s) => Boolean(s.coords),
  unlocated: (s) => !s.coords && s.status === 'done',
  review: needsReview,
}

export function LibraryScreen() {
  const shots = useLibrary((s) => s.shots)
  const ready = useLibrary((s) => s.ready)
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('newest')

  const requested = params.get('filter') as Filter | null
  const filter: Filter = requested && requested in matches ? requested : 'all'

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.id, shots.filter(matches[f.id]).length])) as Record<Filter, number>,
    [shots],
  )

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list = shots.filter(matches[filter]).filter((s) => {
      if (!needle) return true
      const coords = s.coords ? `${Math.floor(s.coords.x)} ${Math.floor(s.coords.y)} ${Math.floor(s.coords.z)}` : ''
      return `${s.name} ${s.description ?? ''} ${s.fileName} ${coords}`.toLowerCase().includes(needle)
    })
    const order: Record<Sort, (a: Shot, b: Shot) => number> = {
      newest: (a, b) => b.takenAt - a.takenAt,
      oldest: (a, b) => a.takenAt - b.takenAt,
      name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
    }
    return list.sort(order[sort])
  }, [shots, filter, query, sort])

  if (ready && shots.length === 0) {
    return (
      <div className="library">
        <div className="library-empty">
          <ImagePlus size={30} aria-hidden="true" />
          <h1>No screenshots yet</h1>
          <p>
            Drop Minecraft screenshots anywhere on this window, paste one from the clipboard, or choose files. Shots that
            show the coordinates (press F3 in game) are pinned on the map; the rest are simply kept here.
          </p>
          <button type="button" className="button button--primary" onClick={pickFiles}>
            <ImagePlus size={17} /> Add screenshots
          </button>
          <small>Everything stays in this browser. Nothing is uploaded.</small>
        </div>
      </div>
    )
  }

  return (
    <div className="library">
     <div className="library__inner">
      <div className="library__head">
        <div>
          <h1>Library</h1>
          <p className="library__summary">
            {plural(shots.length, 'screenshot')} · {counts.located} on the map
            {counts.unlocated > 0 && ` · ${counts.unlocated} without coordinates`}
          </p>
        </div>

        <div className="library__tools">
          <label className="search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search title, description or coordinates"
              aria-label="Search screenshots"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <select className="select" aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name</option>
          </select>
        </div>
      </div>

      <div className="segmented segmented--flat" role="radiogroup" aria-label="Show">
        {FILTERS.filter((f) => f.id !== 'review' || counts.review > 0 || filter === 'review').map((f) => (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={f.id === filter}
            className={`segmented__item${f.id === filter ? ' is-active' : ''}`}
            onClick={() => setParams(f.id === 'all' ? {} : { filter: f.id }, { replace: true })}
          >
            {f.label}
            <span className="segmented__count">{counts[f.id]}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="library__none">
          {query ? `Nothing matches “${query}”.` : 'No screenshots in this group.'}
        </p>
      ) : (
        <ul className="cards">
          {visible.map((shot) => (
            <li key={shot.id}>
              <ShotCard shot={shot} />
            </li>
          ))}
        </ul>
      )}
     </div>
    </div>
  )
}

function ShotCard({ shot }: { shot: Shot }) {
  const thumb = useLibrary((s) => s.thumbs[shot.id])
  const openShot = useLibrary((s) => s.openShot)

  return (
    <button type="button" className="card" onClick={() => openShot(shot.id)}>
      <span className="card__image">
        {thumb && <img src={thumb} alt="" loading="lazy" />}
        {shot.status === 'scanning' ? (
          <span className="badge">
            <span className="spinner" aria-hidden="true" /> Reading…
          </span>
        ) : shot.coords ? (
          <span className="badge badge--coords" title={dimensionLabel(dimensionOf(shot))}>
            <span className="dimension-dot" data-dimension={dimensionOf(shot)} />
            {formatBlock(shot.coords.x)}, {formatBlock(shot.coords.y)}, {formatBlock(shot.coords.z)}
            {needsReview(shot) && <TriangleAlert className="badge__warn" size={13} aria-label="Reading not double-checked" />}
          </span>
        ) : (
          <span className="badge badge--muted">No coordinates</span>
        )}
      </span>
      <span className="card__meta">
        <span className="card__name">{shot.name}</span>
        <span className="card__date">{formatDate(shot.takenAt)}</span>
      </span>
      {shot.description && <span className="card__description">{shot.description}</span>}
    </button>
  )
}
