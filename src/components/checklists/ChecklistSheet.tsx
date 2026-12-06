import type { ChecklistLine } from '@/lib/checklists'

// The printable checklist. Always light colors so it looks the same on screen and on paper.
export default function ChecklistSheet({
  title,
  category,
  description,
  items,
}: {
  title: string
  category?: string | null
  description?: string | null
  items: ChecklistLine[]
}) {
  const numbers = new Map<string, number>()
  items.filter((l) => l.kind === 'item').forEach((l, i) => numbers.set(l.id, i + 1))
  return (
    <article className="cl-sheet">
      <header className="cl-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/snow-goose-logo.png" alt="Snow Goose Inn" className="cl-logo" />
        <div className="cl-head-text">
          <div className="cl-inn">Snow Goose Inn · West Dover, Vermont</div>
          <h2 className="cl-title">{title || 'Untitled checklist'}</h2>
          {category ? <div className="cl-cat">{category}</div> : null}
        </div>
      </header>
      <div className="cl-fields">
        <span>Date <i /></span>
        <span>Completed by <i /></span>
        <span>Room / area <i /></span>
      </div>
      {description ? <p className="cl-desc">{description}</p> : null}
      {items.length === 0 ? (
        <p className="cl-empty">No items yet.</p>
      ) : (
        <ul className="cl-list">
          {items.map((l) => {
            if (l.kind === 'heading') {
              return (
                <li key={l.id} className="cl-h">
                  {l.text}
                </li>
              )
            }
            return (
              <li key={l.id} className="cl-item">
                <span className="cl-box" aria-hidden="true" />
                <span className="cl-num">{numbers.get(l.id)}.</span>
                <span>{l.text}</span>
              </li>
            )
          })}
        </ul>
      )}
      <footer className="cl-foot">
        <span>Notes</span>
        <i />
        <i />
        <i />
      </footer>
    </article>
  )
}
