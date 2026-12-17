import {
  hour, localDate, minute, type ConnectionView, type EstimateView, type FlightView, type LiveEvent,
  type LiveFlight, type LiveTrip, type Stored, type TrafficObservation,
} from './model.ts';

export function trafficType(event: LiveEvent, trip: LiveTrip): LiveEvent['trafficRoute'] {
  if (event.canceled || event.allDay) return;
  if (event.trafficRoute) return event.trafficRoute;
  if (!event.fallbackDrivingMinutes) return;
  if (event.confidence === 'planned' && /\bPortland\b.*\bSeattle-Tacoma International Airport\b/i.test(event.location ?? '')) {
    return 'PDX-SEA';
  }
  if (event.confidence === 'estimate' && event.dependsOn?.some((id) => {
    const pickup = trip.events.find((candidate) => candidate.id === id && candidate.kind === 'pickup');
    return pickup?.dependsOn?.some((flightId) => trip.flights.some((flight) => flight.id === flightId && flight.destination === 'SEA'));
  })) return 'SEA-PDX';
}

export function trafficKey(route: NonNullable<LiveEvent['trafficRoute']>, event: LiveEvent, trip: LiveTrip): string {
  // The reservation is global to the same route and local day, with distinct directions.
  return `traffic:${route}:${localDate(Date.parse(event.start), trip.trip.timeZone)}:${trip.trip.timeZone}`;
}

function finalArrivals(trip: LiveTrip): LiveFlight[] {
  const precedingLegs = new Set(trip.flightGroups.flatMap(({ flightIds }) => flightIds.slice(0, -1)));
  return trip.flights.filter((flight) => !precedingLegs.has(flight.id));
}

function trailingArrival(event: LiveEvent, arrivals: LiveFlight[]): LiveFlight | undefined {
  // Legacy itinerary estimates with an airport-prefixed ID can identify a close, final arrival.
  // New itineraries can point to the relevant leg using dependsOn.
  if (event.kind !== 'ground' || !event.end || event.allDay) return;
  const candidates = arrivals.filter((flight) => {
    const gap = Date.parse(event.start) - Date.parse(flight.scheduledArrival);
    return event.id.startsWith(`${flight.destination.toLowerCase()}-`) && gap >= 0 && gap <= 30 * minute;
  });
  if (candidates.length === 1) return candidates[0];
}

const disrupted = (flight?: FlightView) => flight?.status === 'diverted' || flight?.status === 'cancelled';
const arrival = (flight: LiveFlight, view?: FlightView) => view?.actualArrival ?? view?.estimatedArrival ?? flight.scheduledArrival;
const asIso = (instant: number) => new Date(instant).toISOString();
const plus = (instant: string, minutes: number) => asIso(Date.parse(instant) + minutes * minute);

