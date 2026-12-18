// Checks database access rules against a Supabase project you can write test data to.
// Run against the local Docker stack (npx supabase start), never against the live project:
//   node --env-file=.env.local scripts/check-access.mjs     (needs Node 22+)
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const anon = process.env.VITE_SUPABASE_ANON_KEY
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url ?? '')) {
  console.error('Refusing to run: VITE_SUPABASE_URL is not a local Supabase.')
  process.exit(2)
}
const mk = () => createClient(url, anon, { auth: { persistSession: false } })
let failures = 0
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failures++ }

async function user(tag) {
  const c = mk()
  const email = `${tag}-${Date.now()}@example.test`
  const { error } = await c.auth.signUp({ email, password: 'test-pass-123' })
  if (error) throw error
  const { data } = await c.auth.getUser()
  return { c, id: data.user.id }
}

const owner = await user('owner')
const friend = await user('friend')
const stranger = await user('stranger')
const anonC = mk()

const { data: t, error: te } = await owner.c.from('tournaments').insert({ name: 'RLS test', format: '2v2' }).select().single()
ok(!te && t, 'owner creates tournament ' + (te?.message ?? ''))

const { data: inv } = await owner.c.from('tournament_invites').select('code').eq('tournament_id', t.id).maybeSingle()
ok(!!inv?.code, 'owner reads invite code')
const { data: inv2 } = await friend.c.from('tournament_invites').select('code').eq('tournament_id', t.id)
ok((inv2 ?? []).length === 0, 'non-owner cannot read invite code')

const { data: pubT } = await anonC.from('tournaments').select('id').eq('id', t.id)
ok(pubT?.length === 1, 'anonymous can view tournament')

const add = await stranger.c.from('players').insert({ tournament_id: t.id, name: 'Sneaky' })
ok(!!add.error, 'non-member cannot add players')
const anonAdd = await anonC.from('players').insert({ tournament_id: t.id, name: 'Anon' })
ok(!!anonAdd.error, 'anonymous cannot add players')

const bad = await friend.c.rpc('join_tournament', { t: t.id, invite_code: 'wrong' })
ok(bad.data === false, 'wrong invite code is refused')
const good = await friend.c.rpc('join_tournament', { t: t.id, invite_code: inv.code })
ok(good.data === true, 'right invite code joins ' + (good.error?.message ?? ''))
const anonJoin = await anonC.rpc('join_tournament', { t: t.id, invite_code: inv.code })
ok(!!anonJoin.error || anonJoin.data !== true, 'anonymous cannot join')

const names = ['A', 'B', 'C', 'D']
for (const n of names) {
  const r = await friend.c.from('players').insert({ tournament_id: t.id, name: n })
  ok(!r.error, `member adds player ${n} ` + (r.error?.message ?? ''))
}
const dup = await friend.c.from('players').insert({ tournament_id: t.id, name: 'a' })
ok(!!dup.error, 'duplicate player name (any case) refused')

const { data: ps } = await anonC.from('players').select('id').eq('tournament_id', t.id)
const ids = ps.map((p) => p.id)
const mIns = await friend.c.from('matches').insert({ tournament_id: t.id, stage: 'league', round: 1, slot: 0, home_ids: ids.slice(0, 2), away_ids: ids.slice(2) }).select().single()
ok(!mIns.error, 'member adds match ' + (mIns.error?.message ?? ''))
const dupSlot = await friend.c.from('matches').insert({ tournament_id: t.id, stage: 'league', round: 1, slot: 0, home_ids: ids.slice(0, 2), away_ids: ids.slice(2) })
ok(!!dupSlot.error, 'same round/slot twice refused')

const strangerScore = await stranger.c.from('matches').update({ home_score: 9, away_score: 0 }).eq('id', mIns.data.id).select()
ok((strangerScore.data ?? []).length === 0, 'non-member cannot enter a score')
const half = await friend.c.from('matches').update({ home_score: 1 }).eq('id', mIns.data.id)
ok(!!half.error, 'one-sided score refused')
const score = await friend.c.from('matches').update({ home_score: 2, away_score: 1 }).eq('id', mIns.data.id).select().single()
ok(!score.error && score.data.updated_by === friend.id, 'member enters score, updated_by recorded')

const fStage = await friend.c.from('tournaments').update({ stage: 'finished' }).eq('id', t.id).select()
ok((fStage.data ?? []).length === 0, 'member (not owner) cannot change stage')
const oStage = await owner.c.from('tournaments').update({ stage: 'league' }).eq('id', t.id).select()
ok(oStage.data?.length === 1, 'owner changes stage')

const { data: mine } = await friend.c.from('tournament_members').select('tournament:tournaments(name)').eq('user_id', friend.id)
ok(mine?.[0]?.tournament?.name === 'RLS test', 'member sees tournament in own list')

// Score PIN ------------------------------------------------------------------
const anonPin = mk()
const pinNoSet = await anonPin.rpc('unlock_scores', { t: t.id, pin: '1234' })
ok(pinNoSet.data === 'no_pin', 'no PIN set: unlock refused ' + (pinNoSet.error?.message ?? ''))
const leaguePinMatch = mIns.data.id
const friendSetPin = await friend.c.from('tournament_invites').update({ score_pin: '9999' }).eq('tournament_id', t.id).select()
ok((friendSetPin.data ?? []).length === 0, 'member (not owner) cannot set PIN')
const setPin = await owner.c.from('tournament_invites').update({ score_pin: '4821' }).eq('tournament_id', t.id).select()
ok(setPin.data?.length === 1, 'owner sets PIN ' + (setPin.error?.message ?? ''))
const anonReadPin = await anonPin.from('tournament_invites').select('score_pin').eq('tournament_id', t.id)
ok((anonReadPin.data ?? []).length === 0, 'anonymous cannot read PIN')
const direct = await anonPin.rpc('check_score_pin', { t: t.id, pin: '4821' })
ok(!!direct.error, 'internal check_score_pin is not callable')

