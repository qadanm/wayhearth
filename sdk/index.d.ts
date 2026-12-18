export interface ViewerItem {
  readonly id: string;
  readonly title: string;
  readonly date: string;
  readonly start: string;
  readonly end: string | null;
  readonly allDay: boolean;
  readonly kind: string;
  readonly confidence: string;
}

export interface ViewerSnapshot {
  readonly title: string;
  readonly travelDatesLabel?: string;
  readonly locale: string;
  readonly timeZone: string;
  readonly revision: string;
  readonly today: string;
  readonly items: readonly ViewerItem[];
  readonly optional: readonly ViewerItem[];
}

export class ViewerError extends Error {
  readonly code: 'unavailable' | 'transport' | 'response';
}

export function createViewer(link: string | URL, options?: {
  locale?: string;
  fetch?: typeof globalThis.fetch;
}): {
  snapshot(options?: { signal?: AbortSignal }): Promise<ViewerSnapshot>;
  calendar(options?: { download?: boolean; optional?: boolean; legacyOptional?: boolean }): string;
};