export function deriveEstimates(
  trip: LiveTrip,
  flights: Record<string, FlightView>,
  traffic: ReadonlyMap<string, Stored<TrafficObservation>>,
  now: number,
): Record<string, EstimateView> {
  const estimates: Record<string, EstimateView> = Object.create(null);
  const events = new Map(trip.events.map((event) => [event.id, event]));
  const baselines = new Map(trip.flights.map((flight) => [flight.id, flight]));
  const terminalFlights = finalArrivals(trip);
  const visiting = new Set<string>();

  function derive(event: LiveEvent): EstimateView | undefined {
    if (estimates[event.id]) return estimates[event.id];
    if (event.confidence !== 'estimate' || event.allDay || event.canceled || visiting.has(event.id)) return;
    visiting.add(event.id);
    const dependencies = event.dependsOn?.length ? [...event.dependsOn] : [];
    const adjacent = dependencies.length ? undefined : trailingArrival(event, terminalFlights);
    if (adjacent) dependencies.push(adjacent.id);
    let result: EstimateView = {
      status: 'estimated', start: asIso(Date.parse(event.start)),
      end: event.end ? asIso(Date.parse(event.end)) : undefined, source: 'plan', dependencyIds: dependencies,
    };
    const derived = dependencies.map((id) => {
      const predecessor = events.get(id);
      return predecessor ? derive(predecessor) : undefined;
    });
    const blocked = derived.find((view) => view?.status === 'uncertain');
    const blockedFlight = dependencies.map((id) => flights[id]).find(disrupted);
    const canceledEvent = dependencies.some((id) => events.get(id)?.canceled);
    const requiredFlights = dependencies.flatMap((id) => {
      const flight = baselines.get(id);
      return flight ? [flight] : [];
    }).sort((first, second) => Date.parse(arrival(second, flights[second.id])) - Date.parse(arrival(first, flights[first.id])));

    if (blocked || blockedFlight || canceledEvent) {
      result = {
        status: 'uncertain', source: canceledEvent ? 'manual' : 'flight',
        dependencyIds: unique([...dependencies, ...(blocked?.dependencyIds ?? [])]),
        checkedAt: blocked?.checkedAt ?? blockedFlight?.checkedAt,
        changedAt: blocked?.changedAt ?? blockedFlight?.changedAt,
        stale: blocked?.stale ?? blockedFlight?.freshness === 'stale',
      };
    } else if (requiredFlights.length) {
      const flight = requiredFlights[0];
      const view = flights[flight.id];
      const actualOrEstimated = view?.actualArrival ?? view?.estimatedArrival;
      const reference = actualOrEstimated ?? flight.scheduledArrival;
      const delay = Date.parse(reference) - Date.parse(flight.scheduledArrival);
      const offsets = event.estimateWindowMinutesAfterArrival;
      const start = offsets ? plus(reference, offsets[0]) : asIso(Date.parse(event.start) + delay);
      const end = offsets ? plus(reference, offsets[1]) : event.end ? asIso(Date.parse(event.end) + delay) : undefined;
      result = {
        status: 'estimated', start, end, source: actualOrEstimated ? 'flight' : 'plan', dependencyIds: dependencies,
        checkedAt: actualOrEstimated ? view?.checkedAt : undefined,
        changedAt: actualOrEstimated ? view?.changedAt : undefined,
        stale: !!actualOrEstimated && view?.freshness === 'stale',
        risk: !offsets && event.kind === 'ground' && delay >= 15 * minute ? 'late-transit' : undefined,
      };
    } else if (dependencies.length) {
      const bounds = dependencies.flatMap((id, index) => {
        const predecessor = events.get(id);
        const view = derived[index];
        const earliest = view?.arrivalEarliest ?? view?.start ?? predecessor?.start;
        const latest = view?.arrivalLatest ?? view?.end ?? predecessor?.end ?? earliest;
        if (!(earliest && latest) || predecessor?.allDay) return [];
        return [{ earliest, latest, view, confirmed: predecessor?.confidence === 'confirmed', confirmedAt: predecessor?.confirmedAt }];
      });
      if (bounds.length) {
        const latest = bounds.reduce((a, b) => Date.parse(a.latest) >= Date.parse(b.latest) ? a : b);
        const earliest = bounds.reduce((a, b) => Date.parse(a.earliest) >= Date.parse(b.earliest) ? a : b);
        const route = trafficType(event, trip);
        const trafficSource = route ? traffic.get(trafficKey(route, event, trip)) : undefined;
        const recent = trafficSource && now - trafficSource.checkedAt <= hour
          && Math.abs(Date.parse(trafficSource.payload.departureAt) - Date.parse(latest.latest)) <= hour
          ? trafficSource : undefined;
        const drivingMinutes = recent?.payload.minutes ?? event.estimateDriveMinutes ?? event.fallbackDrivingMinutes;
        if (drivingMinutes !== undefined) {
          const arrivalEarliest = plus(earliest.earliest, drivingMinutes);
          const arrivalLatest = plus(latest.latest, drivingMinutes);
          result = {
            status: 'estimated', start: event.kind === 'ground' ? asIso(Date.parse(latest.latest)) : arrivalEarliest,
            end: arrivalLatest, arrivalEarliest, arrivalLatest, drivingMinutes,
            source: recent ? 'traffic' : latest.confirmed ? 'manual' : latest.view?.source ?? 'plan',
            dependencyIds: unique([...dependencies, ...derived.flatMap((view) => view?.dependencyIds ?? [])]),
            checkedAt: recent ? asIso(recent.checkedAt) : latest.view?.checkedAt,
            changedAt: [recent ? asIso(recent.changedAt) : undefined, latest.confirmedAt, latest.view?.changedAt,
              !recent && trafficSource && now > trafficSource.checkedAt + hour ? asIso(trafficSource.checkedAt + hour) : undefined,
            ].filter(Boolean).sort().at(-1),
            stale: latest.view?.stale,
          };
        }
      }
    }
    visiting.delete(event.id);
    estimates[event.id] = result;
    return result;
  }

  for (const event of trip.events) derive(event);
  for (const event of trip.events) {
    if (event.confidence !== 'planned' || event.allDay) continue;
    const route = trafficType(event, trip);
    if (!route) continue;
    const observed = traffic.get(trafficKey(route, event, trip));
    const recent = observed && now - observed.checkedAt <= hour
      && Math.abs(Date.parse(observed.payload.departureAt) - Date.parse(event.start)) <= hour ? observed : undefined;
    if (!recent) continue;
    const end = plus(event.start, recent.payload.minutes);
    estimates[event.id] = { status: 'estimated', start: asIso(Date.parse(event.start)), end,
      arrivalEarliest: end, arrivalLatest: end, source: 'traffic', dependencyIds: [],
      drivingMinutes: recent.payload.minutes, checkedAt: asIso(recent.checkedAt), changedAt: asIso(recent.changedAt) };
  }
  return estimates;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function deriveConnections(trip: LiveTrip, views: Record<string, FlightView>): Record<string, ConnectionView[]> {
  const flights = new Map(trip.flights.map((flight) => [flight.id, flight]));
  return Object.fromEntries(trip.flightGroups.map(({ id, flightIds }) => [id, flightIds.slice(1).flatMap<ConnectionView>((outboundId, index) => {
    const inboundId = flightIds[index];
    const inbound = flights.get(inboundId);
    const outbound = flights.get(outboundId);
    if (!inbound || !outbound) return [];
    const inboundView = views[inboundId];
    const outboundView = views[outboundId];
    if (disrupted(inboundView) || disrupted(outboundView)
      || inboundView?.freshness === 'stale' || outboundView?.freshness === 'stale') {
      return [{ inboundId, outboundId, state: 'uncertain' }] satisfies ConnectionView[];
    }
    const depart = outboundView?.actualDeparture ?? outboundView?.estimatedDeparture ?? outbound.scheduledDeparture;
    const arrive = arrival(inbound, inboundView);
    const minutes = Math.round((Date.parse(depart) - Date.parse(arrive)) / minute);
    const revised = !!(inboundView?.actualArrival || inboundView?.estimatedArrival
      || outboundView?.actualDeparture || outboundView?.estimatedDeparture);
    const state = revised ? minutes < 60 ? 'tight' : 'estimated' : 'scheduled';
    return [{ inboundId, outboundId, minutes, state }] satisfies ConnectionView[];
  })]));
}
