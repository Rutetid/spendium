'use client';

import { useQuery } from '@tanstack/react-query';
import type { UploadInfo } from '@/lib/source-label';

export interface Upload extends UploadInfo {
  accountId: string;
  rows: number;
}

/** The user's uploads, newest first. One cache entry for every screen. */
export function useUploads(enabled = true) {
  return useQuery({
    queryKey: ['uploads'],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<Upload[]> => {
      const res = await fetch('/api/statements');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Could not load your uploads.');
      return json.uploads;
    },
  });
}
