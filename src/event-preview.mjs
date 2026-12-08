// Shared presentation boundary for CLI and native n8n terminal output.
// Calendar request bodies remain in the coordinator, outside this Event view.
export function toEventPreview(result) {
  const gates = result.activationGates;
  const syncEnabled = gates?.enabled === true && Array.isArray(gates.unmet) && gates.unmet.length === 0;
  const view = {
    status: result.status,
    previewOnly: !syncEnabled && result.status !== 'synced',
    calendar: '主日曆',
    events: (result.calendarPlan ?? []).map(({ payload }) => ({
      title: payload.summary,
      date: payload.start.date,
      timezone: 'Asia/Tokyo',
      location: payload.location,
      description: payload.description,
    })),
    reviewItems: result.reviewItems ?? [],
  };
  if (result.error != null) view.error = result.error;
  if (result.resolvedReviewItems?.length) view.resolvedReviewItems = result.resolvedReviewItems;
  return view;
}
