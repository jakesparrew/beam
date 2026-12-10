/** Guests of an event who found each other: what other modules may do with the connections. */
import { sql, type Tx } from "@/lib/ctx";

/**
 * crm's merge hook, before its generic repoint. A pair that would become the winner with itself,
 * or a second row for a pair the winner already has, is dropped; the rest moves to the winner.
 */
export async function mergeConnections(tx: Tx, winnerPersonId: string, loserPersonId: string): Promise<void> {
  const other = sql`(case when l.requester_person_id = ${loserPersonId}::uuid then l.recipient_person_id else l.requester_person_id end)`;
  await tx.execute(sql`delete from person_connections l
    where ${loserPersonId}::uuid in (l.requester_person_id, l.recipient_person_id)
      and (${other} = ${winnerPersonId}::uuid
        or exists (select 1 from person_connections w
          where w.id <> l.id and ${winnerPersonId}::uuid in (w.requester_person_id, w.recipient_person_id)
            and ${other} in (w.requester_person_id, w.recipient_person_id)))`);
  await tx.execute(sql`update person_connections set requester_person_id = ${winnerPersonId}, updated_at = now() where requester_person_id = ${loserPersonId}`);
  await tx.execute(sql`update person_connections set recipient_person_id = ${winnerPersonId}, updated_at = now() where recipient_person_id = ${loserPersonId}`);
}
