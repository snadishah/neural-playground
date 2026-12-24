import { useRef, useState, type ReactNode } from 'react';
import { parameterCount } from '../engine/network.ts';
import { actions } from '../state/store.ts';
import { DEMO_SETUP, useDemo, type Demo } from '../views/demo.ts';
import { DemoMap, DemoNetwork } from '../views/DemoPictures.tsx';
import { percent } from '../views/format.ts';
import { Meter } from '../views/Run.tsx';
import { Button, Icon } from '../views/ui.tsx';
import { BUTTONS, PAGES } from '../views/words.ts';

const NEURONS = DEMO_SETUP.hidden.reduce((a, b) => a + b, 0);

function Circle() {
  return <svg className="glyph" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6" className="c0" /></svg>;
}
function Triangle() {
  return <svg className="glyph" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1.5l7 12.5H1z" className="c1" /></svg>;
}

interface Scene {
  readonly title: string;
  readonly text: (demo: Demo) => ReactNode;
  readonly picture?: (demo: Demo) => ReactNode;
}

const map = (demo: Demo, tests = false) => (
  <DemoMap demo={demo} guess tests={tests} label={`The demo network’s map after ${demo.shot.round} rounds of practice. ${percent(demo.shot.metrics.trainAcc)} of the practice dots are right.`} />
);

function PlayButton({ demo }: { demo: Demo }) {
  return (
    <Button look="primary" className="big" icon={demo.running ? 'pause' : 'play'} onClick={demo.toggle}>
      {demo.running ? 'Pause' : demo.shot.step === 0 ? 'Train' : 'Train more'}
    </Button>
  );
}

/** One idea per screen. Everything shown is a real, small network learning in this page. */
const SCENES: readonly Scene[] = [
  {
    title: 'Can a computer learn to tell circles from triangles?',
    text: () => (
      <>
        <p>Look at the dots. Some are <Circle /> blue circles and some are <Triangle /> orange triangles. Can you see that each kind has its own area?</p>
        <p>You saw that at a glance. A computer does not. Nobody will tell it the rule, so it has to <strong>learn from examples</strong>.</p>
        <p>This program lets you watch that happen, and then open it up to see how it works.</p>
      </>
    ),
    picture: (demo) => <DemoMap demo={demo} guess={false} tests={false} label="Blue circles and orange triangles, each kind curving through its own area." />,
  },
  {
    title: 'At first, it only guesses',
    text: ({ shot, trainer }) => (
      <>
        <p>The color behind the dots is the computer’s guess for every place on the map.</p>
        <ul className="plain-key">
          <li><i className="swatch blue" aria-hidden="true" />Blue area: “a dot here is a circle.”</li>
          <li><i className="swatch orange" aria-hidden="true" />Orange area: “a dot here is a triangle.”</li>
          <li><i className="swatch line" aria-hidden="true" />Black line: the border, where it cannot decide.</li>
        </ul>
        {shot.step === 0
          ? <p>It has learned nothing yet, so the colors do not fit the dots. It gets {Math.round(shot.metrics.trainAcc * trainer.data.train.length)} of {trainer.data.train.length} right by luck.</p>
          : <p>It has already practised, so the colors fit the dots much better than when it began.</p>}
      </>
    ),
    picture: (demo) => map(demo),
  },
  {
    title: 'Then it practises',
    text: (demo) => (
      <>
        <p>Press <strong>Train</strong>. The computer checks its guesses against the dots. Each time it is wrong, it corrects itself a tiny bit.</p>
        <PlayButton demo={demo} />
        <Meter name="Dots it gets right" value={demo.shot.metrics.trainAcc} />
        <p>{demo.shot.step === 0
          ? 'Watch the colors move.'
          : demo.running ? 'The border bends until each color sits behind the right dots.'
            : `That took ${demo.shot.step.toLocaleString('en')} tiny corrections. Nobody told it where the border goes.`}</p>
      </>
    ),
    picture: (demo) => map(demo),
  },
  {
    title: 'The thing that learns is a neural network',
    text: (demo) => (
      <>
        <p>Inside are tiny calculators called <strong>neurons</strong>, joined by lines. A dot’s position goes in on the left. A guess comes out on the right.</p>
        <p>Each line has a <strong>strength</strong>. Thick lines matter a lot, thin ones hardly at all. Learning means adjusting those strengths.</p>
        <p>This one has {NEURONS} neurons in the middle and {parameterCount(DEMO_SETUP.hidden)} numbers to adjust. Chatbots work on the same idea, with billions.</p>
        <PlayButton demo={demo} />
      </>
    ),
    picture: (demo) => <DemoNetwork demo={demo} label="The demo network: two inputs, two columns of five neurons, and one answer, joined by lines of different thickness." />,
  },
  {
    title: 'Did it learn, or just memorize?',
    text: (demo) => (
      <>
        <p>Some dots were kept secret while it practised. They are the <strong>hollow</strong> ones, and they are its exam.</p>
        <Meter name="Practice dots right" value={demo.shot.metrics.trainAcc} />
        <Meter name="Test dots right" value={demo.shot.metrics.valAcc} hollow />
        {demo.shot.step === 0
          ? <><p>It has not practised yet. Let it train first.</p><PlayButton demo={demo} /></>
          : <p>If it only does well on dots it practised, it memorized them. If it does well on both, it found the pattern.</p>}
      </>
    ),
    picture: (demo) => map(demo, true),
  },
  {
    title: 'Four buttons run everything',
    text: (demo) => (
      <>
        <p>Try them here. Nothing can break.</p>
        <ul className="explained">
          <li><Button look="primary" icon={demo.running ? 'pause' : 'play'} onClick={demo.toggle}>{demo.running ? 'Pause' : 'Train'}</Button><p>{BUTTONS.train.about}</p></li>
          <li><Button icon="batch" onClick={demo.step}>{BUTTONS.step.name}</Button><p>{BUTTONS.step.about}</p></li>
          <li><Button icon="epoch" onClick={demo.round}>{BUTTONS.round.name}</Button><p>{BUTTONS.round.about}</p></li>
          <li><Button icon="reset" disabled={demo.shot.step === 0} why="It has not learned anything yet" onClick={demo.reset}>{BUTTONS.reset.name}</Button><p>{BUTTONS.reset.about}</p></li>
        </ul>
        <p className="tally num" role="status">{demo.running ? 'Practising…' : `${demo.shot.step} small ${demo.shot.step === 1 ? 'step' : 'steps'} so far, ${percent(demo.shot.metrics.trainAcc)} right.`}</p>
      </>
    ),
    picture: (demo) => map(demo, true),
  },
  {
    title: 'You know enough to begin',
    text: () => (
      <>
        <p>The tabs along the top go from easy to deep. Start with Train and take them in order, or jump to whatever you like.</p>
        <ul className="page-list">
          {PAGES.slice(1).map((p) => (
            <li key={p.tab}><a href={`#${p.tab}`}><Icon name={p.icon} size={22} /><span><strong>{p.name}</strong><span>{p.about}</span></span></a></li>
          ))}
        </ul>
      </>
    ),
  },
];

