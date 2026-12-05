import { DIMENSIONS, type Dimension } from '../lib/types.ts'

interface Props {
  value: Dimension
  onChange: (dimension: Dimension) => void
  /** Number of located screenshots per dimension, shown next to each label. */
  counts?: Record<string, number>
}

export function DimensionSwitch({ value, onChange, counts }: Props) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Dimension">
      {DIMENSIONS.map((d) => (
        <button
          key={d.id}
          type="button"
          role="radio"
          aria-checked={d.id === value}
          className={`segmented__item${d.id === value ? ' is-active' : ''}`}
          onClick={() => onChange(d.id)}
        >
          <span className="dimension-dot" data-dimension={d.id} />
          {d.label}
          {counts && <span className="segmented__count">{counts[d.id] ?? 0}</span>}
        </button>
      ))}
    </div>
  )
}
