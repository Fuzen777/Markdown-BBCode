// ==> Section 1 - Number Field <==
import { useRef, useState, type ComponentProps } from 'react';
import { NumberStepper } from '@fuzen/ui/react';
import { keepUsedEscape } from './react-window.tsx';

/** Fuzen-Kit's number field, whose Escape saves what was typed instead of dropping it (AGENTS.md, React). */
export function NumberField({ onChange, ...props }: ComponentProps<typeof NumberStepper>) {
  const cancelling = useRef(false);
  const [cancelledCount, setCancelledCount] = useState(0);
  return (
    <span
      className="number-field"
      onKeyDownCapture={event => { cancelling.current = event.key === 'Escape'; }}
      onKeyDown={event => {
        keepUsedEscape(event);
        if (!cancelling.current) return;
        cancelling.current = false;
        // The field also remembers the dropped number, so it starts over.
        setCancelledCount(count => count + 1);
      }}
    >
      <NumberStepper key={cancelledCount} {...props} onChange={value => { if (!cancelling.current) onChange(value); }} />
    </span>
  );
}
