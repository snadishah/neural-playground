import { changedKeys, DEFAULT_SETUP } from '../setup/schema.ts';
import { actions, useStore, type Subject } from '../state/store.ts';
import { NetworkView } from '../views/NetworkView.tsx';
import { Meter, PageHead, TrainButton } from '../views/Run.tsx';
import { DataSettings, LearningSettings, NetworkSettings } from '../views/SetupPanel.tsx';
import { SurfaceView } from '../views/SurfaceView.tsx';
import { Button, Segmented } from '../views/ui.tsx';

const SUBJECTS = [
  { value: 'data', label: 'The dots' }, { value: 'network', label: 'The network' }, { value: 'learning', label: 'How it learns' },
] as const satisfies readonly { value: Subject; label: string }[];

export function Change() {
  const subject = useStore((s) => s.subject);
  const usual = useStore((s) => changedKeys(s.setup, DEFAULT_SETUP).length === 0);
  const metrics = useStore((s) => s.frame?.metrics);
  return (
    <>
      <PageHead title="Change it" action={<Button icon="share" onClick={() => void actions.share()}>Copy a link to this setup</Button>}>
        Change one thing, press Train, and see what difference it makes.
      </PageHead>
      <Segmented<Subject> label="What to change" value={subject} onChange={(s) => actions.set({ subject: s })} options={SUBJECTS} />
      <div className="split even">
        <section className="panel" aria-label="Settings">
          {subject === 'data' ? <DataSettings /> : subject === 'network' ? <NetworkSettings /> : <LearningSettings />}
          <Button look="quiet" icon="reset" className="start" disabled={usual} why="These are the usual settings" onClick={() => actions.change(DEFAULT_SETUP)}>Use the usual settings</Button>
        </section>
        <div className="stack">
          <div className="try">
            <TrainButton />
            <Meter name="Practice dots right" value={metrics?.trainAcc ?? null} />
            <Meter name="Test dots right" value={metrics?.valAcc ?? null} hollow />
          </div>
          {subject === 'network' ? <NetworkView bare /> : <div className="card"><SurfaceView legend /></div>}
        </div>
      </div>
    </>
  );
}
