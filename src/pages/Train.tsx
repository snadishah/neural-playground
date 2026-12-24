import { actions, useStore } from '../state/store.ts';
import { Curves } from '../views/Curves.tsx';
import { Now, PageHead, Scores, SpeedChoice, StepButtons, TrainButton } from '../views/Run.tsx';
import { PointLine, SurfaceView } from '../views/SurfaceView.tsx';
import { Button } from '../views/ui.tsx';

export function Train() {
  const point = useStore((s) => s.point);
  const stopped = useStore((s) => s.phase === 'halted' || s.phase === 'crashed' || s.phase === 'starting');
  return (
    <>
      <PageHead title="Train">Press Train and watch the network learn which places belong to circles and which to triangles.</PageHead>
      <div className="split run-page">
        <div className="card">
          <SurfaceView tools legend>
          <div className="ask">
            {point === null
              ? <p className="note">Press any dot on the map to ask what the network thinks of it.</p>
              : <><PointLine k={point} /><Button icon="route" disabled={stopped} why="Go back to a working state first" onClick={actions.follow}>See why</Button></>}
          </div>
          </SurfaceView>
        </div>
        <section className="panel run-main" aria-label="Controls">
          <Now />
          <TrainButton className="big" />
          <Scores />
        </section>
        <section className="panel run-more" aria-labelledby="more-title">
          <h3 id="more-title">Other buttons</h3>
          <StepButtons />
          <SpeedChoice />
        </section>
      </div>
      <Curves />
    </>
  );
}
