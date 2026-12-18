import { runtimePack } from './runtime.ts';

export const tripInteraction = {
  en: {
    inviteTitle: 'Trip invitation', stayInviteTitle: 'Guest guide', inviteSummary: 'The itinerary, key times, and any changes to the plan.',
    stayInviteSummary: 'Your arrival plan and the details you’ll need during your stay.', inviteArt: 'A trail winding past a lake and mountain ridges',
    stayInviteArt: 'An open wooden door with a lantern glowing inside',
    friends: 'Friends', enableScript: 'Enable JavaScript to open this invitation.', openTrip: 'Open trip plan', openStay: 'Open guest guide', incomplete: 'This invitation is incomplete. Ask the sender for the full link.',
    shareStop: 'Share a stop', tripPlan: 'Open trip', stops: 'Stops', stopName: 'Stop name', schedule: 'Plan',
    sharedScheduleDetail: 'These are the plans shared for this stop.', calendarShort: 'Calendar', downloadShort: 'Files', createStop: 'Add a stop', editStop: 'Edit stop', saveStop: 'Save stop', stopItems: 'Itinerary entries',
    stopHelp: 'Choose the entries for this stop. Each link also applies the selected audience.',
    linkAudience: 'Who can see it', previewScope: 'Preview link', groupHelp: 'Everyone using this link sees this scope. Their replies are visible to the host.',
    updates: 'This link shows changes as they’re published.', sharedPreview: 'Chat preview',
    shareInvitation: 'Share link', copyInvitation: 'Copy link', showInvitation: 'Show link', invitationAddress: 'Invitation address', linkCopied: 'Link copied.', copyManually: 'Select and copy the link.',
    today: 'Today', upNext: 'Up next', inbox: 'Replies and suggestions', refreshInbox: 'Refresh', noReplies: 'Replies and time suggestions will appear here.',
    noStops: 'Add a stop to share a specific part of the trip.', noEvents: 'Add an itinerary entry before sharing a stop.',
    tripTime: 'Trip local time', yourName: 'Name for the host (optional)', reply: 'Will you be there?',
    going: 'I’m in', maybe: 'Maybe', declined: 'Can’t make it', goingSaved: 'You’re going.', maybeSaved: 'You marked maybe.',
    declinedSaved: 'You can’t make it.', replyAgain: 'The timing changed. Please reply again.',
    suggest: 'Suggest another time', suggestedStart: 'Proposed time', send: 'Send to host',
    suggestionSent: 'Suggestion sent. The plan stays the same until the host publishes a change.',
    saving: 'Saving…', replyError: 'Couldn’t save. Try again.', replyInvalid: 'Check the time and try again.',
    unavailableReply: 'This plan can no longer accept replies.', replyConflict: 'The plan changed. Check the latest time.',
    editTime: 'Change time', newStart: 'New date and time', reviewChange: 'Review change', publishChange: 'Publish update',
    currentTime: 'Current time', proposedTime: 'New time', clash: 'Overlaps with', existingLinks: 'Existing links and subscriptions will show this change.',
    attention: 'Needs a decision', allTrips: 'Trips and stays', goToTrip: 'See trip', stopSaved: 'Stop saved.',
    timeUpdated: 'Update published.', declineSuggestion: 'Dismiss suggestion', dismissed: 'Suggestion dismissed.',
    close: 'Close', unnamed: 'Guest', invalidTime: 'Choose a valid time within this trip.',
    approve: 'Review time change', refreshed: 'Plan is up to date.', scopedLabel: 'Shared stop',
    addPlan: 'Add a plan', eventTitle: 'Plan title', endTime: 'End time (optional)', startTime: 'Start time',
    chooseAudience: 'Visible to', chooseStop: 'Include in a stop (optional)', none: 'None',
    tripSettingsAndLinks: 'Trip settings and full-trip links', backToTrip: 'Back to trip',
    linkedTripPlan: 'See the full itinerary', includeTripPlan: 'Also give this audience access to its full itinerary',
    tripContext: 'For reference', pickupDetails: 'Pickup details', flightDetails: 'Flight details', flightAndPickup: 'Flight and pickup',
    yourFlightAndPickup: 'Your flight and pickup',
    visitDates: 'Visit dates', planDates: 'Dates for this plan', pickupDate: 'Pickup date',
    yourArrival: 'Your arrival', yourDeparture: 'Your departure', dateLabels: 'Date labels on shared links',
    dateLabelsHelp: 'Say whose dates these are, such as “The hosts’ visit”. Leave blank to use the standard label.',
    replyToPlan: 'Reply to plan', viewReply: 'View your reply', replyToUpdatedPlan: 'Reply to the new time',
    nextOpenTime: 'Next free time in this plan', guestGoing: 'Going', guestDeclined: 'Can’t make it',
  },
} as const;

const refinementKeys = new Set(['tripSettingsAndLinks', 'backToTrip', 'replyToPlan', 'viewReply', 'replyToUpdatedPlan', 'nextOpenTime', 'guestGoing', 'guestDeclined', 'linkedTripPlan', 'includeTripPlan', 'tripContext', 'pickupDetails', 'flightDetails', 'flightAndPickup',
  'yourFlightAndPickup', 'visitDates', 'planDates', 'pickupDate', 'yourArrival', 'yourDeparture', 'dateLabels', 'dateLabelsHelp']);

export function interactionCopy(locale: string) {
  const reference = tripInteraction.en;
  const messages = runtimePack(locale)?.messages;
  return Object.fromEntries(Object.entries(reference).map(([key, value]) => [key, messages?.['tripInteraction.' + key] ?? value])) as Record<keyof typeof tripInteraction.en, string>;
}

export function interactionLocale(locale: string) {
  if (locale === 'en') return locale;
  const translations = runtimePack(locale)?.messages;
  return Object.keys(tripInteraction.en).every(key => refinementKeys.has(key) || translations?.['tripInteraction.' + key]) ? locale : 'en';
}

export function interactionMessageLocale(locale: string, key: keyof typeof tripInteraction.en) {
  return locale === 'en' || runtimePack(locale)?.messages['tripInteraction.' + key] ? locale : 'en';
}
