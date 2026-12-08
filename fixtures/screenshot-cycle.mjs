// A labelled transcription, never represented as an actual fetched X announcement.
export function screenshotCycle() {
  const id = 'screenshot:1000137090.jpg';
  const text = '透色ドロップ単独公演「花のない季節にも咲くと決めたら」\n日程：2026年12月15日（火）\n会場：SHIBUYA WWW X\n開場／開演：18:15／19:00\n公演チケット：https://livepocket.jp/e/gwee4\n前方抽選：11月14日14:00〜11月23日23:59\n一般発売：11月27日20:00〜12月15日19:00';
  const field = (raw, normalized = raw, derivation = null) => ({ raw, normalized, evidence: { sourcePostId: id, sourceUrl: null, quote: text.split('\n').find(line => line.includes(raw)), modality: 'text', extractionRun: 'labelled-example-01', derivation } });
  return {
    version: 1, cycleId: 'labelled-example-01', sourceId: 'sukiiro_drop', namespace: 'automatic-schedule',
    retrievedAt: '2026-12-03T12:00:00Z',
    posts: [{ id, revision: 'transcription-v1', sourceKind: 'user_screenshot_transcription', sourceName: '1000137090.jpg', text, url: null, authorId: null, createdAt: null, media: [], references: [] }],
    extraction: { runId: 'labelled-example-01', events: [{ sourcePostIds: [id], fields: {
      title: field('透色ドロップ単独公演「花のない季節にも咲くと決めたら」'),
      date: field('2026年12月15日', '2026-12-15', 'japanese-date-to-iso'),
      venue: field('SHIBUYA WWW X'), doors: field('18:15'), show: field('19:00'),
      ticketUrl: field('https://livepocket.jp/e/gwee4'),
    }, ticketSales: [
      { label: field('前方抽選'), period: field('11月14日14:00〜11月23日23:59') },
      { label: field('一般発売'), period: field('11月27日20:00〜12月15日19:00') },
    ] }] },
  };
}
