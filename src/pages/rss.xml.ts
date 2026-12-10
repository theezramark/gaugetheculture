// RSS feed at /rss.xml, so readers can follow new issues in apps like Feedly or NetNewsWire.
// Written by hand (no extra package). Each item has the title, the dek and a link to the full issue.
import type { APIRoute } from 'astro';
import { getIssues, issueUrl } from '../lib/issues';

const SITE = 'https://gaugetheculture.com';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string);
}

export const GET: APIRoute = async () => {
  const issues = await getIssues();
  const items = issues
    .map((i) => {
      const url = SITE + issueUrl(i);
      return `    <item>
      <title>${esc(`No. ${i.data.number}: ${i.data.title}`)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${i.data.date.toUTCString()}</pubDate>
      <category>${esc(i.data.topic)}</category>
      <description>${esc(i.data.dek)}</description>
    </item>`;
    })
    .join('\n');
  const latest = issues[0]?.data.date ?? new Date();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Gauge the Culture</title>
    <link>${SITE}/</link>
    <atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml" />
    <description>One long opinion essay on culture, every other Sunday.</description>
    <language>en</language>
    <lastBuildDate>${latest.toUTCString()}</lastBuildDate>
${items}
  </channel>
</rss>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
