import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const me = '00000000-0000-0000-0000-000000000001'
const other = '00000000-0000-0000-0000-000000000002'

test('only the owner can read or write', async () => {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    insert into auth.users values ('${me}'), ('${other}');`)
  // Each script is safe to run twice.
  for (const f of readdirSync('supabase').filter(f => f.endsWith('.sql')).sort()) {
    const sql = readFileSync('supabase/' + f, 'utf8')
    await pg.exec(sql)
    await pg.exec(sql)
  }
  const as = (role: string, uid: string) => pg.exec(`reset role; select set_config('test.uid', '${uid}', false); set role ${role};`)

  await as('authenticated', me)
  await pg.exec(`insert into habits (id, name) values ('h', 'Run'); insert into habit_logs (id, habit_id, date) values ('l', 'h', '2026-12-31'); insert into day_entries (id, date) values ('2026-12-31', '2026-12-31'); insert into app_settings (id, value) values ('vibes', '["🎉"]');`)
  await as('authenticated', other)
  for (const t of ['habits', 'habit_logs', 'day_entries', 'app_settings']) {
    expect((await pg.query(`select * from ${t}`)).rows).toEqual([])
    expect((await pg.query(`update ${t} set deleted = true returning id`)).rows).toEqual([])
    expect((await pg.query(`delete from ${t} returning id`)).rows).toEqual([])
  }
  await expect(pg.query(`insert into habits (user_id, id, name) values ('${me}', 'x', 'x')`)).rejects.toThrow(/row-level security/)
  await as('anon', '')
  for (const t of ['habits', 'habit_logs', 'day_entries', 'app_settings']) await expect(pg.query(`select * from ${t}`)).rejects.toThrow(/permission denied/)
  expect((await pg.query('select keepalive()')).rows).toHaveLength(1)
  await as('authenticated', me)
  expect((await pg.query('select * from habits')).rows).toHaveLength(1)
}, 60000)
