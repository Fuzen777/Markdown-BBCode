// ==> Section 1 - The App's Icons In React <==
import { iconMarkup } from '../icons.js';

export function AppIcon({ name }: { name: string }) {
  return <span className="material-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconMarkup(name) }} />;
}
