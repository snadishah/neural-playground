import { actions, useStore } from '../state/store.ts';
import { NetworkView } from '../views/NetworkView.tsx';
import { PageHead } from '../views/Run.tsx';
import { PointLine, PointPicker, SurfaceView } from '../views/SurfaceView.tsx';
import { TracePanel } from '../views/TracePanel.tsx';
import { Button } from '../views/ui.tsx';

/** These steps are about places on the map; the others are about the network. */
const ON_MAP: readonly number[] = [0, 6];

export function Why() {
  const following = useStore((s) => s.trace !== null && s.weight !== null);
  const step = useStore((s) => s.traceFrame);
  return (
    <>
      <PageHead title="Follow a dot" action={following && <Button icon="previous" onClick={actions.closeTrace}>Choose another dot</Button>}>
        {following
          ? 'Eight short steps: the dot goes in, a guess comes out, and the network learns from its mistake.'
          : 'Pick one dot. You will see every step the network takes to judge it, and what it learns from it.'}
      </PageHead>
      <div className="split">
        {following && !ON_MAP.includes(step) ? <NetworkView bare /> : <div className="card"><SurfaceView axes legend={!following} /></div>}
        {following ? <TracePanel /> : <Choose />}
      </div>
    </>
  );
}

function Choose() {
  const point = useStore((s) => s.point);
  const phase = useStore((s) => s.phase);
  const stopped = phase === 'halted' || phase === 'crashed' || phase === 'starting';
  return (
    <section className="panel" aria-label="Choose a dot">
      <h3>Choose a dot</h3>
      <p>Press one on the map, or step through them here.</p>
      <PointPicker />
      {point !== null && <PointLine k={point} />}
      <Button look="primary" className="big" icon="route" disabled={stopped} why="Go back to a working state first" onClick={actions.openTrace}>{point === null ? 'Pick one for me' : 'Follow this dot'}</Button>
    </section>
  );
}