export function Start() {
  const demo = useDemo();
  const [at, setAt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const scene = SCENES[at]!;
  const last = at === SCENES.length - 1;
  const go = (next: number) => {
    setAt(next);
    window.scrollTo(0, 0);
    // Moves reading to the new idea for keyboard and screen reader visitors.
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };
  return (
    <div className={`intro ${scene.picture ? '' : 'solo'}`}>
      {scene.picture && <div className="intro-picture">{scene.picture(demo)}</div>}
      <section className="intro-text" aria-labelledby="intro-title">
        <h2 id="intro-title" className="page-title" ref={heading} tabIndex={-1}>{scene.title}</h2>
        <div className="intro-body" key={at}>{scene.text(demo)}</div>
      </section>
      <nav className="intro-nav" aria-label="Introduction">
        <Button disabled={at === 0} why="This is the first page" icon="previous" onClick={() => go(at - 1)}>Back</Button>
        <ol className="intro-dots">
          {SCENES.map((s, i) => (
            <li key={s.title}><button type="button" aria-label={`Part ${i + 1}: ${s.title}`} title={s.title} aria-current={i === at ? 'step' : undefined} onClick={() => go(i)}><i /></button></li>
          ))}
        </ol>
        {last
          ? <Button look="primary" icon="next" className="icon-end" onClick={() => actions.go('train')}>Start training</Button>
          : <Button look="primary" icon="next" className="icon-end" onClick={() => go(at + 1)}>Next</Button>}
        {!last && <Button look="quiet" className="skip-intro" onClick={() => actions.go('train')}>Skip the introduction</Button>}
      </nav>
    </div>
  );
}
