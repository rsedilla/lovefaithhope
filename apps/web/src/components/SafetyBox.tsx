import { ADULT_911, CHILD_SAFE, MEALS, REGRESSION } from '@/content/safety';
import { Flag } from './Flag';
import { Icon } from './Icon';

type Line = 'adult911' | 'regression' | 'meals' | 'child';

const TEXT: Record<Line, string> = {
  adult911: ADULT_911,
  regression: REGRESSION,
  meals: MEALS,
  child: CHILD_SAFE,
};

/** The peach safety callout. The 911 line is bold, as in the mockup. */
export function SafetyBox({ lines, label }: { lines: readonly Line[]; label?: string }) {
  return (
    <div className="callout" role={label ? 'note' : undefined} aria-label={label}>
      <Icon name="alert" />
      <div>
        {lines.map((line) => (
          <p key={line}>{line === 'adult911' ? <b>{TEXT[line]}</b> : TEXT[line]}</p>
        ))}
        <p>
          <Flag kind="slp" />
        </p>
      </div>
    </div>
  );
}
