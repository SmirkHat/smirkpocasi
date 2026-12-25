import { lightning } from '../src/server/lightning';

export default async function handler(_req, res) {
  try {
    const latest = await lightning.current();
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=60');
    res.status(200).json(latest);
  } catch (error) {
    res.status(502).json({ error: 'Blesky z družice nejsou k dispozici.', detail: error.message });
  }
}
