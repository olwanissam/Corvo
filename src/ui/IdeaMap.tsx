import { useMemo, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { MAP_ROOM, STAGE_NAMES, THOUGHT_STAGES, currentPhase, isPaused, mapLayout, pairs, relatedTo, standing, tasksDone, titleLines, type Spot, type Thought } from '../core/consider';
import { discussIdea, thoughts } from '../core/thoughts';

/** A screen too narrow or too tall for the wide map. */
const NARROW = '(max-aspect-ratio: 3/2), (max-width: 46rem)';
const watchNarrow = (notify: () => void) => {
  const query = matchMedia(NARROW);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};

/** The dot of an idea, and the ring around it that fills as its plan gets done. */
const DOT = 19;
const RING = DOT + 5;
const ROUND = 2 * Math.PI * RING;
/** How far along a line its words sit: halfway, or nearer the lower end of a steep one, clear of the name under the upper idea. */
const along = (from: Spot, to: Spot) => {
  const steep = Math.abs(to.y - from.y) / Math.max(1, Math.hypot(to.x - from.x, to.y - from.y));
  return 0.5 + 0.3 * steep * Math.sign(to.y - from.y);
};
/** How many letters fit along a line between the two dots it joins. */
const room = (from: Spot, to: Spot) => Math.min(30, Math.floor((Math.hypot(to.x - from.x, to.y - from.y) - 2 * RING - 8) / 5.8));
const clip = (words: string, most: number) => (words.length > most ? `${words.slice(0, most - 1).trimEnd()}…` : words);

/**
 * The ideas as a map: a dot each, coloured by its stage, with a line between
 * two that bear on each other and a ring that fills as a project's tasks get
 * done. Picking one shows where it stands; from there it can be tied to
 * another by picking that one too. Dropped ideas are left off.
 */
export function IdeaMap({ all, about, onOpen }: { all: Thought[]; about: string | null; onOpen: (id: string) => void }) {
  const narrow = useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches);
  const [picked, setPicked] = useState<string | null>(null);
  const [tying, setTying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const shown = all.filter((thought) => thought.stage !== 'dropped');
  const ties = pairs(shown);
  const width = narrow ? 380 : 880;
  const height = Math.max(narrow ? 420 : 380, Math.round((shown.length * MAP_ROOM) / width));
  /* The map is drawn again only when an idea or a link comes or goes, not when a page is written to. */
  const shape = `${shown.map((thought) => thought.id).sort().join()}|${ties.map((tie) => [tie.from, tie.to].sort().join('-')).sort().join()}|${width}x${height}`;
  const spots = useMemo(
    () => mapLayout(shown.map((thought) => thought.id), ties, width, height, narrow ? 62 : 86),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shape],
  );
  const chosen = shown.find((thought) => thought.id === picked) ?? null;
  /* Only as tall as the ideas need, with room for the names under the lowest of them. */
  const heights = Object.values(spots).map((spot) => spot.y);
  const top = Math.min(...heights) - RING - 22;
  const tall = Math.max(...heights) + RING + 62 - top;

  const pick = async (id: string) => {
    if (tying && chosen && id !== chosen.id) {
      setTying(false);
      setProblem(await thoughts.change(chosen.id, { related: [{ id, how: '' }] }));
      return;
    }
    setTying(false);
    setPicked(id === picked ? null : id);
  };
  const onKey = (event: KeyboardEvent, id: string) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    void pick(id);
  };

  if (shown.length === 0) return <p className="hint">Every idea here was dropped. The list shows them.</p>;
  const related = chosen ? relatedTo(chosen, shown) : [];

  return (
    <div className="map" data-tying={tying || undefined}>
      <svg viewBox={`0 ${top} ${width} ${tall}`} role="group" aria-label="Map of your ideas">
        {ties.map((tie) => {
          const from = spots[tie.from];
          const to = spots[tie.to];
          if (!from || !to) return null;
          return (
            <g key={`${tie.from}-${tie.to}`} className="tie" data-lit={picked === tie.from || picked === tie.to || undefined}>
              <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
              {tie.how && <title>{tie.how}</title>}
              {tie.how && room(from, to) >= 8 && (
                <text x={from.x + (to.x - from.x) * along(from, to)} y={from.y + (to.y - from.y) * along(from, to) - 7} textAnchor="middle">
                  {clip(tie.how, room(from, to))}
                </text>
              )}
            </g>
          );
        })}
        {shown.map((thought) => {
          const spot = spots[thought.id];
          if (!spot) return null;
          const done = tasksDone(thought);
          const phase = currentPhase(thought);
          const lines = titleLines(thought.title, narrow ? 16 : 20);
          return (
            <g
              key={thought.id}
              className="dot"
              data-idea={thought.id}
              data-stage={thought.stage}
              data-paused={isPaused(thought) || undefined}
              data-picked={picked === thought.id || undefined}
              data-loaded={about === thought.id || undefined}
              role="button"
              tabIndex={0}
              aria-pressed={picked === thought.id}
              aria-label={`${thought.title}: ${STAGE_NAMES[thought.stage]}, ${standing(thought)}`}
              transform={`translate(${spot.x} ${spot.y})`}
              onClick={() => void pick(thought.id)}
              onKeyDown={(event) => onKey(event, thought.id)}
            >
              <circle className="halo" r={RING + 7} />
              {thought.tasks.length > 0 && (
                <>
                  <circle className="track" r={RING} />
                  <circle className="done" r={RING} strokeDasharray={`${(done / thought.tasks.length) * ROUND} ${ROUND}`} transform="rotate(-90)" />
                </>
              )}
              <circle className="body" r={DOT} />
              {lines.map((line, index) => (
                <text key={index} y={RING + 17 + index * 15} textAnchor="middle">
                  {line}
                </text>
              ))}
              <text className="sub" y={RING + 17 + lines.length * 15} textAnchor="middle">
                {thought.tasks.length > 0 ? `${done}/${thought.tasks.length}${phase ? ` · ${clip(phase, 14)}` : ' · done'}` : STAGE_NAMES[thought.stage]}
              </text>
            </g>
          );
        })}
      </svg>

      <ul className="legend" aria-label="What the colours mean">
        {THOUGHT_STAGES.filter((stage) => stage !== 'dropped').map((stage) => (
          <li key={stage} data-stage={stage}>
            {STAGE_NAMES[stage]}
          </li>
        ))}
      </ul>

      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {chosen ? (
        <aside className="picked" data-stage={chosen.stage} aria-label={`The idea ${chosen.title}`}>
          <h3>{chosen.title}</h3>
          <p className="standing">
            {STAGE_NAMES[chosen.stage]} · {standing(chosen)}
          </p>
          {chosen.what ? <p>{chosen.what}</p> : chosen.notes[0] ? <p>{chosen.notes[0].text}</p> : <p className="none">Nothing written about it yet.</p>}
          {related.length > 0 && (
            <ul>
              {related.map((entry) => (
                <li key={entry.thought.id}>
                  <button type="button" className="chip" title="Pick this idea on the map" onClick={() => setPicked(entry.thought.id)}>
                    {entry.thought.title}
                  </button>
                  {entry.how && <span>{entry.how}</span>}
                </li>
              ))}
            </ul>
          )}
          <div className="ends">
            {shown.length > 1 && (
              <button type="button" aria-pressed={tying} title="Tie this idea to another: press this, then pick the other one on the map" onClick={() => setTying(!tying)}>
                {tying ? 'Now pick the other idea' : 'Relate to another'}
              </button>
            )}
            <span className="spacer" />
            <button type="button" onClick={() => onOpen(chosen.id)}>
              Open its page
            </button>
            <button type="button" className="go" onClick={() => discussIdea(chosen)}>
              Discuss
            </button>
          </div>
        </aside>
      ) : (
        <p className="none">Pick an idea to see where it stands and how it bears on the ones it is joined to. A ring fills as a project's tasks get done.</p>
      )}
    </div>
  );
}
