// T-Invest REST (invest-public-api.tbank.ru), shared by sync-tbank and
// sync-estimates (the declared dividends of any MOEX share). Its certificate
// is the Russian root CA's: trusted for this connection only.

import { RUSSIAN_TRUSTED_ROOT_CA } from './russian_root_ca.ts';

const API = 'https://invest-public-api.tbank.ru/rest/tinkoff.public.invest.api.contract.v1.';

let client: Deno.HttpClient | null = null;
// deno-lint-ignore no-explicit-any
export async function tinvest(token: string, method: string, body: Record<string, unknown>): Promise<any> {
  // no answer: asked again, over a new connection (26.12.2026, as MOEX's: with no limit a silent one holds the run till
  // it's killed). Every method used here only reads, a repeat changes nothing. An answer with an error isn't repeated.
  let res: Response | undefined, text = '', failed: unknown;
  for (const ms of [10000, 15000, 20000]) {
    let timer: number | undefined;
    const ask = async () => {
      client ??= Deno.createHttpClient({ caCerts: [RUSSIAN_TRUSTED_ROOT_CA] });
      const r = await fetch(API + method, {
        method: 'POST', client, signal: AbortSignal.timeout(ms),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      } as RequestInit);
      return { r, t: await r.text() };
    };
    try {
      // a limit of its own too: a connection that hangs may not heed the fetch's (migration 278)
      const got = await Promise.race([ask(),
        new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`no answer in ${ms} ms`)), ms + 500); })]);
      res = got.r;
      text = got.t;
      break;
    } catch (err) {
      failed = err;
      client = null;
    } finally {
      clearTimeout(timer);
    }
  }
  if (!res) throw new Error(`T-Invest ${method}: ${failed}`);
  let out;
  try { out = JSON.parse(text); } catch { throw new Error(`T-Invest ${method}: HTTP ${res.status} ${text.slice(0, 200)}`); }
  if (!res.ok) throw new Error(`T-Invest ${out?.code ?? res.status} ${out?.message ?? ''} ${out?.description ?? ''} (${method})`.trim());
  return out;
}

// deno-lint-ignore no-explicit-any
export const money = (m: any) => m ? Number(m.units ?? 0) + Number(m.nano ?? 0) / 1e9 : 0;
