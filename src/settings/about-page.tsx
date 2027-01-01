// ==> Section 1 - About Page <==
import { useState } from 'react';
import { DataLocationRow, WhatsNewAboutCard } from '@fuzen/ui/react';
import { SectionTitle } from './settings-rows.tsx';
import type { AboutPageData } from './settings-host.ts';

export function AboutPage({ about }: { about: AboutPageData }) {
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const moveData = async (toLocal: boolean) => {
    setMoving(true);
    setMoveError(null);
    // The app restarts when this works.
    try { await about.onMoveDataLocation(toLocal); }
    catch (error) {
      setMoving(false);
      setMoveError((error as Error)?.message || String(error));
    }
  };
  return (
    <>
      <SectionTitle title="About" />
      <WhatsNewAboutCard {...about.card} />
      {about.devDataFolder && <p className="settings-hint">Every copy of Markdown BBCode Dev on this PC keeps its data in {about.devDataFolder}.</p>}
      {about.dataLocation && <DataLocationRow state={about.dataLocation} busy={moving} error={moveError} onMoveData={moveData} onOpenFolder={about.onOpenDataFolder} />}
    </>
  );
}
