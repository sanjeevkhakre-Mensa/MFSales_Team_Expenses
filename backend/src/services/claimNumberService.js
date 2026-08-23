const prisma = require('../utils/prisma');
const { KEYS, getSetting } = require('./settingsService');

// Claim IDs are permanent once issued (spec section 13) and must never collide under
// concurrent submissions. We keep a per-cycle counter in SystemSetting and increment it
// with a single atomic UPDATE ... RETURNING so two simultaneous submissions can never
// receive the same sequence number.
//
// `client` defaults to the plain prisma singleton but callers creating the claim
// immediately afterward should pass a `$transaction` callback's `tx` client instead —
// otherwise a failure in the create that follows (a later constraint violation, a dropped
// connection) leaves this increment committed with nothing using it, permanently burning
// that sequence number. This has already happened twice in this project's history and
// needed manual correction via the settings API each time.
async function nextClaimNumber(cycle, client = prisma) {
  const prefix = await getSetting(KEYS.CLAIM_NUMBER_PREFIX, 'EXP');
  const seqKey = `CLAIM_SEQ_${cycle.year}_${String(cycle.month).padStart(2, '0')}`;

  await client.systemSetting.upsert({
    where: { key: seqKey },
    update: {},
    create: { key: seqKey, value: '0' },
  });

  const rows = await client.$queryRaw`
    UPDATE "SystemSetting"
    SET value = (CAST(value AS INTEGER) + 1)::text
    WHERE key = ${seqKey}
    RETURNING value
  `;

  const seq = Number(rows[0].value);
  return `${prefix}-${cycle.year}-${String(cycle.month).padStart(2, '0')}-${String(seq).padStart(6, '0')}`;
}

module.exports = { nextClaimNumber };
