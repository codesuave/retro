'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRetroRoom } from '@/lib/realtime-room';
import { useJourneyDrafts } from '@/lib/use-journey-drafts';
import type { RoomBootstrap } from '@/lib/realtime-model';
import type { UserProfile } from '@/lib/profile';
import PrivateWriting from './journey/PrivateWriting';
import LoadingAnimation from './LoadingAnimation';
import { ownUnrevealedDrafts, otherPrivateCardCount } from '@/lib/private-card-view';

type Store = ReturnType<typeof useJourneyDrafts>;
export type JourneyBoardContext = {
  store: Store;
  journeyEnabled: boolean;
  activity: Partial<Record<'well' | 'didnt', number>>;
  otherActivity: Record<'well' | 'didnt', number>;
  canFacilitate: boolean;
  revealEnabled: Record<'well' | 'didnt', boolean>;
  setReveal: (category: 'well' | 'didnt', enabled: boolean) => Promise<void>;
  revealBusy: 'well' | 'didnt' | null;
};

/** Keeps private writing in the existing board while publishing only anonymous activity counts. */
export default function JourneyBoard({ slug, profile, active, children }: {
  slug: string;
  profile: UserProfile;
  active: boolean;
  children: (context: JourneyBoardContext) => ReactNode;
}) {
  const room = useRetroRoom();
  const { dispatch, state, acceptSnapshot, refreshSnapshot } = room;
  const onRoomChange = useCallback((snapshot?: RoomBootstrap) => {
    if (snapshot) acceptSnapshot?.(snapshot);
    else void refreshSnapshot?.().catch(() => {});
  }, [acceptSnapshot, refreshSnapshot]);
  const store = useJourneyDrafts(slug, profile.id, active, onRoomChange);
  const privateDrafts = ownUnrevealedDrafts(store.drafts, state?.notes ?? [], profile.id);
  const { refresh } = store;
  const [revealBusy, setRevealBusy] = useState<'well' | 'didnt' | null>(null);
  const [revealError, setRevealError] = useState('');

  const lastJourneyVersion = useRef(state?.journey?.version);
  const wellActivity = state?.journey?.activity?.well ?? 0;
  const didntActivity = state?.journey?.activity?.didnt ?? 0;
  const lastActivity = useRef({ well: wellActivity, didnt: didntActivity });
  useEffect(() => {
    const version = state?.journey?.version;
    if (active && (version !== lastJourneyVersion.current || wellActivity !== lastActivity.current.well || didntActivity !== lastActivity.current.didnt)) void refresh().catch(() => {});
    lastJourneyVersion.current = version;
    lastActivity.current = { well: wellActivity, didnt: didntActivity };
  }, [active, refresh, state?.journey?.version, wellActivity, didntActivity]);

  const setReveal = useCallback(async (category: 'well' | 'didnt', enabled: boolean) => {
    setRevealError('');
    setRevealBusy(category);
    try {
      await dispatch({ type: 'journey.reveal.set', category, enabled, expectedVersion: state?.journey?.version ?? 0 });
      await refresh();
    } catch (cause) {
      setRevealError(cause instanceof Error ? cause.message : 'Could not reveal these notes. Please try again.');
      throw cause;
    } finally { setRevealBusy(null); }
  }, [dispatch, refresh, state?.journey?.version]);

  return <>
    {active && <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
      <span>Each reflection column follows its reveal setting. Action cards remain visible.</span>
      <span data-connection-status={room.status}>{room.status === 'connecting' ? <LoadingAnimation compact label="Joining…" /> : <span role="status">{room.status === 'live' ? '● Live' : '◌ Reconnecting…'}</span>}</span>
    </div>}
    {active && revealError && <p role="alert" className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{revealError}</p>}
    {children({
      store: { ...store, drafts: privateDrafts },
      journeyEnabled: !!state?.journey,
      activity: state?.journey?.activity ?? {},
      otherActivity: {
        well: otherPrivateCardCount(state?.journey?.activity?.well ?? 0, privateDrafts, 'well'),
        didnt: otherPrivateCardCount(state?.journey?.activity?.didnt ?? 0, privateDrafts, 'didnt'),
      },
      canFacilitate: !!room.canFacilitate,
      revealEnabled: { well: !!state?.journey?.revealEnabled?.well, didnt: !!state?.journey?.revealEnabled?.didnt },
      setReveal,
      revealBusy,
    })}
  </>;
}

export { PrivateWriting };