ok((await anonPin.rpc('unlock_scores', { t: t.id, pin: '0000' })).data === 'bad_pin', 'wrong PIN refused')
ok((await anonPin.rpc('unlock_scores', { t: t.id, pin: '4821' })).data === 'ok', 'right PIN unlocks')

const save = (pin, h, a, hp = null, ap = null, id = leaguePinMatch) =>
  anonPin.rpc('pin_save_score', { match_id: id, pin, new_home: h, new_away: a, new_home_pens: hp, new_away_pens: ap })
ok((await save('0000', 5, 0)).data === 'bad_pin', 'score with wrong PIN refused')
ok((await save('4821', 5, null)).data === 'invalid', 'one-sided score refused via PIN')
const goodSave = await save('4821', 0, 0, 4, 3)
const { data: afterSave } = await anonPin.from('matches').select('*').eq('id', leaguePinMatch).single()
ok(goodSave.data === 'ok' && afterSave.home_score === 0 && afterSave.home_pens === null, 'league score saved via PIN, pens dropped')

const wrongStage = await anonPin.rpc('pin_set_knockout_match', { t: t.id, pin: '4821', match_round: 2, match_slot: 0, home: ids.slice(0, 1), away: ids.slice(1, 2) })
ok(wrongStage.data === 'closed', 'cannot create knockout match during league')

// Knockout via PIN
await owner.c.from('matches').insert([
  { tournament_id: t.id, stage: 'knockout', round: 1, slot: 0, home_ids: [ids[0]], away_ids: [ids[3]] },
  { tournament_id: t.id, stage: 'knockout', round: 1, slot: 1, home_ids: [ids[1]], away_ids: [ids[2]] },
])
await owner.c.from('tournaments').update({ stage: 'knockout' }).eq('id', t.id)
ok((await save('4821', 1, 1, null, null)).data === 'closed', 'league score closed once knockout starts')
const { data: ko } = await anonPin.from('matches').select('*').eq('tournament_id', t.id).eq('stage', 'knockout').order('slot')
ok((await save('4821', 1, 1, 2, 2, ko[0].id)).data === 'needs_pens', 'knockout draw needs a pens winner')
ok((await save('4821', 1, 1, 5, 4, ko[0].id)).data === 'ok', 'knockout draw with pens saved')
const stranger1 = await anonPin.rpc('pin_set_knockout_match', { t: t.id, pin: '4821', match_round: 2, match_slot: 0, home: [ids[0]], away: ['00000000-0000-0000-0000-000000000000'] })
ok(stranger1.data === 'invalid', 'knockout side must be tournament players')
const r1 = await anonPin.rpc('pin_set_knockout_match', { t: t.id, pin: '4821', match_round: 1, match_slot: 0, home: [ids[2]], away: [ids[3]] })
ok(r1.data === 'closed', 'cannot rewrite round 1 via PIN')
const fin = await anonPin.rpc('pin_set_knockout_match', { t: t.id, pin: '4821', match_round: 2, match_slot: 0, home: [ids[0]], away: [ids[1]] })
ok(fin.data === 'ok', 'next knockout match created via PIN ' + (fin.error?.message ?? ''))
const { data: finalRow } = await anonPin.from('matches').select('*').eq('tournament_id', t.id).eq('round', 2).single()
await save('4821', 2, 0, null, null, finalRow.id)
const overwrite = await anonPin.rpc('pin_set_knockout_match', { t: t.id, pin: '4821', match_round: 2, match_slot: 0, home: [ids[2]], away: [ids[3]] })
const { data: finalAfter } = await anonPin.from('matches').select('*').eq('id', finalRow.id).single()
ok(overwrite.data === 'ok' && finalAfter.home_ids[0] === ids[0], 'played knockout match is not overwritten')

// Lockout after 10 wrong tries; a logged-in member still works.
for (let i = 0; i < 9; i++) await anonPin.rpc('unlock_scores', { t: t.id, pin: 'nope' })
ok((await anonPin.rpc('unlock_scores', { t: t.id, pin: '4821' })).data === 'locked', 'locked after 10 wrong PINs, even with the right PIN')
const memberStill = await friend.c.from('matches').update({ home_score: 3, away_score: 3 }).eq('id', finalRow.id).select()
ok(memberStill.data?.length === 1, 'member can still enter scores during PIN lock')
const { count: attemptsVisible } = await friend.c.from('pin_attempts').select('*', { count: 'exact', head: true })
ok(!attemptsVisible, 'attempt counter is not readable')

const del = await friend.c.from('tournaments').delete().eq('id', t.id).select()
ok((del.data ?? []).length === 0, 'member cannot delete tournament')
const odel = await owner.c.from('tournaments').delete().eq('id', t.id).select()
ok(odel.data?.length === 1, 'owner deletes tournament')
const { data: gone } = await anonC.from('matches').select('id').eq('tournament_id', t.id)
ok(gone.length === 0, 'matches deleted with tournament')

console.log(failures ? `${failures} FAILED` : 'ALL PASSED')
process.exit(failures ? 1 : 0)
