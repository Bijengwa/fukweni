// Sample posts so the feed is not empty while you build. Development only: npm run seed:dev
import 'dotenv/config';
import knexFactory from 'knex';
import { dbConnection, loadConfig } from '../src/config.js';

const config = loadConfig();
if (config.NODE_ENV === 'production') throw new Error('The sample data is for development only.');
const db = knexFactory({ client: 'pg', connection: dbConnection(config), pool: { min: 0, max: 2 } });
try {
  let user = await db('users').where({ name: 'Fukweni sample' }).first('id');
  if (!user) {
    [user] = await db('users').insert({ name: 'Fukweni sample', birth_date: '1990-01-01', account_stage: 'active' }).returning('id');
    await db('handles').insert({ handle: 'fukweni.sample', user_id: user.id });
  }
  const samples = [
    { kind: 'devotion', title: 'Sample: Bwana ni Mchungaji wangu', body: 'Bwana ndiye mchungaji wangu, sitapungukiwa na kitu. Leo, pumzika katika uangalizi wake.', scripture_refs: ['PSA.23.1'] },
    { kind: 'testimony', title: 'Sample: Mungu alifungua mlango', body: 'Baada ya miezi sita bila kazi, Mungu alifungua mlango. Asante Yesu kwa uaminifu wako.', scripture_refs: [] },
    { kind: 'prayer_request', title: null, body: 'Tafadhali niombeeni, mama yangu yuko hospitali. Tunaamini Bwana atamponya.', scripture_refs: [] },
    { kind: 'text', title: null, body: 'Karibu Fukweni. Hizi ni posti za mfano, zitaondolewa wakati watu halisi wataanza kuandika.', scripture_refs: ['JOS.1.9'] },
  ];
  const have = await db('posts').where({ author_user_id: user.id }).count<{ count: string }[]>('id');
  if (Number(have[0]?.count) === 0) {
    await db('posts').insert(samples.map((s, i) => ({ ...s, author_user_id: user.id, visibility: 'public', status: 'published', published_at: new Date(Date.now() - i * 3600_000) })));
    console.log(`Added ${samples.length} sample posts.`);
  } else console.log('Sample posts are already there.');
  const churches = [
    { name: 'Sample: Kanisa la Neema Kunduchi', lng: 39.2155, lat: -6.6713, region: 'Dar es Salaam', district: 'Kinondoni', ward: 'Kunduchi', address: 'Barabara ya Bagamoyo, Kunduchi', bio: 'Kanisa la sampuli. Karibu ujiunge nasi kila Jumapili.' },
    { name: 'Sample: Kanisa la Imani Mwanza', lng: 32.9, lat: -2.5164, region: 'Mwanza', district: 'Nyamagana', ward: 'Igoma', address: 'Igoma, Mwanza', bio: 'Kanisa la sampuli jijini Mwanza.' },
    { name: 'Sample: Kanisa la Tumaini Arusha', lng: 36.683, lat: -3.3869, region: 'Arusha', district: 'Arusha', ward: 'Kaloleni', address: 'Kaloleni, Arusha', bio: 'Kanisa la sampuli jijini Arusha.' },
  ];
  for (const c of churches) {
    if (await db('units').where({ name: c.name }).first('id')) continue;
    const [u] = await db('units').insert({ kind: 'church', name: c.name, bio: c.bio, verification_status: 'unverified' }).returning('id');
    await db('church_details').insert({ unit_id: u.id, location: db.raw('ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography', [c.lng, c.lat]), region: c.region, district: c.district, ward: c.ward, address: c.address, languages: ['sw', 'en'] });
    await db('service_schedules').insert([
      { church_id: u.id, weekday: 0, name: 'Ibada ya kwanza', start_time: '07:30', language: 'sw' },
      { church_id: u.id, weekday: 0, name: 'Ibada ya pili', start_time: '10:00', language: 'sw' },
      { church_id: u.id, weekday: 3, name: 'Maombi ya katikati ya wiki', start_time: '18:00', language: 'sw' },
    ]);
  }
  console.log('Sample churches are ready.');
} finally {
  await db.destroy();
}
