// Starter topics for Questions and Answers. Safe to run again.
const TOPICS = [
  ['prayer', 'Prayer', 'Maombi'], ['salvation', 'Salvation', 'Wokovu'], ['holy_spirit', 'Holy Spirit', 'Roho Mtakatifu'],
  ['bible', 'Understanding the Bible', 'Kuelewa Biblia'], ['marriage', 'Marriage and family', 'Ndoa na familia'],
  ['youth', 'Youth', 'Vijana'], ['suffering', 'Suffering and hope', 'Mateso na tumaini'], ['giving', 'Giving and tithe', 'Kutoa na zaka'],
  ['church', 'Church life', 'Maisha ya kanisa'], ['baptism', 'Baptism', 'Ubatizo'], ['sabbath', 'Sabbath and worship days', 'Sabato na siku za ibada'],
  ['other', 'Other', 'Mengineyo'],
];
exports.up = async (knex) => {
  await knex('topics').insert(TOPICS.map(([code, name_en, name_sw]) => ({ code, name_en, name_sw }))).onConflict('code').ignore();
};
exports.down = async (knex) => {
  await knex('topics').whereIn('code', TOPICS.map((t) => t[0])).del();
};
